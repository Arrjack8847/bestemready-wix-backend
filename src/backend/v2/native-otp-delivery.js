// Native OTP delivery adapter: existing OTP engine persists the challenge before invoking mailer.
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {createWixEmailBudget} from './wix-email-budget.js';
import {createNativeQuotaConsumer} from './native-quota-consumer.js';
import {createNativePortalOtpMailer,validPreviewEmail} from './secure-auth-transport.js';
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const date=x=>Date.parse(typeof x==='string'?x:x?.$date);
export function createPersistedOtpResolver({store,crypto,clock=Date.now}={}){
 if(typeof store?.get!=='function'||typeof crypto?.identityDigest!=='function'||typeof crypto?.codeDigest!=='function'||typeof crypto?.constantTimeEqual!=='function')throw Error('NATIVE_OTP_STORE_REQUIRED');
 return async({email,challengeId,code}={})=>{
  try{
   if(!validPreviewEmail(email)||!hex(challengeId,32))return null;
   const identityKey=crypto.identityDigest('student-proof/v2/parent-preview-otp',email),row=await store.get('AuthenticationChallenges',identityKey),now=clock();
   const expiresAt=date(row?.expiresAt),last=date(row?.lastRequestedAt);
   if(row?.identityKey!==identityKey||row.challengeId!==challengeId||!hex(row.codeDigest,64)||row.consumedAt!==null||row.lockedUntil!==null||!Number.isInteger(row.failedAttempts)||row.failedAttempts<0||row.failedAttempts>=5||!Number.isSafeInteger(expiresAt)||!Number.isSafeInteger(last)||expiresAt-last!==300000||last>now||expiresAt<=now)return null;
   if(code!==undefined&&(!/^\d{6}$/.test(code)||!crypto.constantTimeEqual(crypto.codeDigest(identityKey,challengeId,code),row.codeDigest)))return null;
   return {verified:true,email,challengeId,expiresAt};
  }catch{return null}
 };
}
// Shared workflow is tested with fixture callbacks. Real native composition hardwires its live gate.
export function createChallengeBoundMailer({recipient,resolvePersistedChallenge,requestPermit,consumePermit,send,requireAuthority}={}){
 if(!validPreviewEmail(recipient)||![resolvePersistedChallenge,requestPermit,consumePermit,send,requireAuthority].every(f=>typeof f==='function'))throw Error('NATIVE_OTP_ADMISSION_REQUIRED');
 return Object.freeze({async sendParentCode(email,code,ttlMs,challengeId){
  if(email!==recipient||ttlMs!==300000||!/^\d{6}$/.test(code)||!hex(challengeId,32))throw Error('EMAIL_ADMISSION_DENIED');
  await requireAuthority();
  const query={email,challengeId,code};
  const before=await resolvePersistedChallenge(query);if(!before?.verified)throw Error('EMAIL_ADMISSION_DENIED');
  // The broker receives only the recipient and challenge, never plaintext OTP.
  const permit=await requestPermit({email,challengeId});if(!permit||!await consumePermit(permit))throw Error('EMAIL_ADMISSION_DENIED');
  const after=await resolvePersistedChallenge(query);if(!after?.verified||after.expiresAt!==before.expiresAt)throw Error('EMAIL_ADMISSION_DENIED');
  await requireAuthority();
  return send(email,code,ttlMs,challengeId);
 }});
}
export function createNativeChallengeMailer({runtime,recipient,origin,revision,crypto,otpStore,requestPermit,getSecretValue,sender,apiKey}={}){
 const {profile,clock}=requireQaRuntime(runtime);
 if(profile!==nativeQaProfile)throw Error('NATIVE_QA_NAMESPACE_REQUIRED');
 const resolvePersistedChallenge=createPersistedOtpResolver({store:otpStore,crypto,clock});
 const consumer=createNativeQuotaConsumer({runtime,revision,origin,getSecretValue,resolvePersistedChallenge});
 const mailer=createNativePortalOtpMailer({runtime,recipient,sender,apiKey});
 return createChallengeBoundMailer({recipient,resolvePersistedChallenge,requestPermit,consumePermit:consumer.consume,send:mailer.sendParentCode,requireAuthority:requireLiveAuthority});
}

// P2.1 Wix-only delivery core. Historical permit-based exports above remain for
// reproducibility, not for the new provider composition.
export function createWixOnlyChallengeMailer({recipient,resolvePersistedChallenge,reserveChallenge,send,requireAuthority}={}){
 if(!validPreviewEmail(recipient)||![resolvePersistedChallenge,reserveChallenge,send,requireAuthority].every(f=>typeof f==='function'))throw Error('NATIVE_OTP_ADMISSION_REQUIRED');
 return Object.freeze({async sendParentCode(email,code,ttlMs,challengeId){
  if(email!==recipient||ttlMs!==300000||!/^\d{6}$/.test(code)||!hex(challengeId,32))throw Error('EMAIL_ADMISSION_DENIED');
  await requireAuthority();
  const query={email,challengeId,code};
  const before=await resolvePersistedChallenge(query);
  if(!before?.verified||await reserveChallenge(email,challengeId)!==true)throw Error('EMAIL_ADMISSION_DENIED');
  const after=await resolvePersistedChallenge(query);
  if(!after?.verified||after.expiresAt!==before.expiresAt)throw Error('EMAIL_ADMISSION_DENIED');
  await requireAuthority();
  return send(email,code,ttlMs,challengeId);
 }});
}
export function createNativeWixChallengeMailer({runtime,recipient,crypto,otpStore,sender,apiKey}={}){
 const {profile,clock}=requireQaRuntime(runtime);
 if(profile!==nativeQaProfile)throw Error('NATIVE_QA_NAMESPACE_REQUIRED');
 const budget=createWixEmailBudget({runtime}),mailer=createNativePortalOtpMailer({runtime,recipient,sender,apiKey});
 return createWixOnlyChallengeMailer({recipient,resolvePersistedChallenge:createPersistedOtpResolver({store:otpStore,crypto,clock}),reserveChallenge:budget.reserveChallenge,send:mailer.sendParentCode,requireAuthority:()=>requireLiveAuthority(runtime)});
}
