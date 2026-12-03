import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runtimeFor} from './v2-wix-qa-fixture.mjs';
import {createPhase2SettlementClaims} from '../src/backend/v2/wix-settlement-claims.js';
import {createAccountService} from '../src/backend/v2/account-service.js';
import {createHash} from 'node:crypto';
const now=Date.now();
const o={authenticated:true,environment:'sandbox',kind:'manual-membership',state:'succeeded',currency:'MYR',amountMinor:36000,refundedMinor:0,paidAt:now-1,evidenceRef:'a'.repeat(64),businessId:'merchant',providerRef:'payment-1',checkoutProviderRef:'checkout-1',checkoutOperationId:'op-1',attemptId:'a1',studentId:'s1',parentId:'p1'};
function api(){
 const rows=new Map();let calls=0;
 const request=async(url,init)=>{
  calls++;assert.equal(new URL(url).origin,'https://www.wixapis.com');
  const id=decodeURIComponent(new URL(url).pathname.split('/').pop());
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  assert.equal(init.method,'POST');
  const body=JSON.parse(init.body),item={...body.dataItem,dataCollectionId:body.dataCollectionId};
  if(rows.has(item.id))return reply({},409);
  rows.set(item.id,item);return reply({dataItem:item});
 };
 return {rows,request,calls:()=>calls};
}
test('verified global settlement reference admits only one owner across independent runtime instances',async()=>{
 const f=api(),other={...o,attemptId:'a2',studentId:'s2',parentId:'p2'};
 const a=createPhase2SettlementClaims({runtime:await runtimeFor(f.request),resolveVerifiedSettlement:async()=>o});
 const b=createPhase2SettlementClaims({runtime:await runtimeFor(f.request),resolveVerifiedSettlement:async()=>other});
 const result=await Promise.all([a.reserve({attemptId:o.attemptId,observation:o}),b.reserve({attemptId:other.attemptId,observation:other})]);
 assert.deepEqual(result.map(r=>r.status).sort(),['conflict','reserved']);
 const winner=result[0].status==='reserved'?a:b,input=result[0].status==='reserved'?o:other;
 assert.equal((await winner.reserve({attemptId:input.attemptId,observation:{...input,evidenceRef:'b'.repeat(64)}})).status,'reserved');
 assert.equal(f.rows.size,1);
 const stored=JSON.stringify([...f.rows.values()]);
 assert.ok(!stored.includes('payment-1')&&!stored.includes('checkout-1'));
});
test('missing, refunded, forged, mismatched and live payment evidence never reaches storage',async()=>{
 const f=api(),runtime=await runtimeFor(f.request);
 const a=createPhase2SettlementClaims({runtime,resolveVerifiedSettlement:async()=>o});
 for(const patch of [{authenticated:false},{environment:'live'},{refundedMinor:1},{amountMinor:1},{providerRef:'other'},{parentId:'other'}]){
  assert.equal((await a.reserve({attemptId:o.attemptId,observation:{...o,...patch}})).status,'denied');
 }
 const missing=createPhase2SettlementClaims({runtime,resolveVerifiedSettlement:async()=>null});
 assert.equal((await missing.reserve({attemptId:o.attemptId,observation:o})).status,'denied');assert.equal(f.calls(),0);
});
test('transport uncertainty retains hold, never confirms payment',async()=>{
 const a=createPhase2SettlementClaims({runtime:await runtimeFor(async()=>new Response('{}',{status:503})),resolveVerifiedSettlement:async()=>o});
 assert.equal((await a.reserve({attemptId:o.attemptId,observation:o})).status,'unconfirmed');
});
function accountFixture(claim){
 const a={id:o.attemptId,parentId:o.parentId,studentId:o.studentId,consentVersion:'c1',status:'awaiting-payment',amountMinor:36000,currency:'MYR'};
 const binding=createHash('sha256').update(JSON.stringify([a.id,a.parentId,a.studentId,a.consentVersion,36000,'MYR'])).digest('hex');
 let state={attempts:[a],students:[],periods:[],payments:[],outbox:[],rates:[],sessions:[],refunds:[],audit:[],providerEffects:[{key:'checkout:'+a.id,kind:'checkout',state:'accepted',binding,operationId:o.checkoutOperationId,receipt:{providerRef:o.checkoutProviderRef}}],paymentInbox:[{eventKey:o.evidenceRef,businessId:o.businessId,environment:'sandbox',operationId:o.checkoutOperationId,checkoutProviderRef:o.checkoutProviderRef,state:'pending',receivedAt:now-1}]};
 let v=0,id=0,calls=0;
 const store={read:async()=>({version:v,state:structuredClone(state)}),compareAndSet:async(expected,next)=>{if(expected!==v)return {status:'conflict'};state=structuredClone(next);return {status:'committed',version:++v}}};
 const opts={store,crypto:{},clock:()=>now,newId:()=>String(++id),limits:{global:20,nickname:3,windowMs:100,sessionMs:1000},dummyCredential:'fixture',observePayment:async()=>o,resolvePeriod:async()=>({startAt:now,endAtExclusive:now+1000}),requireCheckoutReceipt:true,requireVerifiedPaymentEvent:true,requireSettlementClaim:true,reserveSettlement:async input=>{calls++;assert.equal(input.observation.providerRef,o.providerRef);return claim}};
 return {opts,store,calls:()=>calls};
}
test('account credit requires verified inbox, checkout and shared claim before first membership write',async()=>{
 for(const [status,expected] of [['conflict','CONFLICT'],['unconfirmed','PROVIDER_UNVERIFIED'],['reserved',null]]){
  const f=accountFixture({status,claimId:'qa-v2-claim'}),svc=createAccountService(f.opts);
  const r=await svc.reconcile(o.attemptId),{state}=await f.store.read();
  assert.equal(f.calls(),1);
  if(expected){assert.deepEqual(r,{ok:false,error:expected});assert.equal(state.payments.length,0);assert.equal(state.periods.length,0);assert.equal(state.paymentInbox[0].state,'pending');}
  else{assert.equal(r.ok,true);assert.equal(state.payments.length,1);assert.equal(state.periods.length,1);assert.equal(state.outbox.length,1);assert.equal(state.paymentInbox[0].state,'processed');assert.equal((await svc.reconcile(o.attemptId)).ok,true);assert.equal((await f.store.read()).state.payments.length,1);}
 }
 const f=accountFixture({status:'reserved',claimId:'claim'});
 assert.throws(()=>createAccountService({...f.opts,requireVerifiedPaymentEvent:false}),/VERIFIED_SETTLEMENT_CLAIM_REQUIRED/);
 assert.throws(()=>createAccountService({...f.opts,reserveSettlement:undefined}),/VERIFIED_SETTLEMENT_CLAIM_REQUIRED/);
});
