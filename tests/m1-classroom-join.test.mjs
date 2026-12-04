import {test} from "node:test";
import {dispatchAdminLearning,studentLearning} from "../src/backend/m1/learning-session.js";
import assert from "node:assert/strict";
import {createClassroomJoin} from "../src/backend/m1/booking/classroom-join.js";
import {createClassroomCodeEngine} from "../src/backend/m1/booking/classroom-code.js";
import {createCombinedCheckin} from "../src/backend/m1/booking/checkin-service.js";
import {validateSchedule} from "../src/backend/m1/booking/repository.js";
import {attendanceDetailRows} from "../src/backend/m1/admin-reports.js";
import {createNicknameIdentity} from "../src/backend/m1/student-nickname-auth.js";
const start=Date.parse("2026-12-04T10:00:00+08:00"),end=start+3600000,secret="ab".repeat(32),passSecret="cd".repeat(32),childId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),accountId="s1-"+"c".repeat(64),token="a".repeat(43);
async function fixture({walkIn=false,full=false,limit=null}={}){
 let now=start+1000,version=1,commits=0,charges=0,mode="",serial=0,actor={childId,accountId,sessionVersion:"session-v1",sessionToken:token},eligible=true;
 const booking={bookingId:"booking-123456789",childId,parentId,activity:"robotics",day:"2026-12-04",startAt:start,endAt:end,bookingStatus:"booked",revision:"revision-123456789",createdAt:start-1000,updatedAt:start-1000};
 let state={scope:"combined-scheduling-preview-v1",commands:[],bookings:walkIn?(full?Array.from({length:5},(_,i)=>({...booking,bookingId:'other-booking-id-'+i,childId:'qa-j2-'+String(i).repeat(64),revision:'other-revision-id-'+i})):[]):[booking],classroomSessions:[{id:"classroom-session-1",day:booking.day,startAt:start,endAt:end,openedAt:now,closedAt:null,staffId:"staff-preview-owner"}]};
 if(limit!==null)state.capacityOverrides=[{startAt:start,limit,revision:"capacity-revision-01",staffId:"staff-preview-owner",updatedAt:now,grandfathered:state.bookings.length>limit?state.bookings.map(b=>b.bookingId):[]}];
 const repository={read:async()=>({version,state:structuredClone(state)}),compareAndSet:async(v,s)=>{commits++;if(mode==="conflict"){mode="";version++;return {status:"conflict"};}if(v!==version)return {status:"conflict"};validateSchedule(s);state=structuredClone(s);version++;return {status:mode==="unconfirmed"?"unconfirmed":"committed"};}};
 let plain="012345";
 const issuer=createClassroomCodeEngine({repository,clock:()=>now,secret,newCode:()=>plain,resolveStaff:async()=>({staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]})});
 assert.equal((await issuer.issue(null,{sessionId:"classroom-session-1",expectedGeneration:0})).ok,true);commits=0;
 const common={repository,clock:()=>now,resolveStudent:async()=>actor,readOwner:async()=>({childId,parentId,accountId,stateVersion:"owner-v1"}),readEligibility:async()=>({membership:eligible?"active":"inactive",validUntil:end})};
 const e=createClassroomJoin({...common,secret,passSecret,newId:()=>("classroom-grant-id-"+(++serial)),rate:{reserve:async(kind)=>{if(kind==="payer")charges++;return true;}}});
 const legacy=createCombinedCheckin({...common,secret:passSecret,resolveStaff:async()=>null});
 return {e,legacy,rotate:async()=>{plain="654321";return issuer.issue(null,{sessionId:"classroom-session-1",expectedGeneration:1});},commits:()=>commits,charges:()=>charges,state:()=>structuredClone(state),at:v=>now=v,mode:v=>mode=v,auth:v=>actor=v,eligible:v=>eligible=v,close:()=>{state.classroomSessions[0].closedAt=now;version++;}};
}
test("one scheduling commit records attendance, audit and legacy-compatible pass; no timer starts",async()=>{const f=await fixture(),r=await f.e.join("012345");assert.equal(r.status,"CHECKED_IN");assert.equal(f.commits(),1);assert.equal(f.state().bookings[0].bookingStatus,"attended");assert.equal(f.state().n5.length,1);assert.equal(f.state().checkins.length,1);assert.equal(f.state().learning,undefined);assert.equal((await f.legacy.verifyPass(null)).bookingId,r.bookingId);});
test("wrong code and inactive membership cannot mutate attendance",async()=>{const f=await fixture();assert.equal((await f.e.join("123456")).status,"CLASSROOM_CODE_REFUSED");f.eligible(false);assert.equal((await f.e.join("012345")).status,"MEMBERSHIP_REQUIRED");assert.equal(f.commits(),0);assert.equal(f.state().bookings[0].bookingStatus,"booked");});
test("same session recovers once even after close; other device requires staff",async()=>{const f=await fixture(),r=await f.e.join("012345");f.close();assert.deepEqual(await f.e.join("012345"),r);assert.equal(f.commits(),1);f.auth({childId,accountId,sessionVersion:"session-v2",sessionToken:"b".repeat(43)});assert.equal((await f.e.join("012345")).status,"CLASSROOM_STAFF_REQUIRED");assert.equal(f.commits(),1);});
test("known CAS conflict retries without a second attempt reservation",async()=>{const f=await fixture();f.mode("conflict");assert.equal((await f.e.join("012345")).status,"CHECKED_IN");assert.equal(f.charges(),1);assert.equal(f.commits(),2);assert.equal(f.state().n5.length,1);});
test("uncertain commit is not blindly replayed; original session can reconcile",async()=>{const f=await fixture();f.mode("unconfirmed");assert.equal((await f.e.join("012345")).status,"COMMIT_UNCONFIRMED");assert.equal(f.commits(),1);assert.equal((await f.e.join("012345")).status,"CHECKED_IN");assert.equal(f.commits(),1);});
test("nickname dispatcher recognizes join and refuses malformed or unauthenticated calls",async()=>{const id=createNicknameIdentity({db:{},crypto:{},clock:{now:()=>start},rate:{}});assert.equal((await id.dispatch({action:"nickname-classroom-join",code:"12"})).body.status,"INVALID_INPUT");assert.equal((await id.dispatch({action:"nickname-classroom-join",code:"012345"})).body.status,"STUDENT_AUTH_REQUIRED");});

