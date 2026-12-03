// Native, server-only provider preparation. No endpoint mounts and no live authority.
import {createNativeChallengeMailer} from './native-otp-delivery.js';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {createNativePortalOtpMailer,createNativeParentCrypto,validPreviewEmail} from './secure-auth-transport.js';
import {createNativeStudentAuthCrypto} from './student-auth-crypto.js';
import {createNativeOneOffSandboxTransport} from './hitpay-one-off.js';
export async function prepareNativeProviders({runtime,getSecretValue,selectRecipient,reserveEmail,resolveApprovedReviewOrigin,resolveRequestId,otpDelivery}={}){
 const {profile}=requireQaRuntime(runtime);
 if(typeof getSecretValue!=='function'||typeof selectRecipient!=='function'||typeof reserveEmail!=='function'||typeof resolveApprovedReviewOrigin!=='function')throw Error('NATIVE_PROVIDER_ADMISSION_REQUIRED');
 const get=async name=>{const s=(await getSecretValue(name))?.value;if(typeof s!=='string'||!s.trim())throw Error('PROVIDER_SECRET_REQUIRED:'+name);return s};
 // Separate server-side keys, never substituted for one another.
 const [parentSecret,studentSecret,apiKey,sender,hitpayKey,webhookSalt]=await Promise.all([profile.parentSecret,profile.studentSecret,'RESEND_API_KEY','PARENT_PREVIEW_VERIFIED_SENDER','HITPAY_SANDBOX_API_KEY','HITPAY_SANDBOX_WEBHOOK_SALT'].map(get));
 const parentCrypto=createNativeParentCrypto({runtime,secret:parentSecret}),studentCrypto=createNativeStudentAuthCrypto({runtime,secret:studentSecret});
 if(parentSecret.toLowerCase()===studentSecret.toLowerCase()||!validPreviewEmail(sender)||sender==='onboarding@resend.dev'||!/^[!-~]+$/.test(apiKey)||!/^[!-~]+$/.test(hitpayKey))throw Error('NATIVE_PROVIDER_CONFIGURATION_REQUIRED');
 const review=await resolveApprovedReviewOrigin();
 if(review?.protected!==true||typeof review.origin!=='string')throw Error('PROTECTED_REVIEW_REQUIRED');
 const checkout=createNativeOneOffSandboxTransport({runtime,apiKey:hitpayKey,approvedOrigin:review.origin,returnUrl:review.origin+'/parent/payment-return',resolveRequestId});
 const safeCheckout=profile.id==='legacy-fixture'?checkout:Object.freeze({async create(){throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')},async lookup(){throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}});
 return Object.freeze({parentCrypto,studentCrypto,checkout:safeCheckout,async mailerFor(userRequest,email,action){
  // Exact existing policy: explicit request, verified recipient admission and durable budget before delivery.
  if(action!=='otp/request'||!validPreviewEmail(email)||await selectRecipient(userRequest,email,action)!==true)throw Error('EMAIL_ADMISSION_DENIED');
  if(profile.id!=='legacy-fixture'){
   if(!otpDelivery||typeof otpDelivery.requestPermit!=='function')throw Error('EMAIL_ADMISSION_DENIED');
   return createNativeChallengeMailer({runtime,recipient:email,origin:review.origin,revision:otpDelivery.revision,crypto:parentCrypto,otpStore:otpDelivery.otpStore,requestPermit:input=>otpDelivery.requestPermit(userRequest,input),getSecretValue,sender,apiKey});
  }
  if(await reserveEmail(userRequest,email)!==true)throw Error('EMAIL_ADMISSION_DENIED');
  return createNativePortalOtpMailer({runtime,recipient:email,sender,apiKey});
 },async verifyInboxWith(callback){if(typeof callback!=='function')throw Error('INBOX_VERIFIER_REQUIRED');return callback(webhookSalt)}});
}
