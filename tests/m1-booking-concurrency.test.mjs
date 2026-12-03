import {dispatchWaitlist,advanceWaitlist} from "../src/backend/m1/booking/waitlist.js";
import {rescheduleParentBooking} from "../src/backend/m1/booking/reschedule-booking.js";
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

function move(f,o,b,hour=14,requestId="move-request-000001",clock=f.clock){return rescheduleParentBooking({db:f.db,crypto:f.crypto,clock,...o,input:{action:"parent-booking-reschedule",bookingId:b.bookingId,revision:b.revision,day:b.day,hour,requestId}});}
test("B6 full destination leaves original unchanged; valid move releases old seat and preserves record",async()=>{const f=setup(),o=f.student(1);await f.call(o,13);const b=f.state().bookings[0];for(let i=2;i<=6;i++)await f.call(f.student(i),14);const original=f.state();assert.equal((await move(f,o,b)).body.status,"SLOT_FULL");assert.deepEqual(f.state(),original);assert.equal((await move(f,f.student(7),b,15)).body.status,"BOOKING_CHANGED");assert.equal((await move(f,o,b,13)).body.status,"SAME_SLOT");const r=await move(f,o,b,15);assert.equal(r.http,200);assert.notEqual(r.body.booking.bookingId,b.bookingId);assert.equal(f.state().bookings.find(x=>x.bookingId===b.bookingId).bookingStatus,"cancelled");assert.deepEqual((await move(f,o,b,15)).body,r.body);assert.equal((await move(f,o,b,16)).body.status,"REQUEST_ID_CONFLICT");assert.equal((await f.call(f.student(7),13)).http,200);});
test("B6 concurrent reschedules cannot release the original twice; overlap and cutoff rejected",async()=>{const f=setup(),o=f.student(1);await f.call(o,11);await f.call(o,14,"booking-other-00001");const b=f.state().bookings[0];assert.equal((await move(f,o,b,14)).body.status,"OVERLAPPING_BOOKING");assert.equal((await move(f,o,b,15,"late-move-0000001",{now:()=>now+1})).body.status,"RESCHEDULE_CLOSED");const r=await Promise.all([move(f,o,b,15,"move-race-0000001"),move(f,o,b,16,"move-race-0000002")]);assert.equal(r.filter(x=>x.http===200).length,1);assert.equal(r.filter(x=>x.body.status==="BOOKING_CHANGED").length,1);assert.equal(f.state().bookings.filter(x=>x.bookingStatus==="booked").length,2);});
test("B6 at seven upcoming bookings replacement is permitted; lost acknowledgement recovers",async()=>{const f=setup(),o=f.student(1);for(const h of [11,13,14,15,16,17,19])assert.equal((await f.call(o,h,"booking-limit-"+String(h).padStart(6,"0"))).http,200);const b=f.state().bookings[0],replace=f.db.replaceIfVersion;f.db.replaceIfVersion=async(...a)=>{const r=await replace(...a);if(a[0]==="NizarSchedulingPreview"&&r)throw Error("lost response");return r;};const r=await move(f,o,b,20);assert.equal(r.http,200);assert.deepEqual((await move(f,o,b,20)).body,r.body);assert.equal(f.state().bookings.filter(x=>x.bookingStatus==="booked").length,7);});

function waiting(f,o,action,extra={},clock=f.clock){return dispatchWaitlist({db:f.db,crypto:f.crypto,clock,...o,input:{action:"parent-waitlist-"+action,...extra}});}
function consent(f,o){f.rows.set("Parents/"+o.parentId,{parentId:o.parentId,accountStatus:"preview-test",emailVerified:true,email:o.parentId+"@example.invalid"});f.rows.set("PrivacyConsents/"+o.parentId+"-consent",{parentId:o.parentId,noticeVersion:"preview-fictional-v1",acceptedAt:{$date:new Date(now-1000).toISOString()}});}
test("B7 FIFO queue, same-time insertion order, expiry without penalty and atomic acceptance",async()=>{const f=setup(),o=Array.from({length:8},(_,i)=>f.student(i+1));o.forEach(x=>consent(f,x));for(const x of o.slice(0,5))await f.call(x,13);const a={day,hour:13,requestId:"wait-join-000000001"},b={...a,requestId:"wait-join-000000002"};assert.equal((await waiting(f,o[5],"join",a)).body.status,"JOINED");assert.equal((await waiting(f,o[5],"join",a)).body.status,"ALREADY_COMMITTED");assert.equal((await waiting(f,o[6],"join",b)).body.status,"JOINED");const first=f.state().bookings[0];await cancel(f,o[0],first);assert.equal(await advanceWaitlist(f),true);let q=f.state().n4.waitlist;assert.equal(q[0].status,"offered");assert.equal(q[1].status,"queued");assert.equal(q[0].expiresAt,now+1800000);assert.equal((await f.call(o[7],13)).body.status,"SLOT_FULL");assert.equal((await waiting(f,o[6],"accept",{offerId:q[0].id})).body.status,"OFFER_CLOSED");const later={now:()=>now+1800000};assert.equal((await waiting(f,o[5],"accept",{offerId:q[0].id},later)).body.status,"OFFER_CLOSED");q=f.state().n4.waitlist;assert.equal(q[0].status,"expired");assert.equal(q[1].status,"offered");const r=await Promise.all([waiting(f,o[6],"accept",{offerId:q[1].id},later),waiting(f,o[6],"accept",{offerId:q[1].id},later)]);assert.ok(r.every(x=>x.http===200));assert.equal(f.state().bookings.filter(x=>x.bookingStatus==="booked").length,5);assert.equal(f.state().bookings.filter(x=>x.bookingId===q[1].id).length,1);assert.equal(f.state().n4.ledger.length,0);});
test("B7 decline releases offer, duplicate joins and unavailable head do not bypass priority",async()=>{const f=setup(),o=Array.from({length:8},(_,i)=>f.student(i+1));o.forEach(x=>consent(f,x));for(const x of o.slice(0,5))await f.call(x,13);for(const [i,x] of o.slice(5).entries())await waiting(f,x,"join",{day,hour:13,requestId:"wait-join-00000000"+i});await cancel(f,o[0],f.state().bookings[0]);f.rows.delete("Parents/"+o[5].parentId);await advanceWaitlist(f);assert.ok(f.state().n4.waitlist.every(w=>w.status==="queued"));consent(f,o[5]);await advanceWaitlist(f);const w=f.state().n4.waitlist[0];assert.equal((await waiting(f,o[5],"decline",{offerId:w.id})).body.status,"DECLINED");assert.equal(f.state().n4.waitlist[1].status,"offered");assert.equal((await waiting(f,o[5],"decline",{offerId:w.id})).body.status,"ALREADY_COMMITTED");});
