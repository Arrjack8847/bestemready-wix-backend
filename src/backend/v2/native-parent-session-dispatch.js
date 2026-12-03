// Native parent session operation adapter. Internal only: the server-owned
// dispatcher must first authenticate the invocation, runtime and durable admission.
// This is not an authority factory and must never be exposed as a Wix web method.
import {parentProofCookie,clearParentProofCookie} from './native-business-response.js';
const name='__Host-bsr-v2-parent-proof';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const version=v=>typeof v==='string'&&v!=='absent'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const exact=(v,ks)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const email=v=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const failure=(status,code)=>({status,result:{ok:false,code},setCookie:null});
export async function dispatchNativeParentSession({envelope,services}={}){
 try{
  if(envelope?.method!=='POST'||!['parent/otp/request','parent/otp/verify','parent/status','parent/logout'].includes(envelope.operation))return failure(403,'FORBIDDEN');
  const raw=envelope.sessionCookie;
  if(raw!==null&&!(typeof raw==='string'&&raw.startsWith(name+'=')&&token(raw.slice(name.length+1))))return failure(403,'FORBIDDEN');
  const actor=raw===null?null:raw.slice(name.length+1),input=envelope.payload?.body;
  const {store,resolveOtp,sessionAccess}=services;
  const identity=async t=>{const p=t&&await sessionAccess.resolveIdentity(t);return p?.accountType==='student-email-proof-v2'&&/^[a-f0-9]{64}$/.test(p.accountId)?p:null;};
  const finish=async (value,setCookie=null)=>{const snap=await store.read();if(!version(snap.version))throw Error('RECONCILIATION_REQUIRED');return {status:200,result:{ok:true,value:{status:value},version:snap.version,source:'native-wix'},setCookie};};
  if(envelope.operation==='parent/status'||envelope.operation==='parent/logout'){
   if(!exact(input,[]))return failure(400,'INVALID_INPUT');
   if(envelope.operation==='parent/status')return await finish(await identity(actor)?'VERIFIED':'NOT_VERIFIED');
   if(actor){await sessionAccess.logout(actor);if(await identity(actor))return failure(503,'RECONCILIATION_REQUIRED');}
   return await finish('SIGNED_OUT',clearParentProofCookie());
  }
  const verify=envelope.operation==='parent/otp/verify';
  if(!exact(input,verify?['email','code']:['email'])||typeof input.email!=='string'||input.email.length>254||(verify&&!(typeof input.code==='string'&&/^\d{6}$/.test(input.code))))return failure(400,'INVALID_INPUT');
  const normalized=input.email.trim().toLowerCase();
  if(!email(normalized))return failure(400,'INVALID_INPUT');
  // Reconstruct only the signed action, origin and normalized recipient; no caller
  // object, forwarding headers, or arbitrary client-provided authority is retained.
  const action=verify?'otp/verify':'otp/request';
  const request=Object.freeze({method:'POST',url:envelope.origin+'/api/v2/'+envelope.operation,headers:Object.freeze({get:n=>n.toLowerCase()==='origin'?envelope.origin:n.toLowerCase()==='cookie'?raw:null}),operation:envelope.operation,requestId:envelope.requestId,origin:envelope.origin,normalizedEmail:normalized});
  const otp=await resolveOtp(request,normalized,action);
  if(!otp)return failure(503,'POLICY_PENDING');
  if(!verify){
   const r=await otp.requestCode();
   if(r?.ok===true&&r.status==='CODE_SENT')return await finish('CODE_SENT');
   return ['LOCKED','COOLDOWN','HOURLY_LIMIT'].includes(r?.status)?failure(429,'RATE_LIMIT'):failure(503,'PROVIDER_UNVERIFIED');
  }
  const r=await otp.verifyCode(input.code);
  if(r?.ok!==true)return r?.status==='LOCKED'?failure(429,'RATE_LIMIT'):failure(400,'INVALID_INPUT');
  if(!token(r.token))return failure(503,'RECONCILIATION_REQUIRED');
  try{
   if(!await identity(r.token))throw Error('RECONCILIATION_REQUIRED');
   if(actor&&actor!==r.token){await sessionAccess.logout(actor);if(await identity(actor))throw Error('RECONCILIATION_REQUIRED');}
   return await finish('VERIFIED',parentProofCookie(r.token));
  }catch{try{await sessionAccess.logout(r.token);}catch{}return failure(503,'RECONCILIATION_REQUIRED');}
 }catch(e){
  if(e?.message==='LIVE_AUTHORITY_NOT_ACCEPTED')return failure(503,'LIVE_AUTHORITY_NOT_ACCEPTED');
  if(e?.message==='EMAIL_QUOTA_CUTOVER_NOT_ACCEPTED')return failure(503,'EMAIL_QUOTA_CUTOVER_NOT_ACCEPTED');
  return failure(503,'RECONCILIATION_REQUIRED');
 }
}
