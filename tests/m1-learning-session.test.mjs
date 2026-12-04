import {test} from "node:test";import assert from "node:assert/strict";import {validateLearning} from "../src/backend/m1/booking/learning-state.js";import {dispatchAdminLearning,studentLearningFromContext} from "../src/backend/m1/learning-session.js";
const start=Date.parse("2026-12-04T10:00:00+08:00"),b={bookingId:"booking-123456789",activity:"robotics",startAt:start,endAt:start+3600000},row={bookingId:b.bookingId,passRevision:"revision-123456789",staffId:"staff-preview-owner",authorizedAt:start,startedAt:start+1000,endsAt:b.endAt,endedAt:null};
test("A7 rejects duplicate, extended and orphan sessions",()=>{assert.doesNotThrow(()=>validateLearning({bookings:[b],learning:[row]}));for(const learning of [[row,row],[{...row,endsAt:b.endAt+1}],[{...row,bookingId:"unknown-123456789"}]])assert.throws(()=>validateLearning({bookings:[b],learning}));});
test("A7 admin list fails closed before any read without permission",async()=>{const r=await dispatchAdminLearning({input:{action:"learning-sessions",day:"2026-12-04",page:1},resolveStaff:async()=>null,db:{get:async()=>{throw Error("unexpected");}}});assert.equal(r.status,"ADMIN_ACCESS_REQUIRED");});

function automaticFixture({prior=null,valid=true,conflict=false}={}){
 let now=start+180000,version=1,writes=0,attempts=0;
 const booking={...b,bookingStatus:"attended",revision:row.passRevision};
 const pass={bookingId:b.bookingId,revision:row.passRevision,validUntil:b.endAt};
 let state={bookings:[booking],learning:prior?[prior]:[],checkins:[{bookingId:b.bookingId,status:"redeemed",grantRevision:row.passRevision,validUntil:b.endAt}]};
 const service={verifyPass:async()=>valid&&now<pass.validUntil?pass:null};
 const repository={read:async()=>({version,state}),compareAndSet:async(v,next)=>{
  attempts++;if(v!==version)return {status:"conflict"};
  if(conflict&&attempts===1){version++;return {status:"conflict"};}
  validateLearning(next);state=next;writes++;version++;return {status:"committed"};
 }};
 return {run:()=>studentLearningFromContext({repository,service,clock:{now:()=>now}}),advance:n=>{now+=n;},state:()=>state,writes:()=>writes};
}
test("LS1 verified check-in starts automatically, late arrival ends at booking end and refresh never resets it",async()=>{
 const f=automaticFixture({conflict:true}),first=await f.run();
 assert.equal(first.status,"LEARNING_RUNNING");assert.equal(first.endsAt,b.endAt);assert.equal(f.state().learning[0].startedAt,start+180000);
 assert.equal(f.state().learning[0].staffId,"staff-system-checkin-auto");assert.equal(f.state().learningAudit.length,1);
 f.advance(60000);assert.equal((await f.run()).endsAt,b.endAt);assert.equal(f.writes(),1);
 f.advance(3600000);assert.equal((await f.run()).status,"CHECKIN_REQUIRED");assert.equal(f.writes(),1);
});
test("LS1 no verified pass, staff-ended or mismatched revision never opens learning",async()=>{
 const missing=automaticFixture({valid:false});assert.equal((await missing.run()).status,"CHECKIN_REQUIRED");assert.equal(missing.writes(),0);
 for(const prior of [{...row,endedAt:start+10000},{...row,passRevision:"old-revision-123456"}]){
  const f=automaticFixture({prior});assert.equal((await f.run()).status,"LEARNING_NOT_AUTHORIZED");assert.equal(f.writes(),0);
 }
});
test("LS1 existing authorized session starts automatically without duplicating audit",async()=>{
 const f=automaticFixture({prior:{...row,startedAt:null,endsAt:null}});assert.equal((await f.run()).status,"LEARNING_RUNNING");assert.equal(f.writes(),1);assert.equal(f.state().learning[0].staffId,row.staffId);
});
