// Durable transport admission claims in the existing isolated Wix CMS namespace.
// No mutation of the business snapshot: claiming transport metadata must not
// invalidate a client's expected domain version. No raw payload/session is persisted.
import {createHmac,randomUUID} from 'crypto';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {createWixRestTransport} from './wix-rest-transport.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&v!=='absent';
function canonical(v){
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
 return v;
}
export function createNativeInvocationLedger({runtime,key,revision,origin}={}){
 const {profile,clock,shardKey}=requireQaRuntime(runtime);
 if(profile!==nativeQaProfile)throw Error('NATIVE_QA_NAMESPACE_REQUIRED');
 const mac=(domain,values)=>createHmac('sha256',Buffer.from(shardKey,'hex')).update(JSON.stringify([domain,...values])).digest('hex');
 // Create-only records. Ambiguous writes are never treated as fresh admission.
 async function claim(tenantDigest,kind,binding,deadline){
  const collection=profile.collection,recordId=profile.prefix+tenantDigest;
  const t=createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest});
  const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify({kind,binding})};
  const r=await t.initializeShard({collection,recordId,initial,deadline});
  if(r.row?.schemaVersion!==1||r.row.tenantDigest!==tenantDigest||!id(r.row.stateVersion))throw Error('CLAIM_UNCONFIRMED');
  const saved=JSON.parse(r.row.stateJson);
  if(!saved||Object.keys(saved).length!==2||saved.kind!==kind||!hex(saved.binding))throw Error('CLAIM_UNCONFIRMED');
  if(r.status==='created'){
   if(r.row.stateVersion!==initial.stateVersion||r.row.stateJson!==initial.stateJson)throw Error('CLAIM_UNCONFIRMED');
   return 'created';
  }
  if(r.status!=='existing')throw Error('CLAIM_UNCONFIRMED');
  return saved.binding===binding?'existing':'conflict';
 }
 return Object.freeze({async reserve({envelope,identity}={}){
  // identity is supplied ONLY by the authenticated server-owned policy root,
  // not the browser or the bridge. This ledger is not a user identity resolver.
  try{
   const now=clock();
   if(!id(identity)||!verifyNativeBusinessInvocation({key,envelope,revision,origin,now}))return {status:'denied'};
   const deadline=Math.min(now+5000,envelope.at+30000);
   if(deadline<=now)return {status:'denied'};
   const fingerprint=mac('native-command-payload-v1',[identity,envelope.method,envelope.operation,canonical(envelope.payload)]);
   const nonce=await claim(mac('native-invocation-nonce-v1',[envelope.nonce]),'native-invocation-nonce-v1',mac('native-invocation-nonce-binding-v1',[identity,envelope.signature]),deadline);
   if(nonce!=='created')return {status:'replay'};
   // Do not include release revision in the command key: a retry after a release
   // must not cause a previously reserved operation to execute again.
   const commandId=mac('native-command-id-v1',[identity,envelope.method,envelope.operation,envelope.requestId]);
   const command=await claim(commandId,'native-command-admission-v1',fingerprint,deadline);
   if(command==='conflict')return {status:'conflict'};
   if(command==='existing'||clock()>=deadline)return {status:'reconciliation-required'};
   return {status:'reserved',commandId,deadline};
  }catch{return {status:'reconciliation-required'}}
 }});
}
