import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openWixQaRuntime,requireQaRuntime,requireLiveAuthority} from '../src/backend/v2/wix-qa-runtime.js';
import {createWixRestTransport} from '../src/backend/v2/wix-rest-transport.js';
import {createPhase2NicknameClaims} from '../src/backend/v2/wix-nickname-claims.js';
import {preparePhase2WixShardAuthority} from '../src/backend/v2/wix-shard-authority.js';
import {runtimeFor,proof} from './v2-wix-qa-fixture.mjs';
const collection='V2Phase2AuthorityShards';
const context={operation:'complete-registration',parentId:'parent-A',studentId:'student-A',attemptId:'attempt-A',nickname:' Alice '};
function api(){
 const rows=new Map();
 let calls=0;
 const request=async(url,init)=>{
  calls++;
  assert.equal(new URL(url).origin,'https://www.wixapis.com');
  assert.equal(init.headers['wix-site-id'],proof.siteId);
  assert.equal(init.headers.Authorization,'fixture-key');
  assert.equal(init.redirect,'error');
  const id=decodeURIComponent(new URL(url).pathname.split('/').pop());
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  const body=JSON.parse(init.body),item={...body.dataItem,dataCollectionId:body.dataCollectionId};
  if(init.method==='POST'){
   if(rows.has(item.id))return reply({},409);
   rows.set(item.id,item);return reply({dataItem:item});
  }
  if(init.method==='PUT'){
   if(rows.get(id)?.data.stateVersion!==body.condition.filter.stateVersion.$eq)return reply({details:{applicationError:{code:'WDE0193'}}},428);
   rows.set(id,item);return reply({dataItem:item});
  }
  throw Error('UNEXPECTED');
 };
 return {rows,request,calls:()=>calls};
}
test('native QA capability fails closed for wrong site, branch, production and fabricated object',async()=>{
 const request=async()=>{throw Error('NO_NETWORK')};
 for(const override of [{production:true},{siteId:'public'},{branch:'main'},{scope:'other'}])await assert.rejects(runtimeFor(request,override),/WIX_RUNTIME_NOT_ACCEPTED/);
 assert.throws(()=>requireQaRuntime({}),/WIX_RUNTIME_NOT_ACCEPTED/);
 assert.throws(()=>requireLiveAuthority(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 await assert.rejects(openWixQaRuntime({attestRuntime:()=>proof,getSecretValue:()=>({value:'bad key'}),request}),/WIX_QA_SECRETS_REQUIRED/);
});
test('nickname claims share one deterministic reservation; different family conflicts; no raw PII',async()=>{
 const {request,rows}=api();
 const a=createPhase2NicknameClaims({runtime:await runtimeFor(request),resolveRegistration:r=>r});
 const b=createPhase2NicknameClaims({runtime:await runtimeFor(request),resolveRegistration:r=>r});
 const other={...context,parentId:'parent-B',studentId:'student-B',attemptId:'attempt-B',nickname:'ＡＬＩＣＥ'};
 const result=await Promise.all([a.reserve(context),b.reserve(other)]);
 assert.deepEqual(result.map(x=>x.status).sort(),['conflict','reserved']);
 assert.equal(rows.size,1);
 const winner=result[0].status==='reserved'?context:other;
 assert.equal((await a.reserve(winner)).status,'reserved');
 assert.equal((await a.reserve({...winner,attemptId:'other'})).status,'conflict');
 assert.equal((await a.reserve({...winner,operation:'sign-in'})).status,'denied');
 assert.ok(!JSON.stringify([...rows]).includes('parent-A'));
});
test('uncertain nickname storage never confirms or activates account',async()=>{
 const runtime=await runtimeFor(async()=>new Response('{}',{status:503}));
 const claims=createPhase2NicknameClaims({runtime,resolveRegistration:r=>r});
 assert.equal((await claims.reserve(context)).status,'unconfirmed');
});
test('tenant-local CAS and request receipts do not admit other tenants or shared operations',async()=>{
 const {request,rows}=api();
 const runtime=await runtimeFor(request);
 const options={runtime,allowedOperations:['academic-progress'],authorize:()=>true,resolveTrustedRequest:r=>r.context};
 const a=await preparePhase2WixShardAuthority({...options,tenantId:'family-A'});
 const b=await preparePhase2WixShardAuthority({...options,tenantId:'family-B'});
 const before=await a.read(),state=structuredClone(before.state);
 state.students.push({id:'student-A',normalizedNickname:'student-a'});
 const ctx={tenantId:'family-A',identity:'parent-A',operation:'academic-progress',requestId:'r1',payload:{studentId:'student-A'}};
 const result=await a.commit({context:ctx},{expectedVersion:before.version,state});
 assert.equal(result.status,'committed');
 assert.equal((await b.read()).state.students.length,0);
 assert.equal((await b.commit({context:ctx},{expectedVersion:(await b.read()).version,state})).status,'denied');
 assert.equal((await a.commit({context:ctx},{expectedVersion:before.version,state})).status,'already-committed');
 assert.equal(rows.size,2);
 for(const operation of ['booking-create','payment-reconcile','complete-registration','membership-renewal','nickname-claim','unknown'])await assert.rejects(preparePhase2WixShardAuthority({...options,tenantId:'family-A',allowedOperations:[operation]}),/CROSS_SHARD_OPERATION_DENIED/);
});
test('transport rejects foreign collection and ambiguous conditional errors',async()=>{
 const id='qa-v2-test',collectionName='V2ProviderAcceptance';
 let count=0;
 const runtime=await runtimeFor(async()=>{count++;return new Response('{}',{status:409})});
 const t=createWixRestTransport({runtime,recordId:id,collectionName});
 await assert.rejects(t.readStrong({collection:'Production',recordId:id,deadline:Date.now()+1000}),/WIX_SCOPE_DENIED/);
 assert.equal(count,0);
 const result=await t.conditionalReplace({collection:collectionName,recordId:id,expected:'v1',next:{schemaVersion:1,stateVersion:'v2',stateJson:'{}'},deadline:Date.now()+1000});
 assert.equal(result.status,'unconfirmed');
});
