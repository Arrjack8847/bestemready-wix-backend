import test from 'node:test';
import assert from 'node:assert/strict';
import {createPagedQaTransport} from '../src/backend/v2/wix-paged-qa-transport.js';
import {createSharedQaRequestStore} from '../src/backend/v2/wix-shared-qa-store.js';
import {openWixQaRuntime} from '../src/backend/v2/wix-qa-runtime.js';
import {proof} from './v2-wix-qa-fixture.mjs';
const collection='V2ProviderAcceptance',recordId='qa-v2-phase2-authority-20261203-001',now=1796280000000;
const empty=()=>Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants'.split(' ').map(k=>[k,[]]));
const make=(s,v)=>({schemaVersion:1,stateVersion:v,stateJson:JSON.stringify(s)});
async function setup(){
 const rows=new Map();let stamp=now,omit=false,puts=0;
 const request=async(url,init)=>{
  const id=decodeURIComponent(new URL(url).pathname.split('/').pop()),reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  const b=JSON.parse(init.body),item={...b.dataItem,dataCollectionId:b.dataCollectionId};
  if(init.method==='POST'&&rows.has(item.id))return reply({},409);
  if(init.method==='PUT'){
   if(rows.get(id)?.data.stateVersion!==b.condition.filter.stateVersion.$eq)return reply({details:{applicationError:{code:'WDE0193'}}},428);
   puts++;
  }
  if(!omit)item.data._updatedDate={$date:new Date(stamp).toISOString()};
  rows.set(item.id,item);return reply({dataItem:item});
 };
 const runtime=await openWixQaRuntime({attestRuntime:async()=>proof,getSecretValue:async name=>({value:name==='WIX_DEV_DATA_API_KEY'?'fixture-key':'a'.repeat(64)}),request,clock:()=>now});
 const strict=createPagedQaTransport({runtime,providerTimeFence:true});
 await strict.initializeReviewedSnapshot({initial:make(empty(),'v0'),deadline:now+5000});
 const context={identity:'a',operation:'booking-create',requestId:'r1',expiresAt:now+2000};
 const store=createSharedQaRequestStore({runtime,context,storageMode:'time-fenced-qa',resolveAdmission:({context})=>({...context,allowed:true}),resolveAuthorizationWindow:()=>({notBefore:now-1000,notAfter:now+1000})});
 return {strict,runtime,store,setStamp:v=>{stamp=v},omit:()=>{omit=true},puts:()=>puts};
}
test('exact provider timestamp within the earlier policy window permits QA publication',async()=>{
 const f=await setup(),s=await f.store.read();s.state.bookings.push({id:'a'});
 f.setStamp(now+500);assert.equal((await f.store.compareAndSet(s.version,s.state,'v1',()=>true)).status,'committed');
 assert.equal((await f.store.read()).state.bookings[0].id,'a');assert.equal(f.puts(),1);
});
test('late provider write cannot become business-visible or reconcile as committed',async()=>{
 const f=await setup(),s=await f.store.read();s.state.bookings.push({id:'a'});
 f.setStamp(now+1000);assert.equal((await f.store.compareAndSet(s.version,s.state,'v1',()=>true)).status,'unconfirmed');
 await assert.rejects(f.store.read(),/PROVIDER_COMMIT_TIME_UNACCEPTED/);
 await assert.rejects(f.store.reconcile('v1'),/PROVIDER_COMMIT_TIME_UNACCEPTED/);assert.equal(f.puts(),1);
});
test('missing provider timestamp quarantines strict head; legacy mode cannot read it',async()=>{
 const f=await setup(),s=await f.store.read();s.state.bookings.push({id:'a'});f.omit();
 assert.equal((await f.store.compareAndSet(s.version,s.state,'v1',()=>true)).status,'unconfirmed');
 await assert.rejects(f.store.read(),/PROVIDER_COMMIT_TIME_UNACCEPTED/);
 const legacy=createPagedQaTransport({runtime:f.runtime});await assert.rejects(legacy.readStrong({collection,recordId,deadline:now+5000}),/WIX_NOT_FOUND/);
});
test('strict mode requires explicit policy cutoff and never writes without it',async()=>{
 const f=await setup();assert.throws(()=>createSharedQaRequestStore({runtime:f.runtime,context:{identity:'a',operation:'booking-create',requestId:'r1',expiresAt:now+2000},storageMode:'time-fenced-qa',resolveAdmission:()=>true}),/COMMIT_TIME_POLICY_REQUIRED/);
 const s=await f.strict.readStrong({collection,recordId,deadline:now+5000});assert.equal((await f.strict.conditionalReplace({collection,recordId,expected:s.stateVersion,next:make(empty(),'v2'),deadline:now+5000,beforePublish:()=>true})).status,'denied');assert.equal(f.puts(),0);
});

test('proven late head can be recovered without restoring stale version or acknowledging rejected receipt',async()=>{
 const f=await setup(),s=await f.store.read();s.state.bookings.push({id:'rejected'});
 f.setStamp(now+1000);assert.equal((await f.store.compareAndSet(s.version,s.state,'v1',()=>true)).status,'unconfirmed');
 assert.equal((await f.strict.recoverLateHead({expectedRejectedVersion:'wrong',deadline:now+5000})).status,'conflict');
 const recovery=await f.strict.recoverLateHead({expectedRejectedVersion:'v1',deadline:now+5000});assert.equal(recovery.status,'recovered');
 const live=await f.store.read();assert.equal(live.state.bookings.length,0);assert.notEqual(live.version,'v0');assert.notEqual(live.version,'v1');assert.equal((await f.store.reconcile('v1')).status,'unconfirmed');
 assert.equal((await f.strict.recoverLateHead({expectedRejectedVersion:'v1',deadline:now+5000})).status,'conflict');
 assert.equal((await f.strict.conditionalReplace({collection,recordId,expected:'v0',next:make(empty(),'v3'),deadline:now+5000,beforePublish:()=>true})).status,'conflict');
 f.setStamp(now+500);live.state.bookings.push({id:'accepted'});assert.equal((await f.store.compareAndSet(live.version,live.state,'v4',()=>true)).status,'committed');assert.equal((await f.store.read()).state.bookings[0].id,'accepted');
});
test('missing provider timestamp is not proof of a late commit and cannot trigger rollback',async()=>{
 const f=await setup(),s=await f.store.read();s.state.bookings.push({id:'a'});f.omit();
 assert.equal((await f.store.compareAndSet(s.version,s.state,'v1',()=>true)).status,'unconfirmed');
 assert.equal((await f.strict.recoverLateHead({expectedRejectedVersion:'v1',deadline:now+5000})).status,'denied');assert.equal(f.puts(),1);
});
