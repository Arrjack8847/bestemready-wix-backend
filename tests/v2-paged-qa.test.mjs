import test from 'node:test';
import assert from 'node:assert/strict';
import {createPagedQaTransport} from '../src/backend/v2/wix-paged-qa-transport.js';
import {createSharedQaRequestStore} from '../src/backend/v2/wix-shared-qa-store.js';
import {runtimeFor} from './v2-wix-qa-fixture.mjs';
const collection='V2ProviderAcceptance',recordId='qa-v2-phase2-authority-20261203-001';
const empty=()=>Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants'.split(' ').map(k=>[k,[]]));
function api(){
 const rows=new Map();let lost=false,puts=0;
 const request=async(url,init)=>{
  assert.equal(new URL(url).origin,'https://www.wixapis.com');
  const id=decodeURIComponent(new URL(url).pathname.split('/').pop());
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  const body=JSON.parse(init.body);assert.equal(body.dataCollectionId,'V2Phase2AuthorityShards');
  const item={...body.dataItem,dataCollectionId:body.dataCollectionId};assert.ok(Buffer.byteLength(item.data.stateJson)<100000);
  if(init.method==='POST'){if(rows.has(item.id))return reply({},409);rows.set(item.id,item);return reply({dataItem:item})}
  assert.equal(init.method,'PUT');if(rows.get(id)?.data.stateVersion!==body.condition.filter.stateVersion.$eq)return reply({details:{applicationError:{code:'WDE0193'}}},428);
  rows.set(id,item);puts++;if(lost)throw Error('LOST_ACK');return reply({dataItem:item});
 };
 return {rows,request,loseAck:()=>{lost=true},puts:()=>puts};
}
const deadline=()=>Date.now()+30000;
const ctx=id=>({identity:id,operation:'booking-create',requestId:'r1',expiresAt:deadline()});
const allow=({context})=>({...context,allowed:true});
const make=(state,v)=>({schemaVersion:1,stateVersion:v,stateJson:JSON.stringify(state)});
test('paged QA publishes a snapshot exceeding 100KB and serializes competing cross-domain writes',async()=>{
 const f=api(),runtime=await runtimeFor(f.request),t=createPagedQaTransport({runtime});
 const state=empty();state.audit.push({memo:'😀'.repeat(40000)});assert.ok(Buffer.byteLength(JSON.stringify(state))>100000);
 assert.equal((await t.initializeReviewedSnapshot({initial:make(state,'v0'),deadline:deadline()})).status,'created');
 const a=createSharedQaRequestStore({runtime,context:ctx('a'),resolveAdmission:allow,storageMode:'paged-qa'}),b=createSharedQaRequestStore({runtime,context:ctx('b'),resolveAdmission:allow,storageMode:'paged-qa'});
 const x=await a.read(),y=await b.read();assert.deepEqual(x.state,state);x.state.bookings.push({id:'booking-a'});x.state.periods.push({id:'period-a'});y.state.bookings.push({id:'booking-b'});
 const result=await Promise.all([a.compareAndSet(x.version,x.state,'va',()=>true),b.compareAndSet(y.version,y.state,'vb',()=>true)]);
 assert.deepEqual(result.map(v=>v.status).sort(),['committed','conflict']);assert.equal(f.puts(),1);
 const final=await a.read();assert.equal(final.state.bookings.length,1);assert.equal(final.state.periods.length,Number(final.version==='va'));assert.equal(final.state.audit[0].memo,state.audit[0].memo);
});
test('ambiguous publication reconciles from committed snapshot and never blindly retries',async()=>{
 const f=api(),runtime=await runtimeFor(f.request),t=createPagedQaTransport({runtime});await t.initializeReviewedSnapshot({initial:make(empty(),'v0'),deadline:deadline()});
 const a=createSharedQaRequestStore({runtime,context:ctx('a'),resolveAdmission:allow,storageMode:'paged-qa'}),s=await a.read();s.state.bookings.push({id:'a'});f.loseAck();
 assert.equal((await a.compareAndSet(s.version,s.state,'va',()=>true)).status,'unconfirmed');assert.equal((await a.reconcile('va')).status,'committed');assert.equal(f.puts(),1);
});
test('missing or corrupt immutable pages fail closed; no fallback to legacy aggregate',async()=>{
 const f=api(),runtime=await runtimeFor(f.request),t=createPagedQaTransport({runtime});
 await assert.rejects(t.readStrong({collection,recordId,deadline:deadline()}),/WIX_NOT_FOUND/);
 await t.initializeReviewedSnapshot({initial:make(empty(),'v0'),deadline:deadline()});
 const p=[...f.rows.values()].find(r=>JSON.parse(r.data.stateJson).kind==='v2-paged-page-v1');p.data.stateJson=JSON.stringify({kind:'v2-paged-page-v1',data:'YQ=='});
 await assert.rejects(t.readStrong({collection,recordId,deadline:deadline()}),/CORRUPT_PAGED_PAGE/);
 assert.equal(f.puts(),0);
});

