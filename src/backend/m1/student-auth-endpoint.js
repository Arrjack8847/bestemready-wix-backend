import {readParallelConfig} from './parallel-config.js';
import {createSandboxDepositRequest} from "./parent-deposit.js";
// Development student authentication only. Existing preview identity and CMS records are reused.
import {fetch} from 'wix-fetch';
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {response} from 'wix-http-functions';
import {createWixStore} from './parent-auth/wix-store.js';
import {createAuthCrypto,createPortalOtpMailer,validPreviewEmail} from './parent-auth/secure-auth-transport.js';
import {createStudentAuthCrypto} from './student-auth/crypto.js';
import {createStudentContext} from './student-auth/session-context.js';
import {reserveIntegratedEmail} from './parent-auth/preview-email-budget.js';
import {createNicknameIdentity} from './student-nickname-auth.js';
import {registerStudent} from './student-registration.js';
import {createStudentRateLimit} from './student-auth/rate-limit.js';
import {dispatchStudentAuth} from './student-auth-core.js';
import {validateParentEmailSubmission} from './parent-email-submission.js';
import {requestParentOtp} from './parent-otp-request.js';
import {dispatchParentConsent} from './parent-consent.js';
import {dispatchPendingRegistration} from './pending-registration.js';
import {dispatchParentCheckout,createSandboxMembershipRequest,createSandboxCheckoutSearch} from './parent-membership-checkout.js';
import {createSandboxPaymentLookup} from './parent-payment-verification.js';
import {sendInitialReceiptEmail} from './initial-receipt-email.js';
const getSecretValue=elevate(secrets.getSecretValue);
const origins=new Set(['http://localhost:8000','http://127.0.0.1:8000','http://localhost:5173','http://127.0.0.1:5173','https://turbo-acorn-4jv4xq747rpgc7xqj-8000.app.github.dev']);
const header=(request,name)=>{const values=Object.entries(request.headers||{}).filter(([k])=>k.toLowerCase()===name).map(([,v])=>v);return values.length===1&&typeof values[0]==='string'?values[0]:'';};
const cors=origin=>origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, X-BSR-Student-Proof','Vary':'Origin'}:{};
const reply=(origin,status,body)=>response({status,headers:{...cors(origin),'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(body)});
const request=(url,options)=>fetch(url,{method:options.method,headers:options.headers,...(options.body===undefined?{}:{body:options.body}),redirect:'error',timeout:10000});
const secret=async(name)=>{const r=await getSecretValue(name);if(typeof r?.value!=='string'||!r.value.trim())throw Error('CONFIGURATION_REQUIRED');return r.value;};
export function studentAuthOptions(req){const origin=header(req,'origin');return reply(origin,origins.has(origin)?200:403,{ok:origins.has(origin)});}
export async function studentAuthPost(req){
 const origin=header(req,'origin');
 const bad=(http,status)=>reply(origin,http,{ok:false,status});
 if(!origins.has(origin))return bad(403,'SIGN_IN_REFUSED');
 if(!/^application\/json(?:\s*;|$)/i.test(header(req,'content-type')))return bad(400,'INVALID_INPUT');
 const length=header(req,'content-length');if(length&&(!/^\d+$/.test(length)||Number(length)>1024))return bad(413,'INVALID_INPUT');
 let input;
 try{const raw=await req.body.text();if(typeof raw!=='string'||raw.length>1024)return bad(413,'INVALID_INPUT');input=JSON.parse(raw);}catch{return bad(400,'INVALID_INPUT');}
 const authorization=header(req,'authorization'),proofToken=header(req,'x-bsr-student-proof');
 if(authorization&&!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))return bad(401,'SIGN_IN_REFUSED');
 try{
  if(await secret('M1_STUDENT_AUTH_ENABLED')!=='1')return bad(503,'CONFIGURATION_REQUIRED');
  if(input?.action==='parent-email-submit'){
   if(req.query?.rc!=='test-site'||authorization||proofToken)return bad(403,'SIGN_IN_REFUSED');
   const result=validateParentEmailSubmission(input);return reply(origin,result.http,result.body);
  }
  if(input?.action==='parent-otp-request'){
   if(req.query?.rc!=='test-site'||authorization||proofToken)return bad(403,'SIGN_IN_REFUSED');
   // Validate before reading configuration or contacting a provider.
   if(!validateParentEmailSubmission({...input,action:'parent-email-submit'}).body.ok)return bad(400,'INVALID_INPUT');
   const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',PARENT_PREVIEW_OPEN_EMAIL:'1',...await readParallelConfig(secret,{WIX_DEV_DATA_API_KEY:'DEV_DATA_API_KEY',PARENT_AUTH_SECRET:'PARENT_AUTH_SECRET',RESEND_API_KEY:'BESTEMREADY_WixV2',PARENT_PREVIEW_VERIFIED_SENDER:'PARENT_PREVIEW_VERIFIED_SENDER'})};
   const db=createWixStore(env,request),crypto=createAuthCrypto(env),clock={now:()=>Date.now()};
   const result=await requestParentOtp({input,store:db,crypto,clock,mailerFor:email=>createPortalOtpMailer(env,email,request)});
   return reply(origin,result.http,result.body);
  }
  if(['parent-otp-verify','parent-consent','parent-onboarding-logout'].includes(input?.action)){
   if(req.query?.rc!=='test-site'||proofToken)return bad(403,'SIGN_IN_REFUSED');
   const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',...await readParallelConfig(secret,{WIX_DEV_DATA_API_KEY:'DEV_DATA_API_KEY',PARENT_AUTH_SECRET:'PARENT_AUTH_SECRET'})};
   const db=createWixStore(env,request),crypto=createAuthCrypto(env),clock={now:()=>Date.now()};
   const result=await dispatchParentConsent({input,token:authorization.slice(7),db,crypto,clock});
   return reply(origin,result.http,result.body);
  }
  if(['parent-registration-save','parent-registration-status','parent-registration-resume'].includes(input?.action)){
   if(req.query?.rc!=='test-site'||proofToken)return bad(403,'SIGN_IN_REFUSED');
   const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',...await readParallelConfig(secret,{WIX_DEV_DATA_API_KEY:'DEV_DATA_API_KEY',PARENT_AUTH_SECRET:'PARENT_AUTH_SECRET'})};
   const db=createWixStore(env,request),crypto=createAuthCrypto(env),clock={now:()=>Date.now()};
   const result=await dispatchPendingRegistration({input,token:authorization.slice(7),db,crypto,clock});
   return reply(origin,result.http,result.body);
  }
  if(['parent-registration-checkout','parent-checkout-create','parent-checkout-status','parent-payment-verify','parent-student-details','parent-student-recover','parent-nickname-check','parent-student-enroll','parent-renewal-status','parent-renewal-create','parent-renewal-verify','parent-membership-history','parent-booking-availability','parent-booking-create','parent-booking-upcoming','parent-booking-cancel','parent-booking-reschedule','parent-waitlist-view','parent-waitlist-join','parent-waitlist-accept','parent-waitlist-decline','parent-booking-history','parent-deposit-status','parent-deposit-create','parent-deposit-verify','parent-pin-recovery-status','parent-pin-recovery-reset'].includes(input?.action)){
   if(req.query?.rc!=='test-site'||proofToken)return bad(403,'SIGN_IN_REFUSED');
   const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',...await readParallelConfig(secret,{WIX_DEV_DATA_API_KEY:'DEV_DATA_API_KEY',PARENT_AUTH_SECRET:'PARENT_AUTH_SECRET'})};
   const db=createWixStore(env,request),crypto=createAuthCrypto(env),clock={now:()=>Date.now()};
   const result=await dispatchParentCheckout({input,token:authorization.slice(7),db,crypto,clock,receiptEmailFor:args=>sendInitialReceiptEmail({...args,db,crypto,clock,request,configFor:async()=>readParallelConfig(secret,{enabled:'M1_RECEIPT_EMAIL_ENABLED',recipient:'RESEND_TEST_RECIPIENT',sender:'PARENT_PREVIEW_VERIFIED_SENDER',apiKey:'BESTEMREADY_WixV2'})}),depositProviderFor:async()=>createSandboxDepositRequest({apiKey:await secret('HITPAY_SANDBOX_API_KEY'),request}),providerFor:async()=>createSandboxMembershipRequest({apiKey:await secret('HITPAY_SANDBOX_API_KEY'),request}),recoverySearchFor:async()=>createSandboxCheckoutSearch({apiKey:await secret('HITPAY_SANDBOX_API_KEY'),request}),lookupFor:async()=>createSandboxPaymentLookup({...await readParallelConfig(secret,{apiKey:'HITPAY_SANDBOX_API_KEY',merchant:'HITPAY_BUSINESS_ID'}),request}),studentCryptoFor:async()=>createStudentAuthCrypto({...env,STUDENT_AUTH_SECRET:await secret('STUDENT_AUTH_SECRET')})});
   return reply(origin,result.http,result.body);
  }
  if(['register','nickname-login','nickname-status','nickname-logout','nickname-dashboard-read','nickname-progress-read','nickname-course-select','nickname-progress-save','nickname-quiz-start','nickname-quiz-submit','nickname-membership-status','nickname-membership-history','nickname-booking-availability','nickname-booking-upcoming','nickname-booking-history','nickname-booking-create','nickname-booking-cancel','nickname-booking-reschedule','nickname-waitlist-view','nickname-waitlist-join','nickname-waitlist-accept','nickname-waitlist-decline','nickname-classroom-join','nickname-checkin-redeem','nickname-checkin-status','nickname-checkin-manual-claim','nickname-learning-status','nickname-learning-start','nickname-level-progress','nickname-lab-overview','nickname-project-access','nickname-final-status','nickname-final-start','nickname-final-submit','nickname-practical-status','nickname-practical-submit','nickname-academic-summary','nickname-performance','nickname-recommendations','nickname-xp','nickname-badges','nickname-ranking-status','nickname-ranking-opt-in','nickname-rankings','nickname-streak','nickname-challenges','nickname-level-rewards','nickname-certificates','nickname-academic-notices','nickname-notification-centre','nickname-notification-read','nickname-notification-read-all','nickname-notification-preference'].includes(input?.action)){
   // S1 does not require Resend or a parent proof. Only the deployed QA candidate is intended for use.
   if(req.query?.rc!=='test-site')return bad(403,'SIGN_IN_REFUSED');
   const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',...await readParallelConfig(secret,{WIX_DEV_DATA_API_KEY:'DEV_DATA_API_KEY',STUDENT_AUTH_SECRET:'STUDENT_AUTH_SECRET'})};
   const db=createWixStore(env,request),crypto=createStudentAuthCrypto(env),clock={now:()=>Date.now()};
   const rate=createStudentRateLimit({db,crypto,clock});
   const result=input.action==='register'?await registerStudent({input,db,crypto,clock,rate}):await createNicknameIdentity({db,crypto,clock,rate,membershipCryptoFor:async()=>createAuthCrypto({...env,PARENT_AUTH_SECRET:await secret('PARENT_AUTH_SECRET')})}).dispatch(input,authorization.slice(7));
   return reply(origin,result.http,result.body);
  }
  const names=['WIX_DEV_DATA_API_KEY','PARENT_AUTH_SECRET','STUDENT_AUTH_SECRET','RESEND_API_KEY','PARENT_PREVIEW_VERIFIED_SENDER'];
  // Reuse the actual Wix vault names; preserve independent identity keys.
  const vaultNames={WIX_DEV_DATA_API_KEY:'DEV_DATA_API_KEY',RESEND_API_KEY:'BESTEMREADY_WixV2'};
  const values=await Promise.all(names.map(name=>secret(vaultNames[name]||name)));
  // Compatibility parameters for the reused, preview-only identity implementation.
  const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',PARENT_PREVIEW_OPEN_EMAIL:'1',...Object.fromEntries(names.map((n,i)=>[n,values[i]]))};
  if(!validPreviewEmail(env.PARENT_PREVIEW_VERIFIED_SENDER)||env.PARENT_PREVIEW_VERIFIED_SENDER==='onboarding@resend.dev')return bad(503,'CONFIGURATION_REQUIRED');
  const db=createWixStore(env,request),auth=createAuthCrypto(env),clock={now:()=>Date.now()},emails=[];
  const context=createStudentContext({db,auth,crypto:createStudentAuthCrypto(env),clock,emails,mailerFor:email=>createPortalOtpMailer(env,email,request),open:true});
  const result=await dispatchStudentAuth({input,proofToken,studentToken:authorization.slice(7),context,db,emails,openEmail:true,validEmail:validPreviewEmail,reserveEmail:email=>reserveIntegratedEmail({store:db,crypto:auth,clock,email})});
  return reply(origin,result.http,result.body);
 }catch{return bad(503,'CONFIGURATION_REQUIRED');}
}
