import test from "node:test";
import assert from "node:assert/strict";
import {createCombinedCheckin} from "../src/backend/m1/booking/checkin-service.js";
import {validateCheckins} from "../src/backend/m1/booking/checkin-state.js";
const childId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),day="2026-11-27",start=Date.parse(day+"T10:00:00+08:00"),end=start+3600000;
const booking={bookingId:"booking-fixture-0001",revision:"revision-fixture-001",childId,parentId,day,activity:"robotics",startAt:start,endAt:end,bookingStatus:"booked",createdAt:start-1000,updatedAt:start-1000};
function fixture(){
 let now=start+60000,version=0,state={bookings:[structuredClone(booking)]},seq=0,eligible=true;const issued=["012345","654321","246813"];let codeIndex=0;
 const repo={read:async()=>({state:structuredClone(state),version:String(version)}),compareAndSet:async(expected,next)=>{if(expected!==String(version))return {status:"conflict"};validateCheckins(next);state=structuredClone(next);version++;return {status:"committed"};}};
 const service=createCombinedCheckin({repository:repo,resolveStaff:async actor=>actor==="staff"?{staffId:"fixture-staff-0001",version:"v1",permissions:["schedule:attendance"]}:null,resolveStudent:async actor=>actor==="student"||actor==="other-session"||actor==="other-child"?{childId:actor==="other-child"?"qa-j2-"+"c".repeat(64):childId,sessionToken:(actor==="student"?"a":actor==="other-session"?"b":"c").repeat(43)}:null,readOwner:async(c,p)=>c===childId&&p===parentId?{childId,parentId,stateVersion:"v1"}:null,readEligibility:async()=>({membership:eligible?"active":"inactive",deposit:"clear",validUntil:end+86400000}),secret:"ab".repeat(32),clock:()=>now,newId:()=>"fixture-id-"+String(++seq).padStart(12,"0"),newCode:()=>issued[codeIndex++]});
 return {service,repo,setNow:n=>now=n,setPaid:v=>eligible=v};
}
test("three wrong attempts lock code, reissue grants exact-hour session only once",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 assert.equal((await x.service.issue("student",i)).ok,false);const first=await x.service.issue("staff",i);assert.equal(first.code,"012345");
 for(let j=0;j<3;j++)assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:"000000"})).ok,false);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:first.code})).ok,false);
 const second=await x.service.issue("staff",i);assert.equal(second.code,"654321");assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:second.code})).ok,true);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:second.code})).ok,false);
 assert.equal((await x.service.verifyPass("student")).validUntil,end);assert.equal(await x.service.verifyPass("other-session"),null);
 const s=(await x.repo.read()).state;assert.equal(s.bookings[0].bookingStatus,"attended");assert.equal(s.n5.length,1);assert.equal(JSON.stringify(s).includes(first.code),false);
 x.setPaid(false);assert.equal(await x.service.verifyPass("student"),null);x.setPaid(true);x.setNow(end);assert.equal(await x.service.verifyPass("student"),null);
});

test("100 parallel wrong guesses cannot bypass the persisted three-try count",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 await x.service.issue("staff",i);
 const results=await Promise.all(Array.from({length:100},()=>x.service.redeem("student",{bookingId:i.bookingId,code:"000000"})));
 assert.ok(results.every(r=>!r.ok&&r.status==="REFUSED"));
 let c=(await x.repo.read()).state.checkins[0];assert.ok(c.attempts>=1&&c.attempts<=3);
 while(c.attempts<3){await x.service.redeem("student",{bookingId:i.bookingId,code:"000000"});c=(await x.repo.read()).state.checkins[0];}
 assert.equal(c.status,"locked");assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:"012345"})).ok,false);
 assert.equal((await x.repo.read()).state.bookings[0].bookingStatus,"booked");
});
test("replacement revokes prior session; successful concurrent submissions mark attendance once",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 const first=await x.service.issue("staff",i);
 const a=await Promise.all(Array.from({length:20},()=>x.service.redeem("student",{bookingId:i.bookingId,code:first.code})));
 assert.equal(a.filter(r=>r.ok).length,1);
 const b=(await x.repo.read()).state.bookings[0];assert.equal((await x.repo.read()).state.n5.length,1);
 const second=await x.service.issue("staff",{...i,revision:b.revision});assert.equal(second.ok,true);
 assert.equal(await x.service.verifyPass("student"),null);
 assert.equal((await x.service.redeem("other-session",{bookingId:i.bookingId,code:second.code})).ok,true);
 assert.equal(await x.service.verifyPass("student"),null);
 assert.ok(await x.service.verifyPass("other-session"));assert.equal((await x.repo.read()).state.n5.length,1);
 x.setPaid(false);assert.equal(await x.service.verifyPass("other-session"),null);
 x.setPaid(true);assert.equal(await x.service.verifyPass("other-session"),null);
});
test("exact exclusive expiry, before-hour refusal and stale booking revision refusal",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 x.setNow(start-1);assert.equal((await x.service.issue("staff",i)).ok,false);
 x.setNow(end-1000);const code=await x.service.issue("staff",i);assert.equal(code.expiresAt,end);
 x.setNow(end);assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:code.code})).ok,false);
 assert.equal((await x.service.issue("staff",i)).ok,false);assert.equal(await x.service.verifyPass("student"),null);
});

