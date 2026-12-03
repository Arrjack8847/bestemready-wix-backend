import {createHash} from 'crypto';
import {isPagedQaTransport,pagedMaxBytes} from './wix-paged-qa-transport.js';
import {createAdmissionAuthority,bounded} from './wix-admission.js';
const arrays=['attempts','students','periods','payments','outbox','rates','sessions','refunds','audit','bookings','strikes','commands','waitlist','offers','attendance','grants'];
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function createWixAdmissionStorage({transport,collection,recordId,scope,maxBytes=100000,authorize,resolveAuthorizationWindow,clock=Date.now,maxMs=5000,maxAttempts=3}){
 if(scope!=='isolated-wix-preview'||!token(collection)||!token(recordId)||!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>(isPagedQaTransport(transport)?pagedMaxBytes:100000)||typeof transport?.readStrong!=='function'||typeof transport?.conditionalReplace!=='function')throw Error('WIX_ADMISSION_STORAGE_REQUIRED');
 function validate(state){
  if(!state||!arrays.every(k=>Array.isArray(state[k])))throw Error('INVALID_STATE');
  const unique=(rows,key)=>{const values=rows.map(r=>r[key]);if(values.some(x=>typeof x!=='string'||!x)||new Set(values).size!==values.length)throw Error('UNIQUE_CONSTRAINT')};
  for(const k of ['attempts','students','periods','payments','bookings','attendance','grants','offers','waitlist','refunds'])unique(state[k],'id');
  unique(state.students,'normalizedNickname');unique(state.payments,'providerRef');unique(state.payments,'attemptId');unique(state.sessions,'digest');if(state.adminSessions!==undefined){if(!Array.isArray(state.adminSessions))throw Error('INVALID_ADMIN_SESSIONS');unique(state.adminSessions,'digest');}unique(state.rates,'key');unique(state.outbox,'key');unique(state.strikes,'bookingId');
  const json=JSON.stringify(state);if(Buffer.byteLength(json)>maxBytes)throw Error('AUTHORITY_LIMIT');return json;
 }

 async function read({deadline=clock()+maxMs,signal}={}){
 const row=await bounded(clock,deadline,localSignal=>transport.readStrong({collection,recordId,deadline,signal:signal?AbortSignal.any([signal,localSignal]):localSignal}));
 if(!row||row.schemaVersion!==1||!token(row.stateVersion)||typeof row.stateJson!=='string'||Buffer.byteLength(row.stateJson)>maxBytes)throw Error('CORRUPT_AUTHORITY');
 const state=JSON.parse(row.stateJson);validate(state);return {version:row.stateVersion,state};
 }
 async function reconcile(version){
 if(!token(version))throw Error('INVALID_VERSION');
 let current;try{current=await read()}catch{return {status:'unconfirmed',version}}
 return current.state.audit.some(a=>a?.storageMutationVersion===version)?{status:'committed',version}:{status:'unconfirmed',version};
 }
 async function replaceAdmitted({expected,state,version,identity,operation,deadline,signal}){
 if(!token(expected)||!token(version)||expected===version||clock()>=deadline)return {status:'denied'};
 let current;try{current=await read({deadline,signal})}catch{return {status:'denied'}}
 if(current.version!==expected)return {status:'conflict'};
 validate(state);
 // Preserve all historical audit entries and append a storage receipt in the same aggregate CAS.
 if(state.audit.length<current.state.audit.length||current.state.audit.some((a,i)=>JSON.stringify(a)!==JSON.stringify(state.audit[i])))throw Error('AUDIT_HISTORY_CHANGED');
 if(current.state.audit.some(a=>a?.storageMutationVersion===version))throw Error('DUPLICATE_MUTATION_VERSION');
 const next=structuredClone(state);
 next.audit.push({id:version,storageMutationVersion:version,identity,operation,kind:'storage-admission'});
 const stateJson=validate(next);
 if(signal?.aborted||clock()>=deadline)return {status:'denied'};
 try{
 const beforePublish=async()=>{
   if(signal?.aborted||clock()>=deadline)return false;
   return await authorize({identity,operation,snapshot:current,now:clock(),signal})===true&&clock()<deadline&&!signal?.aborted;
 };
 if(!await beforePublish())return {status:'denied'};
 const result=await transport.conditionalReplace({collection,recordId,expected,next:{schemaVersion:1,stateVersion:version,stateJson},deadline,signal,beforePublish,authorizationWindow:typeof resolveAuthorizationWindow==='function'?()=>resolveAuthorizationWindow({identity,operation,snapshot:current,now:clock(),deadline,signal}):undefined});
 if(result?.status==='denied')return {status:'denied'};
 if(result?.status==='conflict')return {status:'conflict'};
 if(result?.status==='committed'&&result.version===version)return {status:'committed',version};
 }catch{}
 return {status:'unconfirmed',version};
 }
 const admission=createAdmissionAuthority({store:{read,replaceAdmitted},authorize,clock,maxMs,maxAttempts});
 // Request keys must be stable across retries and process restarts.
 async function executeRequest({identity,operation,requestId,payloadDigest,build,mutationVersion}){
 if(!token(requestId)||typeof payloadDigest!=='string'||!/^[a-f0-9]{64}$/.test(payloadDigest))throw Error('REQUEST_ID_REQUIRED');
 if(mutationVersion!==undefined&&!token(mutationVersion))throw Error('INVALID_VERSION');
 const key=createHash('sha256').update(JSON.stringify([identity,operation,requestId])).digest('hex');
 let replay;
 const result=await admission.execute({identity,operation,mutationVersion,build:async (state,version,proposedVersion,signal)=>{
 const existing=state.audit.find(a=>a?.kind==='storage-request'&&a.requestKey===key);
 if(existing){if(existing.payloadDigest!==payloadDigest)throw Error('REQUEST_PAYLOAD_CONFLICT');replay=existing;throw Error('REQUEST_ALREADY_COMMITTED')}
 const next=await build(state,version,proposedVersion,signal);
 if(next.audit.some(a=>a?.kind==='storage-request'&&a.requestKey===key))throw Error('REQUEST_RECEIPT_RESERVED');
 next.audit.push({kind:'storage-request',requestKey:key,payloadDigest,mutationVersion:proposedVersion});
 return next;
 }}).catch(e=>{if(replay&&e.message==='REQUEST_ALREADY_COMMITTED')return token(replay.mutationVersion)?{status:'already-committed',requestId,version:replay.mutationVersion}:{status:'unconfirmed',requestId};throw e});
 return result;
 }
 return Object.freeze({read,reconcile,execute:executeRequest,executeRequest});
}
