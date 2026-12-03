import test from 'node:test';
import {createAccountService} from '../src/backend/v2/account-service.js';
// All cryptographic/provider doubles here are intentionally fake; never use them in a live adapter.
const clone=x=>JSON.parse(JSON.stringify(x));
function makeStore(initial){let s=clone(initial),v=0;return {async read(){return {state:clone(s),version:v}},async compareAndSet(expected,next){if(expected!==v)return {status:"conflict"};s=clone(next);v++;return {status:"committed",version:v}}}}
function fixture(overrides={}){let seq=0,now=1796000000000;const newId=()=>`id-${++seq}`;const store=makeStore({attempts:[],students:[],periods:[],payments:[],outbox:[],rates:[],sessions:[],refunds:[],audit:[]});const evidence=new Map();const crypto={hashPin:async(i,p)=>`fixture-only:${i}:${p}`,verifyPin:async(i,p,h)=>h===`fixture-only:${i}:${p}`,rateDigest:(k,n)=>`${k}:${n}`,sessionToken:()=>newId(),sessionDigest:t=>`fixture-digest:${t}`};const service=createAccountService({store,crypto,clock:()=>now,newId,limits:{global:20,nickname:3,windowMs:100,sessionMs:1000},dummyCredential:"fixture-only:dummy:000000",resolveParentProof:async a=>a,observePayment:async a=>evidence.get(a),resolvePeriod:async({paidAt})=>({startAt:paidAt,endAtExclusive:paidAt+86400000}),resolveAdmin:async a=>a==="admin"?{id:"admin",permissions:["payment:refund"]}:null,...overrides});const parent=(a,student)=>({attemptId:a,parentId:"parent-1",studentId:student,consentVersion:"consent-1",verified:true,expiresAt:now+5000});const pay=(p,ref)=>evidence.set(p.attemptId,{environment:"sandbox",kind:"manual-membership",authenticated:true,state:"succeeded",refundedMinor:0,currency:"MYR",providerRef:ref,evidenceRef:"evidence-1",paidAt:now,attemptId:p.attemptId,studentId:p.studentId,parentId:p.parentId,amountMinor:36000});const complete=(p,n)=>service.complete(p,{attemptId:p.attemptId,fullName:"Fixture Student",dob:"2014-01-01",nickname:n,pin:"123456"});const register=async(p,n,ref)=>{await service.begin(p,p.attemptId);pay(p,ref);await service.reconcile(p.attemptId);return complete(p,n)};return {store,service,parent,pay,complete,register,evidence,advance:n=>now+=n};}
const eq=(a,b)=>{if(a!==b)throw Error(`${a} !== ${b}`)};
test("unverified parent, prepayment and sibling separation",async()=>{const f=fixture(),a=f.parent("a","s1"),b=f.parent("b","s2");eq((await f.service.begin({...a,verified:false},"a")).error,"FORBIDDEN");await f.service.begin(a,"a");eq((await f.complete(a,"Robot")).error,"PROVIDER_UNVERIFIED");eq((await f.register(a,"Robot","pay1")).ok,true);eq((await f.register(b,"Drone","pay2")).ok,true);const s=(await f.store.read()).state;eq(s.students.length,2);eq(s.periods.length,2);eq(s.students[0].parentId,s.students[1].parentId);});
test("concurrent normalized nickname uniqueness",async()=>{const f=fixture(),a=f.parent("a","s1"),b=f.parent("b","s2");for(const p of [a,b]){await f.service.begin(p,p.attemptId);f.pay(p,p.attemptId);await f.service.reconcile(p.attemptId)}const outcomes=await Promise.all([f.complete(a," ROBOT "),f.complete(b,"Ｒobot")]);eq(outcomes.filter(x=>x.ok).length,1);eq((await f.store.read()).state.students.length,1)});
test("registration continuation does not duplicate",async()=>{const f=fixture(),a=f.parent("a","s1");await f.register(a,"Robot","pay1");eq((await f.service.resume(a,"a")).attempt.status,"complete");eq((await f.complete(a,"Robot")).ok,true);eq((await f.service.resume({...a,parentId:"wrong"},"a")).error,"FORBIDDEN");eq((await f.store.read()).state.outbox.length,2)});
test("nickname-only login, isolated sessions, signout and expiry",async()=>{const f=fixture(),a=f.parent("a","s1"),b=f.parent("b","s2");await f.register(a,"Robot","pay1");await f.register(b,"Drone","pay2");const x=await f.service.signIn({nickname:"robot",pin:"123456"}),y=await f.service.signIn({nickname:"drone",pin:"123456"});eq((await f.service.resolve(x.token)).id,"s1");eq((await f.service.resolve(y.token)).id,"s2");await f.service.signOut(x.token);eq(await f.service.resolve(x.token),null);eq((await f.service.resolve(y.token)).id,"s2");f.advance(1000);eq(await f.service.resolve(y.token),null)});
test("rate reservation before concurrent verification",async()=>{const f=fixture(),a=f.parent("a","s1");await f.register(a,"Robot","pay1");await Promise.all([1,2,3,4].map(()=>f.service.signIn({nickname:"robot",pin:"000000"})));eq((await f.service.signIn({nickname:"robot",pin:"123456"})).error,"UNAUTHENTICATED");f.advance(100);eq((await f.service.signIn({nickname:"robot",pin:"123456"})).ok,true)});
test("duplicate provider reconciliation and cross-student payment refusal",async()=>{const f=fixture(),a=f.parent("a","s1"),b=f.parent("b","s2");await f.service.begin(a,"a");await f.service.begin(b,"b");f.pay(a,"pay1");f.pay(b,"pay1");const xs=await Promise.all([f.service.reconcile("a"),f.service.reconcile("a")]);eq(xs[0].paymentId,xs[1].paymentId);eq((await f.service.reconcile("b")).error,"CONFLICT");const s=(await f.store.read()).state;eq(s.payments.length,1);eq(s.outbox.length,1)});
test("unverified or mismatched payment fails closed",async()=>{const f=fixture(),a=f.parent("a","s1");await f.service.begin(a,"a");f.pay(a,"pay1");f.evidence.get("a").authenticated=false;eq((await f.service.reconcile("a")).error,"PROVIDER_UNVERIFIED");f.evidence.get("a").authenticated=true;f.evidence.get("a").amountMinor=1;eq((await f.service.reconcile("a")).error,"PROVIDER_UNVERIFIED");eq((await f.store.read()).state.payments.length,0)});
test("refund approval audited and idempotent, no provider refund",async()=>{const f=fixture(),a=f.parent("a","s1");await f.register(a,"Robot","pay1");const p=(await f.store.read()).state.payments[0];eq((await f.service.requestRefund("student",p.id)).error,"FORBIDDEN");const x=await f.service.requestRefund("admin",p.id),y=await f.service.requestRefund("admin",p.id);eq(x.refundId,y.refundId);eq(x.status,"approved-pending-policy");eq((await f.store.read()).state.audit.length,1)});