test("LA1 six-digit code expires after five minutes",async()=>{const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};const result=await x.service.issue("staff",i);assert.match(result.code,/^\d{6}$/);assert.equal(result.expiresAt,start+60000+300000);x.setNow(result.expiresAt);assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:result.code})).ok,false);});

test("LA3 another student cannot spend a code or change attendance",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 const result=await x.service.issue("staff",i);assert.equal(result.ok,true);
 assert.equal((await x.service.redeem("other-child",{bookingId:i.bookingId,code:result.code})).ok,false);
 let s=(await x.repo.read()).state;assert.equal(s.checkins[0].attempts,0);assert.equal(s.bookings[0].bookingStatus,"booked");assert.equal(s.n5,undefined);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:result.code})).ok,true);
 s=(await x.repo.read()).state;assert.equal(s.bookings[0].bookingStatus,"attended");assert.equal(s.n5.length,1);assert.equal(s.n5[0].kind,"verified-check-in");assert.equal(s.n5[0].childId,childId);assert.equal(s.n5[0].revision,s.bookings[0].revision);
});
test("LA3 membership loss after the attempt claim prevents attendance",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId},r=await x.service.issue("staff",i);
 const save=x.repo.compareAndSet;x.repo.compareAndSet=async(v,s)=>{const result=await save(v,s);if(s.checkins[0].status==="checking")x.setPaid(false);return result;};
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:r.code})).ok,false);
 const state=(await x.repo.read()).state;assert.equal(state.bookings[0].bookingStatus,"booked");assert.equal(state.n5,undefined);assert.equal(await x.service.verifyPass("student"),null);
});
test("LA3 uncertain final write recovers via verified pass without duplicate attendance",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId},r=await x.service.issue("staff",i);
 const save=x.repo.compareAndSet;x.repo.compareAndSet=async(v,s)=>{const result=await save(v,s);return result.status==="committed"&&s.checkins[0].status==="redeemed"?{status:"unconfirmed"}:result;};
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:r.code})).ok,false);
 assert.equal((await x.service.verifyPass("student")).bookingId,i.bookingId);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:r.code})).ok,false);
 const state=(await x.repo.read()).state;assert.equal(state.n5.length,1);assert.equal(state.bookings[0].bookingStatus,"attended");
});

test("LA7 staff cannot reissue a code for a permanently ended learning session",async()=>{const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};const first=await x.service.issue("staff",i);assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:first.code})).ok,true);const snap=await x.repo.read(),b=snap.state.bookings[0];await x.repo.compareAndSet(snap.version,{...snap.state,learning:[{bookingId:b.bookingId,passRevision:b.revision,staffId:"fixture-staff-0001",authorizedAt:start+60000,startedAt:start+60000,endsAt:end,endedAt:start+60000}]});assert.equal((await x.service.issue("staff",{...i,revision:b.revision})).ok,false);assert.equal((await x.repo.read()).state.checkins.length,1);});

