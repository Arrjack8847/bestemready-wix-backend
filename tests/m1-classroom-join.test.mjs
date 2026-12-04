import {test} from "node:test";
import assert from "node:assert/strict";
import {createClassroomJoin} from "../src/backend/m1/booking/classroom-join.js";
import {createClassroomCodeEngine} from "../src/backend/m1/booking/classroom-code.js";
import {createCombinedCheckin} from "../src/backend/m1/booking/checkin-service.js";
import {validateSchedule} from "../src/backend/m1/booking/repository.js";
import {createNicknameIdentity} from "../src/backend/m1/student-nickname-auth.js";
const start=Date.parse("2026-12-04T10:00:00+08:00"),end=start+3600000,secret="ab".repeat(32),passSecret="cd".repeat(32),childId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),accountId="s1-"+"c".repeat(64),token="a".repeat(43);
async function fixture(){
 let now=start+1000,version=1,commits=0,charges=0,mode="",serial=0,actor={childId,accountId,sessionVersion:"session-v1",sessionToken:token},eligible=true;
 const booking={bookingId:"booking-123456789",childId,parentId,activity:"robotics",day:"2026-12-04",startAt:start,endAt:end,bookingStatus:"booked",revision:"revision-123456789",createdAt:start-1000,updatedAt:start-1000};
 let state={scope:"combined-scheduling-preview-v1",commands:[],bookings:[booking],classroomSessions:[{id:"classroom-session-1",day:booking.day,startAt:start,endAt:end,openedAt:now,closedAt:null,staffId:"staff-preview-owner"}]};
 const repository={read:async()=>({version,state:structuredClone(state)}),compareAndSet:async(v,s)=>{commits++;if(mode==="conflict"){mode="";version++;return {status:"conflict"};}if(v!==version)return {status:"conflict"};validateSchedule(s);state=structuredClone(s);version++;return {status:mode==="unconfirmed"?"unconfirmed":"committed"};}};
 const issuer=createClassroomCodeEngine({repository,clock:()=>now,secret,newCode:()=>"012345",resolveStaff:async()=>({staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]})});
 assert.equal((await issuer.issue(null,{sessionId:"classroom-session-1",expectedGeneration:0})).ok,true);commits=0;
 const common={repository,clock:()=>now,resolveStudent:async()=>actor,readOwner:async()=>({childId,parentId,accountId,stateVersion:"owner-v1"}),readEligibility:async()=>({membership:eligible?"active":"inactive",validUntil:end})};
 const e=createClassroomJoin({...common,secret,passSecret,newId:()=>("classroom-grant-id-"+(++serial)),rate:{reserve:async(kind)=>{if(kind==="payer")charges++;return true;}}});
 const legacy=createCombinedCheckin({...common,secret:passSecret,resolveStaff:async()=>null});
 return {e,legacy,commits:()=>commits,charges:()=>charges,state:()=>structuredClone(state),at:v=>now=v,mode:v=>mode=v,auth:v=>actor=v,eligible:v=>eligible=v,close:()=>{state.classroomSessions[0].closedAt=now;version++;}};
}
test("one scheduling commit records attendance, audit and legacy-compatible pass; no timer starts",async()=>{const f=await fixture(),r=await f.e.join("012345");assert.equal(r.status,"CHECKED_IN");assert.equal(f.commits(),1);assert.equal(f.state().bookings[0].bookingStatus,"attended");assert.equal(f.state().n5.length,1);assert.equal(f.state().checkins.length,1);assert.equal(f.state().learning,undefined);assert.equal((await f.legacy.verifyPass(null)).bookingId,r.bookingId);});
test("wrong code and inactive membership cannot mutate attendance",async()=>{const f=await fixture();assert.equal((await f.e.join("123456")).status,"CLASSROOM_CODE_REFUSED");f.eligible(false);assert.equal((await f.e.join("012345")).status,"MEMBERSHIP_REQUIRED");assert.equal(f.commits(),0);assert.equal(f.state().bookings[0].bookingStatus,"booked");});
test("same session recovers once even after close; other device requires staff",async()=>{const f=await fixture(),r=await f.e.join("012345");f.close();assert.deepEqual(await f.e.join("012345"),r);assert.equal(f.commits(),1);f.auth({childId,accountId,sessionVersion:"session-v2",sessionToken:"b".repeat(43)});assert.equal((await f.e.join("012345")).status,"CLASSROOM_STAFF_REQUIRED");assert.equal(f.commits(),1);});
test("known CAS conflict retries without a second attempt reservation",async()=>{const f=await fixture();f.mode("conflict");assert.equal((await f.e.join("012345")).status,"CHECKED_IN");assert.equal(f.charges(),1);assert.equal(f.commits(),2);assert.equal(f.state().n5.length,1);});
test("uncertain commit is not blindly replayed; original session can reconcile",async()=>{const f=await fixture();f.mode("unconfirmed");assert.equal((await f.e.join("012345")).status,"COMMIT_UNCONFIRMED");assert.equal(f.commits(),1);assert.equal((await f.e.join("012345")).status,"CHECKED_IN");assert.equal(f.commits(),1);});
test("nickname dispatcher recognizes join and refuses malformed or unauthenticated calls",async()=>{const id=createNicknameIdentity({db:{},crypto:{},clock:{now:()=>start},rate:{}});assert.equal((await id.dispatch({action:"nickname-classroom-join",code:"12"})).body.status,"INVALID_INPUT");assert.equal((await id.dispatch({action:"nickname-classroom-join",code:"012345"})).body.status,"STUDENT_AUTH_REQUIRED");});
