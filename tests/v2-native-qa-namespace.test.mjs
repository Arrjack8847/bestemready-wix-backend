import test from 'node:test';
import assert from 'node:assert/strict';
import {openWixQaRuntime,namespaceBinding,requireLiveAuthority} from '../src/backend/v2/wix-qa-runtime.js';
import {nativeQaProfile,namespaceAnchorId} from '../src/backend/v2/wix-qa-namespace.js';
import {createWixRestTransport} from '../src/backend/v2/wix-rest-transport.js';
import {createPagedQaTransport} from '../src/backend/v2/wix-paged-qa-transport.js';
import {createWixEmailBudget} from '../src/backend/v2/wix-email-budget.js';
import {createPhase2SettlementClaims} from '../src/backend/v2/wix-settlement-claims.js';
import {proof} from './v2-wix-qa-fixture.mjs';
const k=n=>Array.from({length:32},(_,i)=>(i+n).toString(16).padStart(2,'0')).join('');
const secrets={DEV_DATA_API_KEY:'fixture-data',V2_NATIVE_QA_SHARD_KEY:k(0),V2_NATIVE_QA_PARENT_AUTH_SECRET:k(32),V2_NATIVE_QA_STUDENT_AUTH_SECRET:k(64),V2_REVIEW_BRIDGE_KEY:k(96)};
const binding=namespaceBinding({shardKey:k(0),parent:k(32),student:k(64)});
async function fixture({values=secrets,anchor=binding,missing=false}={}){
 const calls=[],names=[];
 const request=async(url,init)=>{
  calls.push({url,method:init.method});
  const u=new URL(url);
  assert.equal(u.searchParams.get('dataCollectionId'),nativeQaProfile.collection);
  if(u.pathname.endsWith(namespaceAnchorId)&&!missing)return new Response(JSON.stringify({dataItem:{id:namespaceAnchorId,dataCollectionId:nativeQaProfile.collection,data:{schemaVersion:1,namespace:nativeQaProfile.id,keyBinding:anchor}}}));
  return new Response('{}',{status:404});
 };
 const open=()=>openWixQaRuntime({attestRuntime:async()=>proof,getSecretValue:async name=>{names.push(name);return {value:values[name]}},request,profile:nativeQaProfile});
 return {open,calls,names};
}
test('fresh native keys use only the configured secret names and new physical namespace',async()=>{
 const f=await fixture(),runtime=await f.open();
 assert.deepEqual(f.names,Object.keys(secrets));
 assert.equal(f.calls.length,1);
 assert.throws(()=>createWixRestTransport({runtime,recordId:'qa-v2-legacy',collectionName:'V2ProviderAcceptance'}),/WIX_PREVIEW_CONFIGURATION_REQUIRED/);
 const digest='a'.repeat(64);
 assert.throws(()=>createWixRestTransport({runtime,recordId:'qa-v2-shard-'+digest,collectionName:'V2Phase2AuthorityShards',tenantDigest:digest}),/WIX_PREVIEW_CONFIGURATION_REQUIRED/);
 assert.throws(()=>createPagedQaTransport({runtime}),/NATIVE_QA_TIME_FENCE_REQUIRED/);
 const t=createPagedQaTransport({runtime,providerTimeFence:true});
 await assert.rejects(t.readStrong({collection:'V2ProviderAcceptance',recordId:'qa-v2-phase2-authority-20261203-001',deadline:Date.now()+5000}),/WIX_NOT_FOUND/);
 assert.ok(f.calls[1].url.includes('qa-v2-native-'));
 assert.ok(f.calls.every(c=>c.method==='GET'));
});
test('missing anchor or changed key set fails closed without auto initialization',async()=>{
 for(const config of [{missing:true},{values:{...secrets,V2_NATIVE_QA_PARENT_AUTH_SECRET:k(128)}},{anchor:'f'.repeat(64)}]){
  const f=await fixture(config);await assert.rejects(f.open(),/NATIVE_QA_NAMESPACE_(NOT_INITIALIZED|KEY_MISMATCH)/);assert.equal(f.calls.length,1);
 }
 const duplicate=await fixture({values:{...secrets,V2_NATIVE_QA_PARENT_AUTH_SECRET:k(0)}});await assert.rejects(duplicate.open(),/NATIVE_QA_KEYS_REQUIRED/);assert.equal(duplicate.calls.length,0);
});
test('new namespace cannot reset shared provider quota or accept old sandbox settlements',async()=>{
 const f=await fixture(),runtime=await f.open();
 assert.equal(await createWixEmailBudget({runtime}).reserve('qa@example.invalid'),false);
 assert.equal((await createPhase2SettlementClaims({runtime,resolveVerifiedSettlement:()=>{throw Error('MUST_NOT_CALL')}}).reserve({})).status,'denied');
 assert.equal(f.calls.length,1);assert.throws(()=>requireLiveAuthority(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
});