test("LS1 classroom pass automatically starts real learning dispatcher once and expires at booking end",async()=>{
 const f=await fixture();
 const joined=await f.e.join("012345");assert.equal(joined.status,"CHECKED_IN");
 let now=start+1000,row={environment:"private-preview",stateVersion:"schedule-v1",stateJson:JSON.stringify(f.state())},writes=0;
 const crypto={identityDigest:(scope,value)=>scope==="m1-a6-checkin-key-v1"?passSecret:scope==="m1-initial-membership-v1"?"membership-fixture":scope==="m1-p6-payment-binding"?"payment-fixture":"renewal-fixture"};
 const activatedAt=Date.parse("2026-11-04T11:00:00+08:00");
 const payment={parentId,reference:"p5-"+"d".repeat(32),providerId:"provider-fixture",paymentId:"payment-fixture",amountMinor:36000,currency:"MYR"};
 const membership={...payment,scope:"m1-initial-membership-v1",environment:"sandbox",studentId:childId,accountId,course:"robot",status:"active",activatedAt,expiresAt:end};
 const billing=record=>({environment:"sandbox-qa",stateVersion:"billing-v1",stateJson:JSON.stringify(record)});
 const db={get:async(collection,id)=>{
  if(collection==="NizarSchedulingPreview"&&id==="combined-scheduling-preview-v1")return structuredClone(row);
  if(collection==="Children"&&id===childId)return {childId,parentId,accountStatus:"preview-test",stateVersion:"child-v1"};
  if(collection==="M1StudentAccounts"&&id===accountId)return {studentId:childId,accountStatus:"preview-test",stateVersion:"account-v1"};
  if(collection==="SandboxBillingState"&&id==="membership-m1-membership-fixture")return billing(membership);
  if(collection==="SandboxBillingState"&&id==="p6-payment-fixture")return billing({...payment,scope:"m1-p6-payment-binding"});
  return null;
 },replaceIfVersion:async(collection,id,expected,next)=>{assert.equal(collection,"NizarSchedulingPreview");assert.equal(id,"combined-scheduling-preview-v1");if(row.stateVersion!==expected)return false;row=structuredClone(next);writes++;return true;}};
 const clock={now:()=>now},staff={staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]};
 let actor={childId,accountId,sessionVersion:"session-v1",sessionToken:token};
 const args={db,clock,crypto,resolveStudent:async()=>actor};
 const booking=f.state().bookings[0],input={action:"authorize-learning",bookingId:booking.bookingId,revision:booking.revision};
 assert.equal((await dispatchAdminLearning({input,db,clock,resolveStaff:async()=>({...staff,permissions:["schedule:read"]})})).status,"ADMIN_ACCESS_REQUIRED");
 const running=await studentLearning(args);assert.equal(running.status,"LEARNING_RUNNING");assert.equal(running.endsAt,end);assert.equal(writes,1);
 assert.equal(JSON.parse(row.stateJson).learning[0].startedAt,now);
 assert.equal((await dispatchAdminLearning({input,db,clock,resolveStaff:async()=>staff})).status,"LEARNING_ALREADY_AUTHORIZED");
 now+=1000;
 assert.equal((await studentLearning({...args,start:true})).endsAt,end);assert.equal(writes,1);
 actor={...actor,sessionToken:"b".repeat(43)};assert.equal((await studentLearning(args)).status,"CHECKIN_REQUIRED");
 actor={...actor,sessionToken:token};now=end;
 assert.equal((await studentLearning(args)).ok,false);assert.equal(writes,1);
});

