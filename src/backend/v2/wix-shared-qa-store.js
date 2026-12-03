// Bounded QA-only shared authority. Global centre capacity and memberships use the SAME record.
// The existing provider acceptance record must be seeded and independently reviewed before use.
// Not a scalability solution; the 100 KB limit and live authority HOLD remain explicit.
import {createHmac,createHash,randomUUID} from 'crypto';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {createWixRestTransport} from './wix-rest-transport.js';
import {createPagedQaTransport,pagedMaxBytes} from './wix-paged-qa-transport.js';
import {createWixAdmissionStorage} from './wix-request-storage.js';
const nativeStores=new WeakMap();
export function requireSharedQaStore(runtime,store){requireQaRuntime(runtime);if(nativeStores.get(store)!==runtime)throw Error('SHARED_QA_STORE_REQUIRED');return store;}
const collection='V2ProviderAcceptance',recordId='qa-v2-phase2-authority-20261203-001';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
export function createSharedQaRequestStore({runtime,context,resolveAdmission,storageMode='bounded-fixture',resolveAuthorizationWindow}={}){
 const {clock,shardKey,profile}=requireQaRuntime(runtime);
 if(!context||!['identity','operation','requestId'].every(k=>token(context[k]))||!Number.isSafeInteger(context.expiresAt)||context.expiresAt<=clock()||typeof resolveAdmission!=='function')throw Error('SHARED_QA_REQUEST_REQUIRED');
 const bound=Object.freeze({...context});
 const auth=async ({snapshot,now,signal})=>{
  if(signal?.aborted||now>=bound.expiresAt)return false;
  // Callback is an independent server-owned request resolver; it must use the supplied same-version snapshot.
  const p=await resolveAdmission({context:bound,snapshot,now,signal});
  return p?.allowed===true&&p.identity===bound.identity&&p.operation===bound.operation&&p.requestId===bound.requestId&&p.expiresAt===bound.expiresAt&&clock()<bound.expiresAt&&!signal?.aborted;
 };
 if(!['bounded-fixture','paged-qa','time-fenced-qa'].includes(storageMode))throw Error('QA_STORAGE_MODE_REQUIRED');
 if(profile.id!=='legacy-fixture'&&storageMode!=='time-fenced-qa')throw Error('NATIVE_QA_TIME_FENCE_REQUIRED');
 const paged=storageMode!=='bounded-fixture',strict=storageMode==='time-fenced-qa';
 if(strict&&typeof resolveAuthorizationWindow!=='function')throw Error('COMMIT_TIME_POLICY_REQUIRED');
 const transport=paged?createPagedQaTransport({runtime,providerTimeFence:strict}):createWixRestTransport({runtime,recordId,collectionName:collection});
 const storage=createWixAdmissionStorage({transport,collection,recordId,scope:'isolated-wix-preview',maxBytes:paged?pagedMaxBytes:100000,clock,resolveAuthorizationWindow:strict?async ({snapshot,now,deadline,signal})=>{
  const f=await resolveAuthorizationWindow({context:bound,snapshot,now,signal});
  if(!f||!Number.isSafeInteger(f.notBefore)||!Number.isSafeInteger(f.notAfter))return null;
  return {notBefore:f.notBefore,notAfter:Math.min(f.notAfter,bound.expiresAt,deadline)};
 }:undefined,maxMs:Math.max(1,Math.min(5000,bound.expiresAt-clock())),authorize:async ({identity,operation,...rest})=>identity===bound.identity&&operation===bound.operation&&await auth(rest)});
 const secret=Buffer.from(shardKey,'hex');
 const opaque=(domain,...parts)=>createHmac('sha256',secret).update(JSON.stringify([domain,...parts])).digest('hex');
 async function read(){
  const snapshot=await storage.read();
  if(!await auth({snapshot,now:clock()}))throw Error('ADMISSION_DENIED');
  return snapshot;
 }
 async function compareAndSet(expected,state,version=randomUUID(),guard){
  if(!token(expected)||!token(version)||version===expected||!state||typeof state!=='object'||(guard!==undefined&&typeof guard!=='function'))return {status:'denied'};
  if(clock()>=bound.expiresAt)return {status:'denied'};
  const fingerprint=opaque('shared-qa-state-v1',bound.operation,expected,createHash('sha256').update(JSON.stringify(state)).digest('hex'));
  // Keep each stage of a multi-mutation request distinct. No retry after uncertain outcomes.
  const requestId=opaque('shared-qa-stage-v1',bound.requestId,expected);
  const stale=Error('STALE_PREPARED_MUTATION'),denied=Error('ADMISSION_DENIED');
  try{
   const result=await storage.executeRequest({identity:bound.identity,operation:bound.operation,requestId,payloadDigest:fingerprint,mutationVersion:version,build:(current,admitted,proposed,signal)=>{
    if(admitted!==expected)throw stale;
    if(proposed!==version||signal?.aborted||clock()>=bound.expiresAt||(guard&&guard(structuredClone(current))!==true))throw denied;
    return structuredClone(state);
   }});
   if(result?.status==='already-committed')return {status:'unconfirmed',version:result.version}; // caller must reconcile its own domain receipt
   return result;
  }catch(e){if(e===stale)return {status:'conflict'};if(e===denied||e?.message==='ADMISSION_DENIED')return {status:'denied'};return {status:'unconfirmed',version}}
 }
 async function reconcile(version){await read();return storage.reconcile(version);}
 const result=Object.freeze({read,compareAndSet,reconcile});nativeStores.set(result,runtime);return result;
}
