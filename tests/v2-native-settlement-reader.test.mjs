import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountService} from '../src/backend/v2/account-service.js';
import {createPhase2SettlementClaims} from '../src/backend/v2/wix-settlement-claims.js';
import {createHash} from 'node:crypto';
import {createNativeSettlementReader} from '../src/backend/v2/native-settlement-reader.js';
import {nativeCheckoutReference} from '../src/backend/v2/native-settlement-isolation.js';
import {nativeQaProfile as p,namespaceAnchorId} from '../src/backend/v2/wix-qa-namespace.js';
import {openWixQaRuntime,namespaceBinding} from '../src/backend/v2/wix-qa-runtime.js';
import {proof} from './v2-wix-qa-fixture.mjs';
const k=n=>Array.from({length:32},(_,i)=>(i+n).toString(16).padStart(2,'0')).join('');
const now=1796280000000,at=now-20000,paidAt=now-10000,merchant='merchant',id='11111111-1111-4111-8111-111111111111',operationId='22222222-2222-4222-8222-222222222222',paymentId='33333333-3333-4333-8333-333333333333',eventKey='a'.repeat(64);
const secrets={DEV_DATA_API_KEY:'fixture',V2_NATIVE_QA_SHARD_KEY:k(32),V2_NATIVE_QA_PARENT_AUTH_SECRET:k(64),V2_NATIVE_QA_STUDENT_AUTH_SECRET:k(96),V2_REVIEW_BRIDGE_KEY:k(0),HITPAY_BUSINESS_ID:merchant,HITPAY_SANDBOX_API_KEY:'sandbox-fixture'};
const getSecretValue=async n=>({value:secrets[n]});
async function fixture(){
 const a={id:'a1',parentId:'p1',studentId:'s1',consentVersion:'c1'},binding=createHash('sha256').update(JSON.stringify([a.id,a.parentId,a.studentId,a.consentVersion,36000,'MYR'])).digest('hex');
 const state={attempts:[{...a,status:'awaiting-payment',amountMinor:36000,currency:'MYR'}],students:[],periods:[],payments:[],outbox:[],rates:[],sessions:[],refunds:[],audit:[],providerEffects:[{key:'checkout:a1',kind:'checkout',state:'accepted',operationId,at,binding,receipt:{providerRef:id}}]};
 const row={id:eventKey,dataCollectionId:'PaymentWebhookEvents',data:{providerEventKey:eventKey,payloadDigest:eventKey,environment:'sandbox',providerObjectId:id,eventType:'payment_request.completed',signatureVerifiedAt:{$date:new Date(now-5000).toISOString()}}};
 const checkout={id,reference_number:nativeCheckoutReference(operationId),status:'completed',business_id:merchant,amount:'360.00',currency:'myr',allow_repeated_payments:false,payments:[{id:paymentId,status:'succeeded',amount:'360.00',currency:'MYR',refunded_amount:'0.00'}]};
 const charge={id:paymentId,business_id:merchant,status:'succeeded',amount:360,currency:'MYR',refunded_amount:0,closed_at:new Date(paidAt).toISOString()};
 const calls=[];let reads=0,stale=false;
 const request=async(url,init)=>{calls.push({url,method:init.method});const reply=x=>new Response(JSON.stringify(x));if(url.includes(namespaceAnchorId))return reply({dataItem:{id:namespaceAnchorId,dataCollectionId:p.collection,data:{schemaVersion:1,namespace:p.id,keyBinding:namespaceBinding({shardKey:k(32),parent:k(64),student:k(96)})}}});if(url.endsWith('/items/query')){const body=JSON.parse(init.body);assert.equal(body.dataCollectionId,'PaymentWebhookEvents');assert.equal(body.query.filter.providerObjectId,id);return reply({dataItems:[row],pagingMetadata:{total:1}})}assert.equal(init.method,'GET');if(url==='https://api.sandbox.hit-pay.com/v1/payment-requests/'+id)return reply(checkout);if(url==='https://api.sandbox.hit-pay.com/v1/charges/'+paymentId)return reply(charge);throw Error('unexpected URL')};
 const runtime=await openWixQaRuntime({attestRuntime:async()=>proof,getSecretValue,request,clock:()=>now,profile:p});
 let version='v1';const store={read:async()=>({state:structuredClone(state),version:stale?String(++reads):version}),async compareAndSet(expected,next){if(expected!==version)return {status:'conflict'};Object.assign(state,structuredClone(next));version='v'+(++reads+1);return {status:'committed',version}}};
 return {runtime,store,reader:createNativeSettlementReader({runtime,store,getSecretValue}),row,checkout,charge,state,calls,stale:()=>{stale=true}};
}
test('exact signed-journal receipt plus authenticated checkout and charge yield isolated observation without writes',async()=>{
 const f=await fixture(),r=await f.reader.observe('a1');assert.equal(r.observation.providerRef,paymentId);assert.equal(r.observation.paidAt,paidAt);assert.equal(r.evidence.eventKey,eventKey);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);assert.ok(f.calls.every(c=>c.method==='GET'||c.url.endsWith('/items/query')));
});
test('old reference, unknown merchant, refunded payment, ambiguous time or stale shared state deny settlement',async()=>{
 for(const mutate of [f=>{f.checkout.reference_number='bes-v2-'+operationId},f=>{delete f.checkout.business_id},f=>{f.charge.refunded_amount=1},f=>{delete f.charge.refunded_amount},f=>{f.charge.closed_at='2026-12-03T12:00:00'},f=>{f.row.data.signatureVerifiedAt=null},f=>{f.stale()}]){
  const f=await fixture();mutate(f);assert.equal(await f.reader.observe('a1'),null);
 }
});

test('membership transaction imports candidate evidence only together with verified credit, and denial leaves no inbox or membership',async()=>{
 for(const status of ['denied','reserved']){
  const f=await fixture();let idCounter=0;
  const svc=createAccountService({store:f.store,crypto:{},clock:()=>now,newId:()=>String(++idCounter),limits:{global:20,nickname:3,windowMs:60000,sessionMs:3600000},dummyCredential:'fixture',observePaymentEvidence:f.reader.observe,resolvePeriod:async()=>({startAt:now,endAtExclusive:now+1000}),requireCheckoutReceipt:true,requireVerifiedPaymentEvent:true,requireSettlementClaim:true,reserveSettlement:async()=>({status,claimId:'fixture-claim'})});
  const result=await svc.reconcile('a1');const {state}=await f.store.read();
  assert.equal(result.ok,status==='reserved');assert.equal(state.payments.length,status==='reserved'?1:0);assert.equal(state.periods.length,state.payments.length);assert.equal(state.paymentInbox?.length??0,state.payments.length);
  if(result.ok){assert.equal(state.paymentInbox[0].state,'processed');assert.equal((await svc.reconcile('a1')).ok,true);assert.equal((await f.store.read()).state.payments.length,1);}
 }
});
test('native claim factory rejects a fabricated reader',async()=>{const f=await fixture();assert.throws(()=>createPhase2SettlementClaims({runtime:f.runtime,nativeReader:{observe:async()=>null}}),/NATIVE_SETTLEMENT_READER_REQUIRED/)});
