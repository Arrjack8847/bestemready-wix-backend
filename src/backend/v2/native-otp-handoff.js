// Two-step OTP delivery preserves Vercel deployment protection: Vercel initiates both Wix calls.
import {createHmac,createCipheriv,createDecipheriv,randomBytes} from 'crypto';
import {createPreviewOtp} from './preview-otp.js';
import {createPersistedOtpResolver,createChallengeBoundMailer} from './native-otp-delivery.js';
import {signOtpHandoff,verifyOtpHandoff} from './otp-handoff-wire.js';
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {createNativeQuotaConsumer} from './native-quota-consumer.js';
import {createNativePortalOtpMailer} from './secure-auth-transport.js';
const aad=t=>Buffer.from(JSON.stringify(['v2-native-otp-sealed-v1',t.revision,t.origin,t.email,t.challengeId,t.expiresAt]));
const keyFor=secret=>{if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))throw Error('OTP_SEAL_KEY_REQUIRED');return createHmac('sha256',Buffer.from(secret,'hex')).update('native-qa-otp-seal-v1').digest()};
function seal(key,t,code){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad(t));return Buffer.concat([iv,c.update(code,'utf8'),c.final(),c.getAuthTag()]).toString('hex')}
function unseal(key,t){const b=Buffer.from(t.sealed,'hex'),d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAAD(aad(t));d.setAuthTag(b.subarray(18));return Buffer.concat([d.update(b.subarray(12,18)),d.final()]).toString('utf8')}
export function createOtpHandoffCore({store,crypto,recipient,clock=Date.now,revision,origin,bridgeKey,parentSecret,consumePermit,send,requireAuthority}={}){
 if(![consumePermit,send,requireAuthority].every(f=>typeof f==='function'))throw Error('OTP_HANDOFF_CONFIGURATION_REQUIRED');
 const sealKey=keyFor(parentSecret),resolve=createPersistedOtpResolver({store,crypto,clock});
 return Object.freeze({async prepare(){
  await requireAuthority();
  let ticket=null;
  const otp=createPreviewOtp({store,crypto,recipient,clock:{now:clock},accountType:'student-email-proof-v2',mailer:{async sendParentCode(email,code,ttl,challengeId){
   const proof=await resolve({email,code,challengeId});if(!proof?.verified||ttl!==300000)throw Error('OTP_HANDOFF_DENIED');
   const t={revision,origin,email,challengeId,expiresAt:Math.min(clock()+30000,proof.expiresAt)};
   ticket=signOtpHandoff(bridgeKey,{...t,sealed:seal(sealKey,t,code)});
  }}});
  const result=await otp.requestCode();
  // Never expose the OTP engine's internal pseudo-delivery result as actual delivery.
  return result.ok&&ticket?{ok:true,status:'HANDOFF_READY',ticket}:{ok:false,status:result.status};
 },async deliver({ticket,permit}={}){
  await requireAuthority();
  if(!verifyOtpHandoff({key:bridgeKey,ticket,revision,origin,email:recipient,now:clock()}))throw Error('OTP_HANDOFF_DENIED');
  if(!permit||permit.recipient!==recipient||permit.challengeId!==ticket.challengeId||permit.expiresAt>ticket.expiresAt)throw Error('OTP_HANDOFF_DENIED');
  const code=unseal(sealKey,ticket);
  const mailer=createChallengeBoundMailer({recipient,resolvePersistedChallenge:resolve,requestPermit:async()=>permit,consumePermit,send,requireAuthority});
  await mailer.sendParentCode(recipient,code,300000,ticket.challengeId);
  return {ok:true,status:'CODE_SENT'};
 }});
}
export async function createNativeOtpHandoff({runtime,store,crypto,recipient,revision,origin,getSecretValue}={}){
 const {profile,clock}=requireQaRuntime(runtime);if(profile!==nativeQaProfile)throw Error('NATIVE_QA_NAMESPACE_REQUIRED');
 const get=async n=>(await getSecretValue(n))?.value;
 const [bridgeKey,parentSecret,sender,apiKey]=await Promise.all(['V2_REVIEW_BRIDGE_KEY',profile.parentSecret,'PARENT_PREVIEW_VERIFIED_SENDER','RESEND_API_KEY'].map(get));
 const resolve=createPersistedOtpResolver({store,crypto,clock}),consumer=createNativeQuotaConsumer({runtime,revision,origin,getSecretValue,resolvePersistedChallenge:resolve});
 const mailer=createNativePortalOtpMailer({runtime,recipient,sender,apiKey});
 return createOtpHandoffCore({store,crypto,recipient,revision,origin,clock,bridgeKey,parentSecret,consumePermit:consumer.consume,send:mailer.sendParentCode,requireAuthority:requireLiveAuthority});
}