test("CI-N8 replaced shared code cannot record attendance, current code still works",async()=>{
 const f=await fixture();assert.equal((await f.rotate()).status,"CLASSROOM_CODE_ISSUED");const before=f.commits();
 assert.equal((await f.e.join("012345")).status,"CLASSROOM_CODE_REFUSED");assert.equal(f.commits(),before);
 assert.equal((await f.e.join("654321")).status,"CHECKED_IN");assert.equal(f.commits(),before+1);
});
test("CI-N8 closed or expired classroom never records new attendance",async()=>{
 const f=await fixture();f.close();assert.equal((await f.e.join("012345")).status,"CLASSROOM_NOT_OPEN");assert.equal(f.commits(),0);
 const g=await fixture();g.at(end);assert.equal((await g.e.join("012345")).status,"CLASSROOM_NOT_OPEN");assert.equal(g.commits(),0);
});

test("SC2 walk-in without reservation checks in at 10:03 in one commit and retains session end",async()=>{
 const f=await fixture({walkIn:true});f.at(start+180000);
 const r=await f.e.join("012345");
 assert.equal(r.status,"CHECKED_IN");assert.equal(r.validUntil,end);assert.equal(f.commits(),1);
 assert.equal(f.state().bookings.length,1);assert.equal(f.state().bookings[0].bookingStatus,"attended");
 assert.equal(f.state().bookings[0].createdAt,start+180000);
 assert.deepEqual(f.state().n5.map(a=>a.kind),["walk-in","verified-check-in"]);assert.equal(f.state().checkins.length,1);
 assert.equal((await f.legacy.verifyPass(null)).bookingId,r.bookingId);
 assert.deepEqual(await f.e.join("012345"),r);assert.equal(f.commits(),1);
});
test("SC2 rejects full session and never creates booking for incorrect code or unpaid membership",async()=>{
 const full=await fixture({walkIn:true,full:true});assert.equal((await full.e.join("012345")).status,"SLOT_FULL");assert.equal(full.commits(),0);
 const f=await fixture({walkIn:true});assert.equal((await f.e.join("123456")).status,"CLASSROOM_CODE_REFUSED");assert.equal(f.state().bookings.length,0);
 f.eligible(false);assert.equal((await f.e.join("012345")).status,"MEMBERSHIP_REQUIRED");assert.equal(f.commits(),0);
});
test("SC2 booked late arrival keeps original booking and expires on time",async()=>{
 const f=await fixture();f.at(start+180000);const r=await f.e.join("012345");
 assert.equal(r.status,"CHECKED_IN");assert.equal(r.bookingId,"booking-123456789");assert.equal(r.validUntil,end);assert.equal(f.state().bookings.length,1);
 const g=await fixture({walkIn:true});g.at(end);assert.equal((await g.e.join("012345")).status,"CLASSROOM_NOT_OPEN");assert.equal(g.commits(),0);
});
test("SC2 walk-in CAS conflict retains one attendance and one attempt",async()=>{
 const f=await fixture({walkIn:true});f.mode("conflict");assert.equal((await f.e.join("012345")).status,"CHECKED_IN");assert.equal(f.charges(),1);assert.equal(f.state().bookings.length,1);assert.deepEqual(f.state().n5.map(a=>a.kind),["walk-in","verified-check-in"]);
});