test('revocation during staging denies head publication and leaves original snapshot visible',async()=>{
 const f=api(),runtime=await runtimeFor(f.request),t=createPagedQaTransport({runtime});
 await t.initializeReviewedSnapshot({initial:make(empty(),'v0'),deadline:deadline()});
 let checks=0;const a=createSharedQaRequestStore({runtime,context:ctx('a'),resolveAdmission:({context})=>({...context,allowed:++checks<4}),storageMode:'paged-qa'});
 const s=await a.read();s.state.bookings.push({id:'a'});
 assert.equal((await a.compareAndSet(s.version,s.state,'va',()=>true)).status,'denied');assert.equal(f.puts(),0);
 assert.equal((await t.readStrong({collection,recordId,deadline:deadline()})).stateVersion,'v0');
});

test('immutable page IO runs concurrently but stays bounded and reconstructs exact ordered bytes',async()=>{
 const f=api();let active=0,peak=0;
 const runtime=await runtimeFor(async(url,init)=>{
  active++;peak=Math.max(peak,active);
  try{await new Promise(resolve=>setTimeout(resolve,1));return await f.request(url,init);}
  finally{active--;}
 });
 const t=createPagedQaTransport({runtime}),state=empty();
 for(let i=0;i<10;i++)state.audit.push({memo:String(i).repeat(45000)});
 const initial=make(state,'v0');
 assert.equal((await t.initializeReviewedSnapshot({initial,deadline:deadline()})).status,'created');
 assert.ok(peak>1&&peak<=4);peak=0;
 const result=await t.readStrong({collection,recordId,deadline:deadline()});
 assert.equal(result.stateJson,initial.stateJson);assert.ok(peak>1&&peak<=4);assert.equal(active,0);
});
test('failed page batch drains outstanding reads and prevents publication',async()=>{
 const f=api();let fail=false,active=0;
 const runtime=await runtimeFor(async(url,init)=>{
  active++;try{
   await new Promise(resolve=>setTimeout(resolve,1));
   if(fail&&init.method==='POST')throw Error('PAGE_STAGE_FAILED');
   return await f.request(url,init);
  }finally{active--;}
 });
 const t=createPagedQaTransport({runtime});await t.initializeReviewedSnapshot({initial:make(empty(),'v0'),deadline:deadline()});
 const s=empty();for(let i=0;i<8;i++)s.audit.push({memo:String(i).repeat(45000)});
 fail=true;const result=await t.conditionalReplace({collection,recordId,expected:'v0',next:make(s,'v1'),deadline:deadline(),beforePublish:async()=>true});
 assert.equal(result.status,'unconfirmed');assert.equal(active,0);assert.equal(f.puts(),0);
 assert.equal((await t.readStrong({collection,recordId,deadline:deadline()})).stateVersion,'v0');
});
