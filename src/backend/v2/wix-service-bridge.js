import {createWixAdmissionStorage} from './wix-request-storage.js';
import {createHash} from 'crypto';
// Server-owned prepared aggregate mutation bridge. Never expose to browser callers.
export function createAdmittedMutationBridge({storage}){
 for(const name of ['read','executeRequest','reconcile'])if(typeof storage?.[name]!=='function')throw Error('WIX_STORAGE_REQUIRED:'+name);
 const read=()=>storage.read();
 async function commit({identity,operation,expectedVersion,state,receiptVersion,requestId,payloadDigest,guard}){
  if(![identity,operation,expectedVersion].every(x=>typeof x==='string'&&x.length>0)||!state||typeof state!=='object')throw Error('INVALID_MUTATION');
  if(receiptVersion!==undefined&&(typeof receiptVersion!=='string'||!receiptVersion))throw Error('INVALID_RECEIPT_VERSION');
  if(typeof requestId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(requestId)||typeof payloadDigest!=='string'||!/^[a-f0-9]{64}$/.test(payloadDigest))throw Error('REQUEST_ID_REQUIRED');
  const proposed=structuredClone(state);
  const stale=new Error('STALE_PREPARED_MUTATION'),missing=new Error('INVALID_ADMITTED_VERSION');
  try{
   const result=await storage.executeRequest({identity,operation,requestId,payloadDigest,...(receiptVersion===undefined?{}:{mutationVersion:receiptVersion}),build:(_current,admittedVersion,mutationVersion,signal)=>{
    if(signal?.aborted)throw missing;
    if(typeof admittedVersion!=='string'||!admittedVersion)throw missing;
    if(admittedVersion!==expectedVersion)throw stale;
    if(receiptVersion!==undefined&&mutationVersion!==receiptVersion)throw missing;
    if(guard!==undefined&&(typeof guard!=='function'||guard(_current)!==true))throw missing;
    return structuredClone(proposed);
   }});
   if(result?.status==='committed'&&receiptVersion!==undefined&&result.version!==receiptVersion)return {status:'unconfirmed',version:result.version};
   if(result?.status==='already-committed'&&(typeof result.version!=='string'||!result.version))return {status:'unconfirmed'};
   return ['committed','already-committed','conflict','denied','unconfirmed'].includes(result?.status)?result:{status:'unconfirmed'};
  }catch(error){
   if(error===stale)return {status:'conflict'};
   if(error===missing)return {status:'denied'};
   return {status:'unconfirmed'};
  }
 }
 async function reconcile(version){if(typeof version!=='string'||!version)throw Error('INVALID_VERSION');return storage.reconcile(version)}
 return Object.freeze({read,commit,reconcile});
}

 // Canonical JSON for server-validated plain request data.
 function canonical(value){
 if(value===null||typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&Object.getPrototypeOf(value)===Object.prototype)return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 throw Error('INVALID_CANONICAL_PAYLOAD');
 }
 // Resolver must authenticate the request and validate the operation and payload server-side.
 export function createRequestMutationBridge({storage,resolveTrustedRequest}){
 if(typeof resolveTrustedRequest!=='function')throw Error('TRUSTED_REQUEST_RESOLVER_REQUIRED');
 const bridge=createAdmittedMutationBridge({storage});
 return Object.freeze({read:bridge.read,reconcile:bridge.reconcile,async commit(request,prepared){
 const context=await resolveTrustedRequest(request);
 if(!context||!context.identity||!context.operation)return {status:'denied'};
 const {identity,operation,requestId,payload}=context;
 const payloadDigest=createHash('sha256').update(canonical(payload)).digest('hex');
 return bridge.commit({...prepared,identity,operation,requestId,payloadDigest});
 }});
 }

 // Explicit request-aware factory; no legacy storage fallback.
 export async function composeWixRequestBridge({storageOptions,resolveTrustedRequest}){
 
 return createRequestMutationBridge({storage:createWixAdmissionStorage(storageOptions),resolveTrustedRequest});
 }

 // Bind account mutation metadata to a server-owned resolver; never hash raw PINs or tokens.
 export function createAccountRequestMutation({storage,resolveAccountMutation}){
 if(typeof resolveAccountMutation!=='function')throw Error('ACCOUNT_MUTATION_RESOLVER_REQUIRED');
 const bridge=createAdmittedMutationBridge({storage});
 return async ({operation,args,expectedVersion,state,receiptVersion,guard})=>{
 const context=await resolveAccountMutation({operation,args});
 if(!context||context.operation!==operation||!context.identity)return {status:'denied'};
 // Resolver must supply validated, secret-safe payload (keyed credential fingerprints where needed).
 const payloadDigest=createHash('sha256').update(canonical(context.payload)).digest('hex');
 return bridge.commit({identity:context.identity,operation,requestId:context.requestId,payloadDigest,expectedVersion,state,receiptVersion,guard});
 };
 }