test("SC3 keeps all reserved seats through grace period, releases only one on correct walk-in",async()=>{
 const f=await fixture({walkIn:true,full:true});f.at(start+14*60000);
 assert.equal((await f.e.join("012345")).status,"SLOT_FULL");assert.equal(f.commits(),0);
 f.at(start+16*60000);
 assert.equal((await f.e.join("123456")).status,"CLASSROOM_CODE_REFUSED");assert.equal(f.commits(),0);assert.equal(f.state().bookings.filter(b=>b.bookingStatus==="cancelled").length,0);
 const joined=await f.e.join("012345");assert.equal(joined.status,"CHECKED_IN");assert.equal(f.commits(),1);
 const s=f.state();assert.equal(s.bookings.length,6);assert.equal(s.bookings.filter(b=>b.bookingStatus!=="cancelled").length,5);
 const release=s.n5.filter(a=>a.kind==="reservation-released");assert.equal(release.length,1);
 assert.equal(s.bookings.find(b=>b.bookingId===release[0].bookingId).bookingStatus,"cancelled");
 assert.equal(s.n5.filter(a=>a.kind==="verified-check-in").length,1);assert.equal(s.n4,undefined);
 assert.deepEqual(await f.e.join("012345"),joined);assert.equal(f.commits(),1);
});
test("SC3 late booked arrival retains reservation without releasing anyone",async()=>{
 const f=await fixture();f.at(start+20*60000);
 const r=await f.e.join("012345");assert.equal(r.bookingId,"booking-123456789");assert.equal(f.state().n5.length,1);
});
test("SC3 never releases reservation on inactive membership or expired classroom",async()=>{
 const f=await fixture({walkIn:true,full:true});f.at(start+20*60000);f.eligible(false);
 assert.equal((await f.e.join("012345")).status,"MEMBERSHIP_REQUIRED");assert.equal(f.commits(),0);assert.equal(f.state().bookings.length,5);
 f.at(end);assert.equal((await f.e.join("012345")).status,"CLASSROOM_NOT_OPEN");assert.equal(f.commits(),0);
});
test("SC3 release and check-in survive CAS retry without duplicate audits",async()=>{
 const f=await fixture({walkIn:true,full:true});f.at(start+20*60000);f.mode("conflict");
 assert.equal((await f.e.join("012345")).status,"CHECKED_IN");assert.equal(f.charges(),1);
 assert.equal(f.state().n5.filter(a=>a.kind==="reservation-released").length,1);assert.equal(f.state().bookings.length,6);
});

test("SC10 actual shared-code admission appears as walk-in in attendance CSV projection",async()=>{
 const f=await fixture({walkIn:true,limit:15});f.at(start+180000);
 const r=await f.e.join("012345");assert.equal(r.status,"CHECKED_IN");
 const nextDay=Date.parse("2026-12-05T00:01:00+08:00");
 const rows=attendanceDetailRows(f.state(),nextDay,7);
 assert.equal(rows.length,1);assert.equal(rows[0][5],"walk-in");assert.equal(rows[0][8],180);
 assert.deepEqual(await f.e.join("012345"),r);assert.equal(f.state().n5.length,2);
});
test("SC10 zero or overallocated capacity blocks walk-in without cancelling existing reservations",async()=>{
 const zero=await fixture({walkIn:true,limit:0});assert.equal((await zero.e.join("012345")).status,"SLOT_FULL");assert.equal(zero.commits(),0);
 const over=await fixture({walkIn:true,full:true,limit:2});over.at(start+20*60000);
 assert.equal((await over.e.join("012345")).status,"SLOT_FULL");assert.equal(over.commits(),0);assert.equal(over.state().bookings.filter(b=>b.bookingStatus==="cancelled").length,0);
 const reserved=await fixture({limit:0});reserved.at(start+180000);
 assert.equal((await reserved.e.join("012345")).status,"CHECKED_IN");assert.equal(reserved.state().bookings.length,1);
});
