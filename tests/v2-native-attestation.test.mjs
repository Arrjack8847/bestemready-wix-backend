import test from 'node:test';
import assert from 'node:assert/strict';
import {openAttestedNativeQaRuntime,verifyNativeSiteContext} from '../src/backend/v2/wix-native-attestation.js';
import {witnessId,witnessData} from '../src/backend/v2/wix-native-site-witness.js';
import {nativeQaProfile as p,namespaceAnchorId as id} from '../src/backend/v2/wix-qa-namespace.js';
import {namespaceBinding,requireQaRuntime,requireLiveAuthority,bindLiveBusinessAuthority,businessApprovalId} from '../src/backend/v2/wix-qa-runtime.js';
import {createNativeBusinessInvocation} from '../src/backend/v2/native-business-invocation.js';
import {createBootstrapChallenge} from '../src/backend/v2/cloud-bootstrap-wire.js';
const k=n=>Array.from({length:32},(_,i)=>(i+n).toString(16).padStart(2,'0')).join('');
const key=k(0),origin='https://review.example.vercel.app',revision='a'.repeat(40),now=1796280000000;
const envelope=createBootstrapChallenge({key,origin,revision,now,nonce:'b'.repeat(64)});
const secrets={V2_REVIEW_BRIDGE_KEY:key,V2_REVIEW_ORIGIN:origin,DEV_DATA_API_KEY:'fixture-key',V2_NATIVE_QA_SHARD_KEY:k(32),V2_NATIVE_QA_PARENT_AUTH_SECRET:k(64),V2_NATIVE_QA_STUDENT_AUTH_SECRET:k(96)};
const anchor={schemaVersion:1,namespace:p.id,keyBinding:namespaceBinding({shardKey:k(32),parent:k(64),student:k(96)})};
function setup(){
 const reads=[],local=new Map([[witnessId,witnessData],[id,anchor]]),rest=new Map(local);
 const options={envelope,revision,clock:()=>now,getSecretValue:async name=>({value:secrets[name]}),readNativeItem:async(c,i)=>{reads.push(['native',c,i]);return local.has(i)?{_id:i,...local.get(i)}:null},request:async(url,init)=>{const u=new URL(url),i=u.pathname.split('/').at(-1);reads.push(['rest',u.searchParams.get('dataCollectionId'),i]);assert.equal(init.method,'GET');assert.equal(init.headers['wix-site-id'],'09d613aa-3a95-42ff-9ee3-2aa0c706c447');return new Response(JSON.stringify({dataItem:{id:i,dataCollectionId:p.collection,data:rest.get(i)}}),{status:rest.has(i)?200:404})}};
 return {options,local,rest,reads};
}
test('signed native proof requires independent local and REST witnesses and anchors',async()=>{
 const f=setup(),runtime=await openAttestedNativeQaRuntime(f.options);
 assert.equal(requireQaRuntime(runtime).profile,p);
 assert.deepEqual(f.reads,[['native',p.collection,witnessId],['rest',p.collection,witnessId],['native',p.collection,id],['rest',p.collection,id]]);
 assert.throws(()=>requireLiveAuthority(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
});
test('wrong challenge or site-local witness prevents all subsequent storage reads',async()=>{
 const f=setup();await assert.rejects(verifyNativeSiteContext({...f.options,envelope:{...envelope,signature:'0'.repeat(64)}}),/NATIVE_CHALLENGE_DENIED/);assert.equal(f.reads.length,0);
 f.local.delete(witnessId);await assert.rejects(openAttestedNativeQaRuntime(f.options),/NATIVE_SITE_WITNESS_MISMATCH/);assert.equal(f.reads.length,1);
});
test('REST witness or either anchor mismatch fails closed',async()=>{
 const f=setup();f.rest.set(witnessId,{...witnessData,stateVersion:'wrong'});await assert.rejects(openAttestedNativeQaRuntime(f.options),/NATIVE_REST_WITNESS_MISMATCH/);
 const g=setup();g.local.set(id,{...anchor,keyBinding:'0'.repeat(64)});await assert.rejects(openAttestedNativeQaRuntime(g.options),/NATIVE_LOCAL_ANCHOR_MISMATCH/);
 const h=setup();h.rest.set(id,{...anchor,keyBinding:'0'.repeat(64)});await assert.rejects(openAttestedNativeQaRuntime(h.options),/NATIVE_QA_NAMESPACE_KEY_MISMATCH/);
});

test('business invocation attests same site and anchor without granting live authority',async()=>{
 const f=setup();const invocation=createNativeBusinessInvocation({key,revision,origin,method:'POST',operation:'parent/status',requestId:'fixture-1',payload:{body:{}},now});
 const runtime=await openAttestedNativeQaRuntime({...f.options,envelope:invocation,purpose:'business-invocation'});assert.equal(requireQaRuntime(runtime).profile,p);assert.equal(f.reads.length,4);assert.throws(()=>requireLiveAuthority(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 const g=setup();await assert.rejects(openAttestedNativeQaRuntime({...g.options,envelope:invocation}),/NATIVE_CHALLENGE_DENIED/);await assert.rejects(openAttestedNativeQaRuntime({...g.options,purpose:'business-invocation'}),/NATIVE_CHALLENGE_DENIED/);assert.equal(g.reads.length,0);
});

test('runtime authority requires independent exact acceptance and published revision; expires with invocation',async()=>{
 const f=setup();let at=now;
 const origin='http://localhost:8000';
 const invocation=createNativeBusinessInvocation({key,revision,origin,method:'POST',operation:'parent/status',requestId:'fixture-authority',payload:{body:{}},now});
 const request=async(url,init)=>{
  if(url.endsWith('/v2CloudHealth'))return new Response(JSON.stringify({site:witnessSite,revision,authority:'LIVE_AUTHORITY_NOT_ACCEPTED'}),{headers:{'cache-control':'no-store'}});
  return f.options.request(url,init);
 };
 const witnessSite='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
 const runtime=await openAttestedNativeQaRuntime({...f.options,envelope:invocation,purpose:'business-invocation',getSecretValue:async n=>({value:n==='V2_REVIEW_ORIGIN'?origin:secrets[n]}),request,clock:()=>at});
 const input={runtime,envelope:invocation,key,origin,revision,readNativeItem:f.options.readNativeItem,keyBinding:anchor.keyBinding};
 await assert.rejects(bindLiveBusinessAuthority(input),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 const stateJson=JSON.stringify({kind:'independently-accepted-business-review-v1',site:witnessSite,namespace:p.id,revision,origin,scope:'isolated-wix-review',approvedAt:now-1000,expiresAt:now+60000,evidenceDigest:'d'.repeat(64)});
 const row={schemaVersion:1,namespace:p.id,keyBinding:anchor.keyBinding,stateVersion:'fixture-approved',stateJson};
 f.local.set(businessApprovalId,row);
 await assert.rejects(bindLiveBusinessAuthority(input),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 f.rest.set(businessApprovalId,{...row,stateVersion:'mismatch'});
 await assert.rejects(bindLiveBusinessAuthority(input),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 f.rest.set(businessApprovalId,row);
 const result=await bindLiveBusinessAuthority(input);
 assert.equal(result.requestSignature,invocation.signature);assert.equal(requireLiveAuthority(runtime),result);
 assert.throws(()=>requireLiveAuthority(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 assert.throws(()=>requireLiveAuthority({}),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 at=now+30000;assert.throws(()=>requireLiveAuthority(runtime),/LIVE_AUTHORITY_NOT_ACCEPTED/);
});
