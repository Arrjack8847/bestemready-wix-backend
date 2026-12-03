// Durable transport admission claims in the existing isolated Wix CMS namespace.
// No mutation of the business snapshot: claiming transport metadata must not
// invalidate a client's expected domain version. No raw payload/session is persisted.
import {createHmac,randomUUID} from 'crypto';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {createWixRestTransport} from './wix-rest-transport.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
import {studentDomainCommand,studentBusinessOperation} from './native-student-business-schema.js';
import {adminDomainCommand,adminBusinessOperation} from './native-admin-business-schema.js';
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&v!=='absent';
function canonical(v){
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
 return v;
}
export function createNativeInvocationLedger({runtime,key,revision,origin}={}){
 const {profile,clock,shardKey}=requireQaRuntime(runtime);
 const reservations=new WeakMap();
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
 // Only a confirmed, non-secret OTP delivery result is recoverable here.
 // Session-issuing results and arbitrary business data must never be persisted
 // by this transport ledger. Domain receipts remain the authority for other commands.
 function recoverable(envelope,result){
  return envelope.method==='POST'&&envelope.operation==='parent/otp/request'&&
   result?.status===200&&result.setCookie===null&&result.result?.ok===true&&
   result.result.source==='native-wix'&&id(result.result.version)&&
   result.result.value?.status==='CODE_SENT'&&Object.keys(result).length===3&&
   Object.keys(result.result).length===4&&Object.keys(result.result.value).length===1;
 }
 function outcomeTransport(commandId){
  const tenantDigest=mac('native-command-outcome-id-v1',[commandId]);
  const collection=profile.collection,recordId=profile.prefix+tenantDigest;
  return {collection,recordId,tenantDigest,t:createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest})};
 }
 function outcomeBinding(commandId,fingerprint,version){
  return mac('native-command-outcome-binding-v1',[commandId,fingerprint,'CODE_SENT',version]);
 }
 function readOutcome(row,commandId,fingerprint){
  if(row?.schemaVersion!==1||!id(row.stateVersion))throw Error('OUTCOME_UNCONFIRMED');
  const saved=JSON.parse(row.stateJson);
  if(!saved||Object.keys(saved).length!==3||saved.kind!=='native-otp-delivery-outcome-v1'||!id(saved.version)||saved.binding!==outcomeBinding(commandId,fingerprint,saved.version))throw Error('OUTCOME_UNCONFIRMED');
  return {status:200,result:{ok:true,value:{status:'CODE_SENT'},version:saved.version,source:'native-wix'},setCookie:null};
 }
 return Object.freeze({
 async complete({reservation,result}={}){
  try{
   const context=reservations.get(reservation);
   if(!context||!recoverable(context.envelope,result)||clock()>=context.deadline)return false;
   reservations.delete(reservation);
   const {commandId,fingerprint,deadline}=context;
   const {collection,recordId,tenantDigest,t}=outcomeTransport(commandId);
   const version=result.result.version;
   const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify({kind:'native-otp-delivery-outcome-v1',version,binding:outcomeBinding(commandId,fingerprint,version)})};
   const saved=await t.initializeShard({collection,recordId,initial,deadline});
   return clock()<deadline&&['created','existing'].includes(saved.status)&&readOutcome(saved.row,commandId,fingerprint).result.version===version;
  }catch{return false}
 },
 async reserve({envelope,identity}={}){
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
   // Authenticated reads consume only their nonce; polling is not a domain effect.
   if(envelope.method==='GET'&&(studentBusinessOperation(envelope.method,envelope.operation)||adminBusinessOperation(envelope)))return {status:'reserved',deadline};
   // Do not include release revision in the command key: a retry after a release
   // must not cause a previously reserved operation to execute again.
   const commandId=mac('native-command-id-v1',[identity,envelope.method,envelope.operation,envelope.requestId]);
   const command=await claim(commandId,'native-command-admission-v1',fingerprint,deadline);
   if(command==='conflict')return {status:'conflict'};
   if(clock()>=deadline)return {status:'reconciliation-required'};
   if(command==='existing'){
    if(envelope.method==='POST'&&(studentDomainCommand(envelope.operation)||adminDomainCommand(envelope.operation)))return {status:'domain-recovery',deadline};
    if(envelope.method!=='POST'||envelope.operation!=='parent/otp/request')return {status:'reconciliation-required'};
    const {collection,recordId,t}=outcomeTransport(commandId);
    const row=await t.readStrong({collection,recordId,deadline});
    const result=readOutcome(row,commandId,fingerprint);
    return clock()<deadline?{status:'recovered',result}:{status:'reconciliation-required'};
   }
   const reservation=Object.freeze({status:'reserved',commandId,deadline});
   reservations.set(reservation,{commandId,fingerprint,deadline,envelope});
   return reservation;
  }catch{return {status:'reconciliation-required'}}
 }});
}
