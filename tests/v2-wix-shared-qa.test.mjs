import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSharedQaRequestStore} from '../src/backend/v2/wix-shared-qa-store.js';
import {prepareQaApiRouter,dispatchNativeBusinessApi} from '../src/backend/v2/wix-qa-api-router.js';
import {runtimeFor} from './v2-wix-qa-fixture.mjs';
const recordId='qa-v2-phase2-authority-20261203-001',collection='V2ProviderAcceptance';
const empty=()=>Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants'.split(' ').map(k=>[k,[]]));
function api(){
 let row={schemaVersion:1,stateVersion:'initial',stateJson:JSON.stringify(empty())},writes=0,uncertain=false;
 const request=async(url,init)=>{
  assert.equal(new URL(url).origin,'https://www.wixapis.com');
  assert.equal(decodeURIComponent(new URL(url).pathname.split('/').pop()),recordId);
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  const wrap=()=>({dataItem:{id:recordId,dataCollectionId:collection,data:row}});
  if(init.method==='GET')return reply(wrap());
  assert.equal(init.method,'PUT');
  const b=JSON.parse(init.body);assert.equal(b.dataCollectionId,collection);
  if(b.condition.filter.stateVersion.$eq!==row.stateVersion)return reply({details:{applicationError:{code:'WDE0193'}}},428);
  row=b.dataItem.data;writes++;
  if(uncertain)throw Error('LOST_ACK');
  return reply(wrap());
 };
 return {request,writes:()=>writes,loseAck:()=>{uncertain=true}};
}
const ctx=(id,requestId='r1')=>({identity:id,operation:'booking-create',requestId,expiresAt:Date.now()+30000});
const allow=({context})=>({...context,allowed:true});
test('shared record serializes competing global capacity mutations; no stale write',async()=>{
 const f=api(),runtime=await runtimeFor(f.request);
 const a=createSharedQaRequestStore({runtime,context:ctx('student-a'),resolveAdmission:allow}),b=createSharedQaRequestStore({runtime,context:ctx('student-b'),resolveAdmission:allow});
 const one=await a.read(),two=await b.read();
 one.state.bookings.push({id:'a',studentId:'student-a'});two.state.bookings.push({id:'b',studentId:'student-b'});
 const r=await Promise.all([a.compareAndSet(one.version,one.state,'v-a',()=>true),b.compareAndSet(two.version,two.state,'v-b',()=>true)]);
 assert.deepEqual(r.map(x=>x.status).sort(),['committed','conflict']);assert.equal(f.writes(),1);
 assert.equal((await a.read()).state.bookings.length,1);
});
test('revocation, expired or mismatched request blocks shared read and write',async()=>{
 const f=api(),runtime=await runtimeFor(f.request);let active=true;
 const a=createSharedQaRequestStore({runtime,context:ctx('student-a'),resolveAdmission:({context})=>({...context,allowed:active})});
 const snap=await a.read();active=false;
 assert.equal((await a.compareAndSet(snap.version,snap.state,'v-a',()=>true)).status,'denied');await assert.rejects(a.read(),/ADMISSION_DENIED/);assert.equal(f.writes(),0);
 assert.throws(()=>createSharedQaRequestStore({runtime,context:{...ctx('student-a'),expiresAt:1},resolveAdmission:allow}),/SHARED_QA_REQUEST_REQUIRED/);
 const foreign=createSharedQaRequestStore({runtime,context:ctx('student-a'),resolveAdmission:({context})=>({...context,identity:'student-b',allowed:true})});await assert.rejects(foreign.read(),/ADMISSION_DENIED/);
});
test('ambiguous write is not blindly repeated; reconciliation checks durable receipt',async()=>{
 const f=api(),runtime=await runtimeFor(f.request),a=createSharedQaRequestStore({runtime,context:ctx('student-a'),resolveAdmission:allow});
 const s=await a.read();s.state.bookings.push({id:'a'});f.loseAck();
 assert.equal((await a.compareAndSet(s.version,s.state,'v-a',()=>true)).status,'unconfirmed');assert.equal(f.writes(),1);
 assert.equal((await a.reconcile('v-a')).status,'committed');
 assert.equal((await a.compareAndSet(s.version,s.state,'v-a',()=>true)).status,'unconfirmed');assert.equal(f.writes(),1);
});
test('QA HTTP routing requires server-owned protection, origin and admission; live route stays on hold',async()=>{
 const origin='https://protected.example.invalid',runtime=await runtimeFor(async()=>{throw Error('NO_NETWORK')});let protectedReview=false,calls=0;
 const services={auth:{handle:async()=>new Response('{}')},centre:{command:async()=>({}),commandStatus:async()=>({})},learning:{command:async()=>({})},handleParent:async()=>{calls++;return new Response('{}')}};
 const route=prepareQaApiRouter({runtime,origin,services,resolveProtectedReview:async()=>protectedReview,approveRequest:async()=>true});
 const req=(o=origin)=>new Request(origin+'/api/v2/parent/status',{method:'POST',headers:{origin:o,'sec-fetch-site':'same-origin'}});
 assert.equal((await route(req())).status,403);protectedReview=true;
 assert.equal((await route(req('https://foreign.invalid'))).status,403);assert.equal(calls,0);
 assert.equal((await route(req())).status,200);assert.equal(calls,1);
 const hold=dispatchNativeBusinessApi();assert.equal(hold.status,503);assert.equal((await hold.json()).code,'LIVE_AUTHORITY_NOT_ACCEPTED');
});