test("manual renewal reservation is parent scoped and existing history retained",async()=>{
 const f=fixture(),p=f.parent("registration","s1");await f.register(p,"Robot","pay1");
 const q=f.parent("renewal","s1");eq((await f.service.beginRenewal({...q,parentId:"wrong"},"renewal")).error,"FORBIDDEN");
 eq((await f.service.beginRenewal(q,"renewal")).ok,true);eq((await f.service.beginRenewal(q,"renewal")).ok,true);
 eq((await f.complete(q,"Robot")).error,"FORBIDDEN");
 f.advance(86400000);f.pay(q,"pay2");eq((await f.service.reconcile("renewal")).ok,true);
 const s=(await f.store.read()).state;eq(s.students.length,1);eq(s.periods.length,2);eq(s.payments.length,2);
 eq(s.periods[0].paidPriceMinor,36000);eq(s.periods[1].studentId,"s1");
});
test("early renewal overlapping period remains blocked",async()=>{
 const f=fixture(),p=f.parent("registration","s1");await f.register(p,"Robot","pay1");
 const q=f.parent("renewal","s1");await f.service.beginRenewal(q,"renewal");f.pay(q,"pay2");
 eq((await f.service.reconcile("renewal")).error,"CONFLICT");eq((await f.store.read()).state.periods.length,1);
});

test("authenticated student profile exposes only persisted metadata and enrollment time",async()=>{
 const f=fixture(),p=f.parent("profile","student-profile");await f.register(p,"ProfileStudent","payment-profile");
 const login=await f.service.signIn({nickname:"profilestudent",pin:"123456"});eq(login.ok,true);
 const result=await f.service.readProfile(login.token);eq(result.ok,true);eq(result.profile.studentId,"student-profile");eq(result.profile.displayName,"Fixture Student");eq(result.profile.studentCode,null);eq(typeof result.profile.enrolledAt,"string");eq(result.profile.accountStatus,"active");
 await f.service.signOut(login.token);eq((await f.service.readProfile(login.token)).error,"UNAUTHENTICATED");
});

test("shared nickname reservation is required for cloud-style registration across independent stores",async()=>{
 const claims=new Map(),reserveNickname=async({proof,nickname})=>{
  const owner=proof.parentId+':'+proof.studentId+':'+proof.attemptId;
  if(claims.has(nickname)&&claims.get(nickname)!==owner)return {status:'conflict'};
  claims.set(nickname,owner);return {status:'reserved',claimId:'claim-'+nickname};
 };
 const options={requireNicknameClaim:true,reserveNickname,resolveParentProofSnapshot:actor=>actor};
 const a=fixture(options),b=fixture(options),pa=a.parent('a','s1'),pb=b.parent('b','s2');
 const result=await Promise.all([a.register(pa,' Ｒobot ','p1'),b.register(pb,'robot','p2')]);
 eq(result.filter(x=>x.ok).length,1);eq(claims.size,1);
 eq((await a.store.read()).state.students.length+(await b.store.read()).state.students.length,1);
});
test("missing or uncertain nickname claim never creates a student",async()=>{
 for(const reserveNickname of [undefined,async()=>({status:'unconfirmed'}),async()=>({status:'reserved'})]){
  const f=fixture({requireNicknameClaim:true,reserveNickname,resolveParentProofSnapshot:actor=>actor}),p=f.parent('a','s1');
  eq((await f.register(p,'Robot','p1')).error,'PROVIDER_UNVERIFIED');
  eq((await f.store.read()).state.students.length,0);
 }
});
test("nickname claim is not attempted before payment or for an unauthorized proof",async()=>{
 let calls=0;
 const f=fixture({requireNicknameClaim:true,resolveParentProofSnapshot:actor=>actor,reserveNickname:async()=>{calls++;return {status:'reserved',claimId:'claim'}}}),p=f.parent('a','s1');
 await f.service.begin(p,'a');eq((await f.complete(p,'Robot')).error,'PROVIDER_UNVERIFIED');
 eq((await f.complete({...p,verified:false},'Robot')).error,'FORBIDDEN');eq(calls,0);
});
