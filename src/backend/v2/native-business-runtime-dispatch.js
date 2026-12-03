// Fixed Wix Velo entrypoint: no policy, provider, runtime or identity callback is
// accepted from the HTTP caller. Parent proof and student session subsets are wired.
import {createHmac,randomUUID} from 'crypto';
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {revision} from 'backend/v2/release-revision';
import {prepareNativeWixBusinessRuntime} from './wix-native-runtime.js';
import {prepareWixProviders} from './wix-native-providers.js';
import {prepareNativeSharedParentSessions,prepareNativeStudentServices} from './wix-native-shared-services.js';
import {studentBusinessOperation,nativeStudentBusinessInput} from './native-student-business-schema.js';
import {dispatchNativeStudentBusiness} from './native-student-business-dispatch.js';
import {adminBusinessOperation,nativeAdminInput} from './native-admin-business-schema.js';
import {dispatchNativeAdminBusiness} from './native-admin-business-dispatch.js';
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
import {signNativeBusinessResponse} from './native-business-response.js';
import {dispatchNativeParentSession} from './native-parent-session-dispatch.js';
import {dispatchNativeStudentSession,nativeStudentInput,studentSessionOperation} from './native-student-session-dispatch.js';
import {createSharedQaRequestStore} from './wix-shared-qa-store.js';
import {createNativeStudentAuthCrypto} from './student-auth-crypto.js';
import {createAccountService} from './account-service.js';
import {createNativeInvocationLedger} from './wix-native-invocation-ledger.js';
import {validPreviewEmail} from './secure-auth-transport.js';
import {requireNativeEmailCutover} from './wix-email-budget.js';
import {site} from './cloud-probe-protocol.js';
const getSecretValue=elevate(secrets.getSecretValue);
const parentOps=new Set(['parent/otp/request','parent/otp/verify','parent/status','parent/logout']);
// Conservative review-session limits, fixed in server source. No browser-selected policy.
const studentLimits=Object.freeze({global:20,nickname:3,windowMs:60000,sessionMs:3600000});
const exact=(v,ks)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const cookieName='__Host-bsr-v2-parent-proof';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const hold={status:503,body:{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}};
function parentInput(e){
 if(e.method!=='POST'||!parentOps.has(e.operation))return null;
 if(e.sessionCookie!==null&&!(e.sessionCookie.startsWith(cookieName+'=')&&token(e.sessionCookie.slice(cookieName.length+1))))return null;
 const body=e.payload.body;
 if(e.operation==='parent/status'||e.operation==='parent/logout')return exact(body,[])?{actor:e.sessionCookie?.slice(cookieName.length+1)??null,email:null}:null;
 const verify=e.operation==='parent/otp/verify';
 if(!exact(body,verify?['email','code']:['email'])||typeof body.email!=='string'||body.email.length>254||(verify&&!(typeof body.code==='string'&&/^\d{6}$/.test(body.code))))return null;
 const email=body.email.trim().toLowerCase();
 return validPreviewEmail(email)?{email,actor:e.sessionCookie?.slice(cookieName.length+1)??null}:null;
}
// The capability is scoped to the genuine server-created runtime and request.
function acceptedAuthority(runtime,envelope,origin,now){
 const authority=requireLiveAuthority(runtime);
 if(authority?.site!==site||authority.revision!==revision||authority.origin!==origin||authority.protectedReview!==true||authority.requestSignature!==envelope.signature||!Number.isSafeInteger(authority.expiresAt)||authority.expiresAt<=now)throw Error('LIVE_AUTHORITY_NOT_ACCEPTED');
 return authority;
}
export async function dispatchNativeWixBusiness(envelope){
 let key,origin;
 try{
  [key,origin]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(async n=>(await getSecretValue(n))?.value));
  if(!key||!origin)return hold;
  if(!verifyNativeBusinessInvocation({key,envelope,revision,origin}))return {status:403,body:{ok:false,code:'FORBIDDEN'}};
  const reply=(status,result,setCookie=null,now=Date.now())=>({status,body:signNativeBusinessResponse({key,envelope,status,result,setCookie,now}),setCookie});
  const fail=(status,code)=>reply(status,{ok:false,code});
  let runtime,authority;try{runtime=await prepareNativeWixBusinessRuntime({envelope});authority=acceptedAuthority(runtime,envelope,origin,Date.now())}catch{return fail(503,'LIVE_AUTHORITY_NOT_ACCEPTED')}
  const administrator=adminBusinessOperation(envelope),student=studentSessionOperation(envelope.operation),studentBusiness=!administrator&&studentBusinessOperation(envelope.method,envelope.operation);
  if(!administrator&&!student&&!studentBusiness&&!parentOps.has(envelope.operation))return fail(503,'POLICY_PENDING');
  const input=administrator?nativeAdminInput(envelope):student?nativeStudentInput(envelope):studentBusiness?nativeStudentBusinessInput(envelope):parentInput(envelope);if(!input)return fail(studentBusiness&&envelope.sessionCookie===null?401:400,studentBusiness&&envelope.sessionCookie===null?'UNAUTHENTICATED':'INVALID_INPUT');
  if(envelope.operation==='parent/otp/request'){try{requireNativeEmailCutover()}catch{return fail(503,'EMAIL_QUOTA_CUTOVER_NOT_ACCEPTED')}}
  // Site-local and REST witnesses and key-bound anchor must be verified using
  // the business invocation protocol before any QA storage access.
  const {clock,shardKey,profile}=requireQaRuntime(runtime);
  const subject=administrator?['native-admin-scope-v1',input.actor]:student||studentBusiness?['native-student-session-scope-v1',input.nickname?'nickname':'session',input.nickname??input.actor??'anonymous']:['native-parent-session-scope-v1',input.email===null?'session':'challenge',input.email??input.actor??'anonymous'];
  const scope=createHmac('sha256',Buffer.from(shardKey,'hex')).update(JSON.stringify(subject)).digest('hex');
  const ledger=createNativeInvocationLedger({runtime,key,revision,origin});
  const reservation=await ledger.reserve({envelope,identity:scope});
  if(reservation.status==='recovered'){
   const recovered=reservation.result;
   if(acceptedAuthority(runtime,envelope,origin,Date.now()).expiresAt<=Date.now())return fail(503,'LIVE_AUTHORITY_NOT_ACCEPTED');
   return reply(recovered.status,recovered.result,recovered.setCookie);
  }
  if(reservation.status!=='reserved'&&!((studentBusiness||administrator)&&reservation.status==='domain-recovery'))return reservation.status==='conflict'?fail(409,'CONFLICT'):reservation.status==='denied'?fail(403,'FORBIDDEN'):fail(503,'RECONCILIATION_REQUIRED');
  const admittedAt=clock(),expiresAt=Math.min(envelope.at+30000,authority.expiresAt,admittedAt+30000);
  if(expiresAt<=admittedAt)return fail(503,'RECONCILIATION_REQUIRED');
  const context=Object.freeze({identity:scope,operation:envelope.operation.replaceAll('/','-'),requestId:envelope.requestId,expiresAt});
  const active=now=>{
   try{return now>=admittedAt&&now<expiresAt&&acceptedAuthority(runtime,envelope,origin,now).expiresAt>=expiresAt&&verifyNativeBusinessInvocation({key,envelope,revision,origin,now})}catch{return false}
  };
  const resolveAdmission=({context:bound,now,signal})=>!signal?.aborted&&active(now)&&['identity','operation','requestId','expiresAt'].every(k=>bound[k]===context[k])?{...context,allowed:true}:null;
  const policy={resolveAuthorizationWindow:({now,signal})=>!signal?.aborted&&active(now)?{notBefore:admittedAt,notAfter:expiresAt}:null};
  if(administrator){
   const services=await prepareNativeStudentServices({runtime,context,resolveAdmission,resolveAuthorizationWindow:policy.resolveAuthorizationWindow,getSecretValue,includeAdmin:true});
   if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
   const result=await dispatchNativeAdminBusiness({envelope,services,clock,recoverOnly:reservation.status==='domain-recovery'});
   if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
   return reply(result.status,result.result,result.setCookie);
  }
  if(studentBusiness){
   const services=await prepareNativeStudentServices({runtime,context,resolveAdmission,resolveAuthorizationWindow:policy.resolveAuthorizationWindow,getSecretValue});
   if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
   const result=await dispatchNativeStudentBusiness({envelope,services,clock,recoverOnly:reservation.status==='domain-recovery'});
   if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
   return reply(result.status,result.result,result.setCookie,result.serverNow);
  }
  if(student){
   const store=createSharedQaRequestStore({runtime,context,resolveAdmission,storageMode:'time-fenced-qa',resolveAuthorizationWindow:policy.resolveAuthorizationWindow});
   const secret=(await getSecretValue(profile.studentSecret))?.value;
   const crypto=createNativeStudentAuthCrypto({runtime,secret});
   const dummyCredential=await crypto.hashPin('dummy','000000');
   // Only the account service's signIn/resolve/signOut methods are exposed to
   // the adapter. No parent, payment, recovery or admin policy is substituted.
   const accounts=createAccountService({store,crypto,clock,newId:randomUUID,limits:studentLimits,dummyCredential});
   if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
   const result=await dispatchNativeStudentSession({envelope,accounts:Object.freeze({signIn:accounts.signIn,resolve:accounts.resolve,signOut:accounts.signOut}),clock});
   if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
   return reply(result.status,result.result,result.setCookie);
  }
  const providers=await prepareWixProviders({runtime,
   resolveApprovedReviewOrigin:async()=>active(clock())?{origin,protected:true}:null,
   selectRecipient:async(request,email,action)=>active(clock())&&input.email!==null&&email===input.email&&request?.normalizedEmail===input.email&&request.operation===envelope.operation&&request.origin===origin&&request.requestId===envelope.requestId&&'parent/'+action===envelope.operation,
   resolveRequestId:()=>envelope.requestId
  });
  const services=prepareNativeSharedParentSessions({runtime,context,resolveAdmission,providers,policy,storageMode:'time-fenced-qa'});
  if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
  const result=await dispatchNativeParentSession({envelope,services});
  if(!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
  // A completed OTP delivery must have a durable, authenticated outcome
  // before success is returned. An uncertain receipt is never re-executed.
  if(envelope.operation==='parent/otp/request'&&result.status===200){
   if(!await ledger.complete({reservation,result})||!active(clock()))return fail(503,'RECONCILIATION_REQUIRED');
  }
  return reply(result.status,result.result,result.setCookie);
 }catch{
  // Do not retry an uncertain provider or store effect. If the request remains
  // authentic, return only a signed reconciliation error, never exception text.
  try{if(verifyNativeBusinessInvocation({key,envelope,revision,origin}))return {status:503,body:signNativeBusinessResponse({key,envelope,status:503,result:{ok:false,code:'RECONCILIATION_REQUIRED'}})}}catch{}
  return hold;
 }
}
