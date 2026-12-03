import {cancelParentBooking} from "../src/backend/m1/booking/cancel-booking.js";
import {test} from "node:test";import assert from "node:assert/strict";
import {createParentBooking} from "../src/backend/m1/booking/create-booking.js";
import {createSchedulingRepository} from "../src/backend/m1/booking/repository.js";
import {createAuthCrypto} from "../src/backend/m1/parent-auth/secure-auth-transport.js";
import {initialMembershipEnd} from "../src/backend/m1/initial-membership.js";
import {emptyN4} from "../src/backend/m1/booking/automation-state.js";
import {slot} from "../src/backend/m1/booking/policy.js";
import {projectAvailability} from "../src/backend/m1/booking-availability.js";
const day="2026-12-04",now=Date.parse(day+"T09:00:00+08:00"),scope="combined-scheduling-preview-v1",schedule="NizarSchedulingPreview/"+scope;
function setup(){
 const rows=new Map(),crypto=createAuthCrypto({VERCEL_ENV:"preview",PARENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),clock={now:()=>now};
 let conflicts=0;
 const db={get:async(c,id)=>structuredClone(rows.get(c+"/"+id)??null),insert:async(c,id,row)=>{const k=c+"/"+id;if(rows.has(k)){if(k===schedule)conflicts++;return false;}rows.set(k,structuredClone(row));return true;},replaceIfVersion:async(c,id,v,row)=>{const k=c+"/"+id;if(rows.get(k)?.stateVersion!==v){if(k===schedule)conflicts++;return false;}rows.set(k,structuredClone(row));return true;}};
 const put=(id,data)=>rows.set("SandboxBillingState/"+id,{environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(data)});
 function student(i){
  const hex=i.toString(16).padStart(64,"0"),studentId="qa-j2-"+hex,parentId="qa-j2-"+(i+100).toString(16).padStart(64,"0"),accountId="s1-"+hex,paymentId="payment-"+i,providerId="provider-"+i,reference="p5-"+hex.slice(-32),activatedAt=now-86400000;
  rows.set("Children/"+studentId,{childId:studentId,parentId,accountStatus:"preview-test"});rows.set("M1StudentAccounts/"+accountId,{studentId,accountStatus:"preview-test"});
  const common={parentId,reference,paymentId,providerId,amountMinor:36000,currency:"MYR"};
  put("p6-"+crypto.identityDigest("m1-p6-payment-binding",paymentId),{scope:"m1-p6-payment-binding",...common});
  put("membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",studentId),{scope:"m1-initial-membership-v1",environment:"sandbox",studentId,accountId,course:"robot",status:"active",activatedAt,expiresAt:initialMembershipEnd(activatedAt),...common});
  return {studentId,parentId,accountId,authority:async()=>parentId};
 }
 const call=(owner,hour=10,requestId="request-"+owner.studentId.slice(-16),date=day)=>createParentBooking({db,crypto,clock,...owner,input:{action:"parent-booking-create",day:date,hour,requestId}});
 return {rows,db,clock,crypto,student,call,conflicts:()=>conflicts,state:()=>JSON.parse(rows.get(schedule).stateJson)};
}
test("B3 six simultaneous parents compete for five seats; exactly five committed",async()=>{
 const f=setup(),owners=Array.from({length:6},(_,i)=>f.student(i+1));
 const result=await Promise.all(owners.map(o=>f.call(o)));
 assert.equal(result.filter(r=>r.http===200).length,5);assert.equal(result.filter(r=>r.body.status==="SLOT_FULL").length,1);assert.ok(f.conflicts()>0);assert.equal(f.state().bookings.length,5);assert.equal(f.state().commands.length,5);
 assert.equal(projectAvailability(f.state(),now,{status:"active",expiresAt:now+86400000}).days[0].slots[0].remaining,0);
});
test("B3 identical concurrent retries, distinct overlapping requests and consecutive sessions",async()=>{
 const f=setup(),o=f.student(1);const same=await Promise.all([f.call(o),f.call(o)]);assert.equal(same[0].http,200);assert.deepEqual(same[0].body,same[1].body);assert.equal(f.state().bookings.length,1);
 const race=await Promise.all([f.call(o,11,"request-second-0001"),f.call(o,11,"request-second-0002")]);assert.equal(race.filter(r=>r.http===200).length,1);assert.equal(race.filter(r=>r.body.status==="OVERLAPPING_BOOKING").length,1);assert.equal(f.state().bookings.length,2);
 for(const h of [13,14,15,16,17])assert.equal((await f.call(o,h,"request-next-"+String(h).padStart(6,"0"))).http,200);
 assert.equal((await f.call(o,19,"request-eighth-0001")).body.status,"UPCOMING_LIMIT");assert.equal(f.state().bookings.length,7);
});
test("B3 waitlist reserves final place; cancelled bookings release capacity, Drone pool preserved",async()=>{
 const f=setup(),owners=Array.from({length:7},(_,i)=>f.student(i+1));for(const o of owners.slice(0,4))assert.equal((await f.call(o)).http,200);
 const repo=createSchedulingRepository({db:f.db,clock:f.clock.now}),snap=await repo.read(),w=owners[5],wait={...slot(day,10,"robotics"),id:"waitlist-000000001",childId:w.studentId,parentId:w.parentId,joinedAt:now-3600000,offeredAt:now-1800001,expiresAt:now-1,status:"offered",requestKey:"a".repeat(64)};
 const drone={...slot(day,10,"drone"),bookingId:"booking-drone-0001",revision:"revision-drone-001",childId:owners[6].studentId,parentId:owners[6].parentId,bookingStatus:"booked",createdAt:now-1000,updatedAt:now-1000};
 assert.equal((await repo.compareAndSet(snap.version,{...snap.state,bookings:[...snap.state.bookings,drone],n4:{...emptyN4(),waitlist:[wait]}})).status,"committed");
 assert.equal((await f.call(owners[4])).body.status,"SLOT_FULL");
 assert.equal((await f.call(owners[6])).body.status,"OVERLAPPING_BOOKING");
 const next=await repo.read(),changed={...next.state,bookings:next.state.bookings.map((b,i)=>i===0?{...b,bookingStatus:"cancelled"}:b)};
 assert.equal((await repo.compareAndSet(next.version,changed)).status,"committed");
 assert.equal((await f.call(owners[4])).http,200);assert.equal(f.state().bookings.filter(b=>b.activity==="drone").length,1);
});
test("B3 committed but lost write acknowledgement recovers same booking without duplicate",async()=>{
 const f=setup(),o=f.student(1),insert=f.db.insert;f.db.insert=async(c,id,row)=>{const r=await insert(c,id,row);if(c==="NizarSchedulingPreview"&&r)throw Error("lost response");return r;};
 const r=await f.call(o);assert.equal(r.http,200);assert.deepEqual((await f.call(o)).body,r.body);assert.equal(f.state().bookings.length,1);
});
test("B3 malformed overlap is rejected on both schedule read and availability",async()=>{
 const f=setup(),o=f.student(1);await f.call(o);const s=f.state();s.bookings.push({...s.bookings[0],bookingId:"duplicate-booking-001",activity:"drone"});
 assert.throws(()=>projectAvailability(s,now,{status:"active",expiresAt:now+86400000}));
 f.rows.set(schedule,{environment:"private-preview",stateVersion:"broken",stateJson:JSON.stringify(s)});
 assert.equal((await f.call(f.student(2))).body.status,"SCHEDULING_UNAVAILABLE");
});

