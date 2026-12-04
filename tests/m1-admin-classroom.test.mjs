import {test} from "node:test";
import assert from "node:assert/strict";
import {dispatchAdminClassroom} from "../src/backend/m1/admin-classroom.js";
const now=Date.parse("2026-12-04T10:30:00+08:00"),actor={staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]};
const args={db:{get:async()=>null},clock:{now:()=>now},resolveStaff:async()=>actor,input:{action:"classroom-status"}};
test("staff sees current MYT slot and empty roster without an open session",async()=>{const r=await dispatchAdminClassroom(args);assert.equal(r.status,"ADMIN_CLASSROOM");assert.equal(r.slot.startAt,now-1800000);assert.equal(r.session,null);assert.deepEqual(r.items,[]);});
test("read-only and missing staff are denied; unknown fields and malformed writes rejected",async()=>{assert.equal((await dispatchAdminClassroom({...args,resolveStaff:async()=>null})).status,"ADMIN_ACCESS_REQUIRED");assert.equal((await dispatchAdminClassroom({...args,resolveStaff:async()=>({...actor,permissions:["schedule:read"]})})).status,"ADMIN_ACCESS_REQUIRED");assert.equal((await dispatchAdminClassroom({...args,input:{action:"classroom-status",code:"123456"}})).status,"INVALID_INPUT");assert.equal((await dispatchAdminClassroom({...args,input:{action:"classroom-issue",sessionId:"classroom-session-1",expectedGeneration:-1}})).status,"INVALID_INPUT");});
test("outside opening hours has no current slot",async()=>{const r=await dispatchAdminClassroom({...args,clock:{now:()=>Date.parse("2026-12-05T12:30:00+08:00")}});assert.equal(r.status,"ADMIN_CLASSROOM");assert.equal(r.slot,null);});

test("one-off QA noon slot is visible only on the selected date",async()=>{const r=await dispatchAdminClassroom({...args,clock:{now:()=>Date.parse("2026-12-04T12:30:00+08:00")}});assert.equal(r.status,"ADMIN_CLASSROOM");assert.equal(r.slot.startAt,Date.parse("2026-12-04T12:00:00+08:00"));assert.equal(r.slot.endAt,Date.parse("2026-12-04T13:00:00+08:00"));});

test("SC4 shows capacity and released reservation without counting it as occupied",async()=>{
 const startAt=now-1800000,endAt=startAt+3600000,day="2026-12-04",parentId="qa-j2-"+"b".repeat(64);
 const booked={bookingId:"booking-123456789",childId:"qa-j2-"+"a".repeat(64),parentId,activity:"robotics",day,startAt,endAt,bookingStatus:"booked",revision:"revision-123456789",createdAt:startAt-1000,updatedAt:startAt-1000};
 const released={...booked,bookingId:"booking-released-1",childId:"qa-j2-"+"c".repeat(64),bookingStatus:"cancelled",revision:"revision-released-1",updatedAt:startAt+1200000};
 const session={id:"classroom-session-1",day,startAt,endAt,openedAt:startAt+1000,closedAt:null,staffId:actor.staffId};
 const state={scope:"combined-scheduling-preview-v1",commands:[],bookings:[booked,released],classroomSessions:[session],n5:[{key:"d".repeat(64),fingerprint:"e".repeat(64),bookingId:released.bookingId,childId:released.childId,actorId:actor.staffId,kind:"reservation-released",at:released.updatedAt,revision:released.revision,reason:"Unclaimed reservation released for walk-in after grace period"}]};
 const db={get:async(c,id)=>c==="NizarSchedulingPreview"?{environment:"private-preview",stateVersion:"schedule-v1",stateJson:JSON.stringify(state)}:c==="Children"?{childId:id,name:"QA student"}:null};
 const r=await dispatchAdminClassroom({...args,db});assert.equal(r.status,"ADMIN_CLASSROOM");
 assert.deepEqual(r.capacity,{limit:5,occupied:1,available:4,reserved:1,present:0,released:1,graceEndsAt:startAt+901000});
 assert.equal(r.items.find(x=>x.bookingId===released.bookingId).status,"reservation-released");
});
test("SC4 empty slot returns verified capacity and no-slot response has null capacity",async()=>{
 const r=await dispatchAdminClassroom(args);assert.deepEqual(r.capacity,{limit:5,occupied:0,available:5,reserved:0,present:0,released:0,graceEndsAt:null});
 const g=await dispatchAdminClassroom({...args,clock:{now:()=>Date.parse("2026-12-05T12:30:00+08:00")}});assert.equal(g.capacity,null);
});

test("SC5 read-only expiry reconciliation survives next slot and preserves unconfirmed reservations",async()=>{
 const startAt=now-1800000,endAt=startAt+3600000,day="2026-12-04",parentId="qa-j2-"+"b".repeat(64),childId="qa-j2-"+"a".repeat(64);
 const b={bookingId:"booking-123456789",childId,parentId,activity:"robotics",day,startAt,endAt,bookingStatus:"booked",revision:"revision-123456789",createdAt:startAt-1000,updatedAt:startAt-1000};
 const session={id:"classroom-session-1",day,startAt,endAt,openedAt:startAt+1000,closedAt:null,staffId:actor.staffId};
 const state={scope:"combined-scheduling-preview-v1",commands:[],bookings:[b],classroomSessions:[session]};
 const db={get:async(c)=>c==="NizarSchedulingPreview"?{environment:"private-preview",stateVersion:"schedule-v1",stateJson:JSON.stringify(state)}:null};
 const before=await dispatchAdminClassroom({...args,db});assert.equal(before.lastClosure,null);
 const after=await dispatchAdminClassroom({...args,db,clock:{now:()=>endAt}});
 assert.equal(after.status,"ADMIN_CLASSROOM");assert.equal(after.session,null);
 assert.deepEqual(after.lastClosure,{sessionId:session.id,startAt,endAt,closedAt:endAt,reason:"expired",recorded:0,unconfirmed:1,released:0,noShows:0,excused:0});
 assert.equal(state.bookings[0].bookingStatus,"booked");
 session.closedAt=startAt+1200000;
 const manual=await dispatchAdminClassroom({...args,db});assert.equal(manual.lastClosure.reason,"manual");assert.equal(manual.lastClosure.closedAt,session.closedAt);
});
