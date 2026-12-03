// Native, server-only provider preparation. No endpoint mounts and no live authority.
import {createNativeWixChallengeMailer} from './native-otp-delivery.js';
import {createPreviewOtp} from './preview-otp.js';
import {createWixEmailBudget} from './wix-email-budget.js';
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {createNativePortalOtpMailer,createNativeParentCrypto,validPreviewEmail} from './secure-auth-transport.js';
import {createNativeStudentAuthCrypto} from './student-auth-crypto.js';
import {createNativeOneOffSandboxTransport} from './hitpay-one-off.js';
export async function prepareNativeProviders({runtime,getSecretValue,selectRecipient,reserveEmail,resolveApprovedReviewOrigin,resolveRequestId,otpDelivery}={}){
 const {profile,clock}=requireQaRuntime(runtime);
 if(typeof getSecretValue!=='function'||typeof selectRecipient!=='function'||typeof reserveEmail!=='function'||typeof resolveApprovedReviewOrigin!=='function')throw Error('NATIVE_PROVIDER_ADMISSION_REQUIRED');
 const get=async name=>{const s=(await getSecretValue(name))?.value;if(typeof s!=='string'||!s.trim())throw Error('PROVIDER_SECRET_REQUIRED:'+name);return s};
 // Separate server-side keys, never substituted for one another.
 const [parentSecret,studentSecret,apiKey,sender,hitpayKey,webhookSalt]=await Promise.all([profile.parentSecret,profile.studentSecret,'RESEND_API_KEY','PARENT_PREVIEW_VERIFIED_SENDER','HITPAY_SANDBOX_API_KEY','HITPAY_SANDBOX_WEBHOOK_SALT'].map(get));
 const parentCrypto=createNativeParentCrypto({runtime,secret:parentSecret}),studentCrypto=createNativeStudentAuthCrypto({runtime,secret:studentSecret});
 if(parentSecret.toLowerCase()===studentSecret.toLowerCase()||!validPreviewEmail(sender)||sender==='onboarding@resend.dev'||!/^[!-~]+$/.test(apiKey)||!/^[!-~]+$/.test(hitpayKey))throw Error('NATIVE_PROVIDER_CONFIGURATION_REQUIRED');
 const review=await resolveApprovedReviewOrigin();
 if(review?.protected!==true||typeof review.origin!=='string')throw Error('PROTECTED_REVIEW_REQUIRED');
 // Do not construct an external redirect from a loopback review origin. Native checkout remains held until a verified public return and payment reconciliation are implemented.
 const safeCheckout=profile.id==='legacy-fixture'?createNativeOneOffSandboxTransport({runtime,apiKey:hitpayKey,approvedOrigin:review.origin,returnUrl:review.origin+'/parent/payment-return',resolveRequestId}):Object.freeze({async create(){throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')},async lookup(){throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}});
 return Object.freeze({parentCrypto,studentCrypto,checkout:safeCheckout,async otpFor(userRequest,rawEmail,action,otpStore){
  if(profile.id==='legacy-fixture'||!['otp/request','otp/verify'].includes(action)||typeof rawEmail!=='string'||!otpStore)return null;
  const email=rawEmail.trim().toLowerCase();
  if(!validPreviewEmail(email)||await selectRecipient(userRequest,email,action)!==true)return null;
  requireLiveAuthority(runtime);
  const sending=action==='otp/request',budget=createWixEmailBudget({runtime});
  if(sending&&!await budget.eligible(email))return null;
  const mailer=sending?createNativeWixChallengeMailer({runtime,recipient:email,crypto:parentCrypto,otpStore,sender,apiKey}):null;
  const otp=createPreviewOtp({store:otpStore,crypto:parentCrypto,clock:{now:clock},recipient:email,accountType:'student-email-proof-v2',mailer});
  return sending?Object.freeze({requestCode:otp.requestCode}):Object.freeze({verifyCode:otp.verifyCode});
 },async mailerFor(userRequest,email,action){
  // Exact existing policy: explicit request, verified recipient admission and durable budget before delivery.
  if(action!=='otp/request'||!validPreviewEmail(email)||await selectRecipient(userRequest,email,action)!==true)throw Error('EMAIL_ADMISSION_DENIED');
  if(profile.id!=='legacy-fixture'){
   if(!otpDelivery?.otpStore)throw Error('EMAIL_ADMISSION_DENIED');
   return createNativeWixChallengeMailer({runtime,recipient:email,crypto:parentCrypto,otpStore:otpDelivery.otpStore,sender,apiKey});
  }
  if(await reserveEmail(userRequest,email)!==true)throw Error('EMAIL_ADMISSION_DENIED');
  return createNativePortalOtpMailer({runtime,recipient:email,sender,apiKey});
 },async verifyInboxWith(callback){if(typeof callback!=='function')throw Error('INBOX_VERIFIER_REQUIRED');return callback(webhookSalt)}});
}
