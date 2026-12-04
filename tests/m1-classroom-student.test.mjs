import {test} from "node:test";
import assert from "node:assert/strict";
import {createClassroomStudentEngine} from "../src/backend/m1/booking/classroom-student.js";
import {createClassroomCodeEngine} from "../src/backend/m1/booking/classroom-code.js";
const start=Date.parse("2026-12-04T10:00:00+08:00"),end=start+3600000,secret="ab".repeat(32),childId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),accountId="s1-"+"c".repeat(64);
async function fixture(){
 let now=start+1000,version=1,count=0,limit=true,actor={childId,accountId,sessionVersion:"session-v1"},eligible=true,changed=false;
 const booking={bookingId:"booking-123456789",childId,parentId,activity:"robotics",day:"2026-12-04",startAt:start,endAt:end,bookingStatus:"booked",revision:"revision-123456789",createdAt:start-1000,updatedAt:start-1000};
 let state={bookings:[booking],classroomSessions:[{id:"classroom-session-1",day:booking.day,startAt:start,endAt:end,openedAt:now,closedAt:null,staffId:"staff-preview-owner"}]};
 const repository={read:async()=>({version,state:structuredClone(state)}),compareAndSet:async(v,s)=>{if(v!==version)return {status:"conflict"};state=structuredClone(s);version++;return {status:"committed"};}};
 const issuer=createClassroomCodeEngine({repository,clock:()=>now,secret,newCode:()=>"012345",resolveStaff:async()=>({staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]})});
 assert.equal((await issuer.issue(null,{sessionId:"classroom-session-1",expectedGeneration:0})).ok,true);
 const e=createClassroomStudentEngine({repository,clock:()=>now,secret,resolveStudent:async()=>actor,readOwner:async()=>({childId,parentId,accountId,stateVersion:"owner-v1"}),readEligibility:async()=>({membership:eligible?"active":"inactive",validUntil:end}),rate:{reserve:async(kind,subject)=>{if(kind==="payer"){assert.equal(subject,"m1-classroom-join-v1:"+childId);count++;if(changed)version++;}return limit;}}});
 return {e,count:()=>count,state:()=>structuredClone(state),at:v=>now=v,auth:v=>actor=v,eligible:v=>eligible=v,limit:v=>limit=v,changed:v=>changed=v,alterBooking:v=>state.bookings[0]={...state.bookings[0],...v}};
}
test("validates a leading-zero code without changing attendance or granting learning",async()=>{const f=await fixture(),before=f.state();assert.deepEqual(await f.e.validate("012345"),{ok:true,status:"CLASSROOM_CODE_VALIDATED"});assert.deepEqual(f.state(),before);assert.equal(f.count(),1);});
test("rejects invalid code and rate-limits by student",async()=>{const f=await fixture();assert.equal((await f.e.validate("123456")).status,"CLASSROOM_CODE_REFUSED");f.limit(false);assert.equal((await f.e.validate("012345")).status,"CLASSROOM_ATTEMPT_LIMIT");assert.equal((await f.e.validate("123")).status,"INVALID_INPUT");});
test("requires authentication and current owned robotics booking",async()=>{const f=await fixture();f.auth(null);assert.equal((await f.e.validate("012345")).status,"STUDENT_AUTH_REQUIRED");const g=await fixture();g.alterBooking({bookingStatus:"cancelled"});assert.equal((await g.e.validate("012345")).status,"CLASSROOM_BOOKING_REQUIRED");const h=await fixture();h.alterBooking({childId:"qa-j2-"+"d".repeat(64)});assert.equal((await h.e.validate("012345")).status,"CLASSROOM_BOOKING_REQUIRED");});
test("requires membership and refuses expiry or changed scheduling snapshot",async()=>{const f=await fixture();f.eligible(false);assert.equal((await f.e.validate("012345")).status,"MEMBERSHIP_REQUIRED");const g=await fixture();g.at(end);assert.equal((await g.e.validate("012345")).status,"CLASSROOM_NOT_OPEN");const h=await fixture();h.changed(true);assert.equal((await h.e.validate("012345")).status,"CLASSROOM_CHANGED");});
