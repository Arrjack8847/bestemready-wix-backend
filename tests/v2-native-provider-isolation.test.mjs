import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createNativeQuotaConsumer} from '../src/backend/v2/native-quota-consumer.js';
import {nativeCheckoutReference,verifyNativeSettlementIsolation} from '../src/backend/v2/native-settlement-isolation.js';
import {nativeQaProfile as p,namespaceAnchorId} from '../src/backend/v2/wix-qa-namespace.js';
import {openWixQaRuntime,namespaceBinding,requireLiveAuthority} from '../src/backend/v2/wix-qa-runtime.js';
import {createNativeOneOffSandboxTransport} from '../src/backend/v2/hitpay-one-off.js';
import {proof} from './v2-wix-qa-fixture.mjs';
const k=n=>Array.from({length:32},(_,i)=>(i+n).toString(16).padStart(2,'0')).join('');
const key=k(0),now=1796280000000,revision='a'.repeat(40),origin='https://review.example.vercel.app',email='qa@example.invalid',challengeId='b'.repeat(32);
const secrets={DEV_DATA_API_KEY:'fixture',V2_NATIVE_QA_SHARD_KEY:k(32),V2_NATIVE_QA_PARENT_AUTH_SECRET:k(64),V2_NATIVE_QA_STUDENT_AUTH_SECRET:k(96),V2_REVIEW_BRIDGE_KEY:key};
const getSecretValue=async n=>({value:secrets[n]});
const permit={revision,origin,challengeId,recipient:email,expiresAt:now+10000};
permit.signature=createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(['v2-shared-email-quota-v1','09d613aa-3a95-42ff-9ee3-2aa0c706c447',revision,origin,challengeId,email,permit.expiresAt])).digest('hex');
async function fixture(){
 const rows=new Map([[namespaceAnchorId,{id:namespaceAnchorId,dataCollectionId:p.collection,data:{schemaVersion:1,namespace:p.id,keyBinding:namespaceBinding({shardKey:k(32),parent:k(64),student:k(96)})}}]]);let lost=false,providerCalls=0;
 const request=async(url,init)=>{
  const u=new URL(url),reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  if(u.origin==='https://api.sandbox.hit-pay.com'){providerCalls++;const ref=init.body.get('reference_number');return reply({id:'11111111-1111-4111-8111-111111111111',reference_number:ref,amount:'360.00',currency:'MYR',allow_repeated_payments:false,status:'pending',url:'https://securecheckout.sandbox.hit-pay.com/payment-request/@fixture/11111111-1111-4111-8111-111111111111/checkout'});}
  assert.equal(u.origin,'https://www.wixapis.com');const id=u.pathname.split('/').at(-1);
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  assert.equal(init.method,'POST');const b=JSON.parse(init.body);assert.equal(b.dataCollectionId,p.collection);if(rows.has(b.dataItem.id))return reply({},409);
  const item={...b.dataItem,dataCollectionId:p.collection};rows.set(item.id,item);if(lost)throw Error('LOST_ACK');return reply({dataItem:item});
 };
 const runtime=await openWixQaRuntime({attestRuntime:async()=>proof,getSecretValue,request,clock:()=>now,profile:p});
 const make=(overrides={})=>createNativeQuotaConsumer({runtime,revision,origin,getSecretValue,resolvePersistedChallenge:async()=>({verified:true,email,challengeId,expiresAt:now+300000}),...overrides});
 return {rows,runtime,make,lose:()=>{lost=true},providerCalls:()=>providerCalls};
}
test('shared signed quota permits are consumed once across runtime consumers without storing email',async()=>{
 const f=await fixture();const result=await Promise.all([f.make().consume(permit),f.make().consume(permit)]);assert.equal(result.filter(Boolean).length,1);assert.equal(await f.make().consume(permit),false);assert.equal(f.rows.size,2);assert.ok(!JSON.stringify([...f.rows]).includes(email));assert.equal(f.providerCalls(),0);
});
test('invalid signature, challenge or ambiguous reservation never permits delivery',async()=>{
 const f=await fixture();assert.equal(await f.make().consume({...permit,recipient:'other@example.invalid'}),false);assert.equal(await f.make({resolvePersistedChallenge:async()=>null}).consume(permit),false);assert.equal(f.rows.size,1);f.lose();assert.equal(await f.make().consume(permit),false);assert.equal(await f.make().consume(permit),false);assert.equal(f.providerCalls(),0);
});
test('native checkout references are disjoint from legacy checkout and settlement proof is exact',async()=>{
 const operationId='22222222-2222-4222-8222-222222222222',providerRef='11111111-1111-4111-8111-111111111111',f=await fixture();
 const transport=createNativeOneOffSandboxTransport({runtime:f.runtime,apiKey:'fixture',returnUrl:origin+'/parent/payment-return',approvedOrigin:origin});
 const input={operationId,attemptId:'a1',amountMinor:36000,currency:'MYR',environment:'sandbox',kind:'manual-membership'};
 assert.equal((await transport.create(input)).providerRef,providerRef);assert.equal(f.providerCalls(),1);
 const attempt={id:'a1',parentId:'p1',studentId:'s1'},checkout={key:'checkout:a1',kind:'checkout',state:'accepted',operationId,receipt:{providerRef}};
 const evidence={environment:'sandbox',businessId:'merchant',operationId,checkoutProviderRef:providerRef,eventKey:'c'.repeat(64),state:'pending'};
 const observation={...input,authenticated:true,state:'succeeded',businessId:'merchant',referenceNumber:nativeCheckoutReference(operationId),checkoutOperationId:operationId,checkoutProviderRef:providerRef,providerRef:'payment-1',parentId:'p1',studentId:'s1',refundedMinor:0,evidenceRef:evidence.eventKey};
 const args={namespace:p.id,merchantId:'merchant',attempt,checkout,evidence,observation};assert.equal(verifyNativeSettlementIsolation(args),true);
 for(const patch of [{referenceNumber:'bes-v2-'+operationId},{businessId:'foreign'},{checkoutProviderRef:'other'},{environment:'live'},{refundedMinor:1},{amountMinor:1}])assert.equal(verifyNativeSettlementIsolation({...args,observation:{...observation,...patch}}),false);
 assert.throws(()=>requireLiveAuthority(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
});
