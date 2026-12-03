import test from 'node:test';
import assert from 'node:assert/strict';
import {createBootstrapChallenge,verifyBootstrapReceipt} from '../src/backend/v2/cloud-bootstrap-wire.js';
import {bootstrapNativeAnchor} from '../src/backend/v2/cloud-bootstrap-core.js';
import {emptyNativeQaState,initializeEmptyNativeSnapshot} from '../src/backend/v2/wix-native-bootstrap-state.js';
import {nativeQaProfile as p,namespaceAnchorId as id} from '../src/backend/v2/wix-qa-namespace.js';
import {witnessId,witnessData} from '../src/backend/v2/wix-native-site-witness.js';
import {runtimeFor} from './v2-wix-qa-fixture.mjs';
const k=n=>Array.from({length:32},(_,i)=>(i+n).toString(16).padStart(2,'0')).join('');
const key=k(0),origin='https://review.example.vercel.app',revision='a'.repeat(40),now=1796280000000;
const envelope=createBootstrapChallenge({key,origin,revision,now,nonce:'b'.repeat(64)});
const secrets={V2_REVIEW_BRIDGE_KEY:key,V2_REVIEW_ORIGIN:origin,DEV_DATA_API_KEY:'fixture-key',V2_NATIVE_QA_SHARD_KEY:k(32),V2_NATIVE_QA_PARENT_AUTH_SECRET:k(64),V2_NATIVE_QA_STUDENT_AUTH_SECRET:k(96)};
function setup(){
 const rows=new Map([[witnessId,{id:witnessId,dataCollectionId:p.collection,data:witnessData}]]),calls=[],names=[];let created=0;
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
 const request=async(url,init)=>{
  calls.push({url,method:init.method});
  assert.equal(new URL(url).origin,'https://www.wixapis.com');
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  assert.equal(init.method,'POST');const b=JSON.parse(init.body);assert.equal(b.dataCollectionId,p.collection);
  if(url.endsWith('/query'))return reply({dataItems:[...rows.values()].slice(0,2),pagingMetadata:{total:rows.size}});
  assert.equal(b.dataItem.id,id);if(rows.has(id))return reply({},409);
  rows.set(id,{...b.dataItem,dataCollectionId:p.collection});created++;return reply({dataItem:rows.get(id)});
 };
 const run=(overrides={})=>bootstrapNativeAnchor({envelope,revision,clock:()=>now,request,getSecretValue:async name=>{names.push(name);return {value:secrets[name]}},...overrides});
 return {rows,calls,names,run,created:()=>created};
}
test('authenticated bootstrap creates exactly one fixed anchor and replay verifies rather than resets',async()=>{
 const f=setup(),r=await f.run();assert.equal(r.status,200);assert.equal(r.body.state,'created');assert.equal(verifyBootstrapReceipt({key,envelope,result:r.body}),true);
 assert.equal((await f.run()).body.state,'existing');assert.equal(f.created(),1);
 assert.equal(f.rows.size,2);assert.ok(!JSON.stringify([...f.rows]).includes(key));assert.ok(f.calls.every(c=>c.method!=='PUT'));
});
test('wrong signature, revision or origin never reads storage or private auth secrets',async()=>{
 const f=setup();for(const e of [{...envelope,signature:'c'.repeat(64)},{...envelope,revision:'d'.repeat(40)},{...envelope,origin:'https://wrong.vercel.app'}])assert.equal((await f.run({envelope:e})).status,403);
 assert.equal(f.calls.length,0);assert.deepEqual([...new Set(f.names)],['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN']);
});
test('unanchored populated collection and changed keys fail closed without writes',async()=>{
 const f=setup();f.rows.set('unrelated',{id:'unrelated'});assert.equal((await f.run()).status,503);assert.equal(f.created(),0);
 const g=setup();await g.run();const changed={...secrets,V2_NATIVE_QA_STUDENT_AUTH_SECRET:k(128)};
 assert.equal((await g.run({getSecretValue:async n=>({value:changed[n]})})).status,503);assert.equal(g.created(),1);
});
test('empty snapshot cannot initialize through legacy runtime or contain imported accounts',async()=>{
 assert.ok(Object.values(emptyNativeQaState()).every(a=>Array.isArray(a)&&a.length===0));
 const runtime=await runtimeFor(async()=>{throw Error('NO_NETWORK')});
 await assert.rejects(initializeEmptyNativeSnapshot({runtime,deadline:now+5000}),/NATIVE_QA_NAMESPACE_REQUIRED/);
});