function cancel(f,o,b,requestId="cancel-request-000001",clock=f.clock){return cancelParentBooking({db:f.db,clock,...o,input:{action:"parent-booking-cancel",bookingId:b.bookingId,revision:b.revision,requestId}});}
test("B5 cancellation is owned, revision checked, membership independent, and releases the final seat",async()=>{const f=setup(),owners=Array.from({length:6},(_,i)=>f.student(i+1));for(const o of owners.slice(0,5))assert.equal((await f.call(o,13)).http,200);const b=f.state().bookings[0],o=owners[0];assert.equal((await cancel(f,owners[5],b)).body.status,"BOOKING_CHANGED");assert.equal((await cancel(f,o,{...b,revision:"stale-revision-0001"})).body.status,"BOOKING_CHANGED");assert.equal((await f.call(owners[5],13)).body.status,"SLOT_FULL");f.rows.delete("SandboxBillingState/membership-m1-"+f.crypto.identityDigest("m1-initial-membership-v1",o.studentId));const r=await cancel(f,o,b);assert.equal(r.http,200);assert.equal(r.body.booking.bookingStatus,"cancelled");assert.deepEqual((await cancel(f,o,b)).body,r.body);assert.equal(f.state().bookings.length,5);assert.equal(f.state().commands.length,6);assert.equal((await f.call(owners[5],13)).http,200);assert.equal(f.state().bookings.length,6);});
test("B5 exact two-hour cutoff, stale duplicate and simultaneous cancellations",async()=>{const f=setup(),o=f.student(1);await f.call(o,11);const b=f.state().bookings[0];assert.equal((await cancel(f,o,b,"cancel-too-late-0001",{now:()=>now+1})).body.status,"CANCELLATION_CLOSED");const r=await Promise.all([cancel(f,o,b),cancel(f,o,b)]);assert.equal(r[0].http,200);assert.deepEqual(r[0].body,r[1].body);assert.equal(f.state().commands.length,2);assert.equal((await cancel(f,o,b,"cancel-new-request-01")).body.status,"BOOKING_CHANGED");});
test("B5 lost acknowledgement recovered and queued waitlist remains protected",async()=>{const f=setup(),o=f.student(1),w=f.student(2);await f.call(o,13);const repo=createSchedulingRepository({db:f.db,clock:f.clock.now}),s=await repo.read();const wait={...slot(day,13,"robotics"),id:"waitlist-000000001",childId:w.studentId,parentId:w.parentId,joinedAt:now-1000,status:"queued",offeredAt:null,expiresAt:null,requestKey:"a".repeat(64)};await repo.compareAndSet(s.version,{...s.state,n4:{...emptyN4(),waitlist:[wait]}});const replace=f.db.replaceIfVersion;f.db.replaceIfVersion=async(...args)=>{const r=await replace(...args);if(args[0]==="NizarSchedulingPreview"&&r)throw Error("lost response");return r;};const b=f.state().bookings[0];assert.equal((await cancel(f,o,b)).http,200);assert.equal((await f.call(f.student(3),13)).body.status,"SLOT_FULL");assert.equal(f.state().n4.waitlist[0].status,"queued");});