test("CI3 concurrent issuance cannot invalidate the winning code",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 const results=await Promise.all([x.service.issue("staff",i),x.service.issue("staff",i)]);
 const winners=results.filter(r=>r.ok);assert.equal(winners.length,1);
 const state=(await x.repo.read()).state;assert.equal(state.checkins.length,1);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:winners[0].code})).ok,true);
});
test("CI3 unrelated scheduling conflict still allows issuance retry",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 const save=x.repo.compareAndSet;let first=true;
 x.repo.compareAndSet=async(v,s)=>{if(first){first=false;return {status:"conflict"};}return save(v,s);};
 const result=await x.service.issue("staff",i);assert.equal(result.ok,true);
 assert.equal((await x.repo.read()).state.checkins.length,1);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:result.code})).ok,true);
});
test("CI3 uncertain issue write never generates a replacement automatically",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 const save=x.repo.compareAndSet;let calls=0;
 x.repo.compareAndSet=async(v,s)=>{calls++;const r=await save(v,s);return r.status==="committed"?{status:"unconfirmed"}:r;};
 assert.equal((await x.service.issue("staff",i)).ok,false);assert.equal(calls,1);
 assert.equal((await x.repo.read()).state.checkins.length,1);
});

test("CI4 claim conflict with code replacement never consumes the new code",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId,revision:booking.revision,childId};
 const first=await x.service.issue("staff",i);assert.equal(first.ok,true);
 const save=x.repo.compareAndSet;let replacement;
 x.repo.compareAndSet=async(v,s)=>{
  if(!replacement&&s.checkins.some(c=>c.status==="checking")){
   x.repo.compareAndSet=save;
   replacement=await x.service.issue("staff",i);assert.equal(replacement.ok,true);
   return {status:"conflict"};
  }
  return save(v,s);
 };
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:first.code})).ok,false);
 const state=(await x.repo.read()).state;
 assert.equal(state.checkins.find(c=>c.status==="issued").attempts,0);
 assert.equal((await x.service.redeem("student",{bookingId:i.bookingId,code:replacement.code})).ok,true);
});

async function ci5ManualAttendance(x){
 const snap=await x.repo.read(),revision="manual-revision-00001",at=start+60000;
 const b={...snap.state.bookings[0],bookingStatus:"attended",revision,updatedAt:at};
 await x.repo.compareAndSet(snap.version,{...snap.state,bookings:[b],n5:[{key:"a".repeat(64),fingerprint:"b".repeat(64),bookingId:b.bookingId,childId,actorId:"fixture-staff-0001",kind:"manual-attendance",at,revision,reason:"Staff verified arrival"}]});
 return b;
}
test("CI5 manual attendance grants one session without a code or duplicate attendance",async()=>{
 const x=fixture(),b=await ci5ManualAttendance(x);
 const r=await x.service.claimManual("student",{bookingId:b.bookingId});assert.equal(r.ok,true);
 assert.equal((await x.service.verifyPass("student")).bookingId,b.bookingId);
 assert.equal(await x.service.verifyPass("other-session"),null);
 assert.equal((await x.service.claimManual("other-session",{bookingId:b.bookingId})).ok,false);
 const s=(await x.repo.read()).state;assert.equal(s.n5.length,1);assert.equal(s.checkins.length,1);assert.equal(s.learning,undefined);
});
test("CI5 manual claim requires confirmed attendance, matching student and active membership",async()=>{
 const x=fixture(),i={bookingId:booking.bookingId};
 assert.equal((await x.service.claimManual("student",i)).ok,false);
 await ci5ManualAttendance(x);
 assert.equal((await x.service.claimManual("other-child",i)).ok,false);
 x.setPaid(false);assert.equal((await x.service.claimManual("student",i)).ok,false);
 assert.equal((await x.repo.read()).state.checkins,undefined);
});
test("CI5 concurrent manual claims bind only one session and revocation cannot silently regrant",async()=>{
 const x=fixture(),b=await ci5ManualAttendance(x),i={bookingId:b.bookingId};
 const results=await Promise.all([x.service.claimManual("student",i),x.service.claimManual("other-session",i)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 x.setPaid(false);await x.service.verifyPass(results[0].ok?"student":"other-session");
 x.setPaid(true);assert.equal((await x.service.claimManual("student",i)).ok,false);assert.equal((await x.service.claimManual("other-session",i)).ok,false);
});
