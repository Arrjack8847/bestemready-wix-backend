import {readParallelConfig} from "./parallel-config.js";
import {sandboxCheckoutUrl,sandboxCheckoutUrlFinding} from "./parent-membership-checkout.js";
import {validateEnrollmentPayment,createSandboxPaymentLookup,enrollmentMerchantConfirmed,terminalUnpaidHistory} from "./parent-payment-verification.js";
import {createQaAdminAuth} from "./qa-admin-auth.js";
import {adminReport} from "./admin-reports.js";
import {adminActivity} from "./admin-activity.js";
import {adminPinRecovery} from "./pin-recovery.js";
import {adminExtendLearning} from "./admin-extend-learning.js";
import {adminManualBooking} from "./admin-manual-booking.js";
import {adminRefundExecute,createSandboxRefundProvider} from "./admin-refund-execution.js";
import {adminDepositReview} from "./admin-deposit-review.js";
import {adminPayments} from "./admin-payments.js";
import {adminCentreAnalytics} from "./admin-centre-analytics.js";
import {adminEquipment} from "./admin-equipment.js";
import {adminInstructors} from "./admin-instructors.js";
import {adminCentreClosures} from "./admin-centre-closures.js";
import {adminCentreCapacity} from "./admin-centre-capacity.js";
import {adminCentreHours} from "./admin-centre-hours.js";
import {adminAcademicNotices} from "./academic-notices.js";
import {adminCertificates} from "./digital-certificates.js";
import {adminLevelRewards} from "./level-rewards.js";
import {adminChallenges} from "./learning-challenges.js";
import {adminStreak} from "./learning-streak.js";
import {adminRanking} from "./student-rankings.js";
import {adminBadges} from "./achievement-badges.js";
import {adminXP} from "./experience-points.js";
import {dispatchCurriculum} from "./curriculum-management.js";
import {adminRecommendations} from "./learning-recommendations.js";
import {adminAnalytics} from "./performance-analytics.js";
import {dispatchAdminPractical} from "./practical-assessment.js";
import {dispatchAdminFinal} from "./final-assessment.js";
import {dispatchAdminLearning} from "./learning-session.js";
import {dispatchAdminCheckins} from "./admin-checkins.js";
import {dispatchAdminClassroom} from "./admin-classroom.js";
import {dispatchAdminAttendance} from "./admin-attendance.js";
import {dispatchAdminBookings} from "./admin-bookings.js";
import {dispatchAdminMemberships} from "./admin-memberships.js";
import {fetch} from 'wix-fetch';
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {response} from 'wix-http-functions';
import {createWixStore} from './parent-auth/wix-store.js';
import {resolveOverviewStaff,readAdminOverview} from './admin-overview.js';
import {dispatchAdminStudents} from './admin-students.js';
import {createAuthCrypto} from './parent-auth/secure-auth-transport.js';
const getSecret=elevate(secrets.getSecretValue);
const secret=async n=>{const r=await getSecret(n);if(typeof r?.value!=='string'||!r.value.trim())throw Error('CONFIGURATION_REQUIRED');return r.value;};
const header=(req,name)=>{const v=Object.entries(req.headers||{}).filter(([k])=>k.toLowerCase()===name).map(([,v])=>v);return v.length===1&&typeof v[0]==='string'?v[0]:'';};
const reply=(status,body)=>response({status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(body)});
export async function adminOverviewPost(req){
 const key=header(req,'x-stem-combined-staff'),token=header(req,'x-bsr-admin-session');
 if(req.query?.rc!=='test-site'||header(req,'origin')||header(req,'authorization')||header(req,'x-bsr-student-proof')||(key&&token)||(key&&!/^[a-f0-9]{64}$/.test(key))||(token&&!/^[A-Za-z0-9_-]{43}$/.test(token)))return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
 let stage="REQUEST_BODY";
 try{
  const raw=await req.body.text();if(typeof raw!=='string'||raw.length>4096)return reply(400,{ok:false,status:'INVALID_INPUT'});
  let input;try{input=JSON.parse(raw);}catch{return reply(400,{ok:false,status:'INVALID_INPUT'});}
  if(raw.length>1024&&input?.action!=='curriculum-save')return reply(400,{ok:false,status:'INVALID_INPUT'});
  const login=input?.action==='admin-login',logout=input?.action==='admin-logout';
  if(login?(key||token||Object.keys(input).length!==3||!Object.hasOwn(input,'username')||!Object.hasOwn(input,'password')):logout?(key||!token||Object.keys(input).length!==1):(!key&&!token))return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
  stage='DATA_CONFIGURATION';
  const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',WIX_DEV_DATA_API_KEY:await secret('DEV_DATA_API_KEY')};
  const request=(url,o)=>fetch(url,{method:o.method,headers:o.headers,...(o.body===undefined?{}:{body:o.body}),redirect:'error',timeout:10000});
  stage='DATA_ADAPTER';
  const db=createWixStore(env,request),clock={now:()=>Date.now()};
  const qa=async()=>createQaAdminAuth({config:await secret('M1_QA_ADMIN_AUTH_V1'),db,clock});
  if(login){
   let auth;
   try{auth=await qa();}catch{return reply(503,{ok:false,status:'ADMIN_CONFIG_REQUIRED'});}
   try{
    const result=await auth.login(input.username,input.password);
    return reply(result.ok?200:result.status==='ADMIN_LOGIN_LIMIT'?429:403,result.ok||result.status==='ADMIN_LOGIN_LIMIT'?result:{ok:false,status:'ADMIN_CREDENTIALS_INVALID'});
   }catch(e){
    const message=e instanceof Error?e.message:'';
    const status=message==='ADMIN_SESSION_UNCONFIRMED'?'ADMIN_SESSION_UNCONFIRMED':/^(WIX_|INVALID_WIX_|RATE_|INVALID_RATE_)/.test(message)?'ADMIN_STORAGE_UNAVAILABLE':'ADMIN_AUTH_RUNTIME_UNAVAILABLE';
    console.warn('M1_QA_ADMIN_LOGIN_FAILURE',status);
    return reply(503,{ok:false,status});
   }
  }
  if(logout){const result=await (await qa()).logout(token);return reply(200,result);}
  const resolveStaff=async()=>token?await (await qa()).actor(token):resolveOverviewStaff({...await readParallelConfig(secret,{enabled:'COMBINED_STAFF_ENABLED',roster:'COMBINED_STAFF_ROSTER_JSON'}),key});
  stage='STAFF_SESSION';
  if(!await resolveStaff())return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
  if(input?.action==='hitpay-checkout-diagnostic'){
   if(Object.keys(input).length!==2||typeof input.reference!=='string'||!/^p5-[a-f0-9]{32}$/.test(input.reference))return reply(400,{ok:false,status:'INVALID_INPUT'});
   stage='CHECKOUT_DIAGNOSTIC_AUTH';
   const actor=await resolveStaff();if(!actor?.permissions.includes('finance:read'))return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
   stage='CHECKOUT_DIAGNOSTIC_PROVIDER';
   const result=await diagnoseSandboxCheckout({secret,request,reference:input.reference});
   stage='CHECKOUT_DIAGNOSTIC_SESSION_RECHECK';
   const fresh=await resolveStaff();if(!fresh||fresh.staffId!==actor.staffId||fresh.version!==actor.version)return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
   return reply(200,result);
  }
  // B2: explicitly invoked staff-only, read-only sandbox credential probe.
  if(input?.action==='hitpay-sandbox-probe'){
   if(Object.keys(input).length!==1)return reply(400,{ok:false,status:'INVALID_INPUT'});
   const result=await probeHitPaySandbox({secret,request});
   if(!await resolveStaff())return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
   return reply(200,result);
  }
  stage='ADMIN_OPERATION';
  const args={input,db,clock,resolveStaff,refundProviderFor:async()=>createSandboxRefundProvider({...await readParallelConfig(secret,{apiKey:'HITPAY_SANDBOX_API_KEY',merchant:'HITPAY_BUSINESS_ID'}),request}),membershipCryptoFor:async()=>createAuthCrypto({...env,PARENT_AUTH_SECRET:await secret('PARENT_AUTH_SECRET')})};
  const combined=input?.action==='admin-dashboard-read';
  if(combined&&Object.keys(input).length!==1)return reply(400,{ok:false,status:'INVALID_INPUT'});
  const result=combined?await readAdminOverview({db,clock,resolveStaff,includeDirectory:true}):input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===0?await readAdminOverview({db,clock,resolveStaff}):['memberships','membership-detail'].includes(input?.action)?await dispatchAdminMemberships(args):input?.action==='bookings'?await dispatchAdminBookings(args):['attendance','mark-attendance','check-out'].includes(input?.action)?await dispatchAdminAttendance(args):['classroom-status','classroom-open','classroom-issue','classroom-close','classroom-capacity'].includes(input?.action)?await dispatchAdminClassroom(args):['checkins','issue-checkin','revoke-checkin'].includes(input?.action)?await dispatchAdminCheckins(args):['learning-sessions','authorize-learning','end-learning'].includes(input?.action)?await dispatchAdminLearning(args):input?.action==='extend-learning'?await adminExtendLearning(args):['final-assessments','grade-final'].includes(input?.action)?await dispatchAdminFinal(args):['practical-assessments','grade-practical'].includes(input?.action)?await dispatchAdminPractical(args):input?.action==='student-performance'?await adminAnalytics(args):input?.action==='student-recommendations'?await adminRecommendations(args):['curriculum-list','curriculum-detail','curriculum-save','curriculum-discard'].includes(input?.action)?await dispatchCurriculum(args):input?.action==='student-xp'?await adminXP(args):input?.action==='student-badges'?await adminBadges(args):['ranking-approval','ranking-set-approval'].includes(input?.action)?await adminRanking(args):input?.action==='student-streak'?await adminStreak(args):input?.action==='student-challenges'?await adminChallenges(args):input?.action==='student-level-rewards'?await adminLevelRewards(args):input?.action==='student-certificates'?await adminCertificates(args):input?.action==='student-academic-notices'?await adminAcademicNotices(args):['centre-hours','centre-hours-save'].includes(input?.action)?await adminCentreHours(args):['centre-capacity','centre-capacity-save'].includes(input?.action)?await adminCentreCapacity(args):['centre-closures','centre-closure-save','centre-closure-remove'].includes(input?.action)?await adminCentreClosures(args):['instructors','instructor-save','instructor-assign','instructor-unassign'].includes(input?.action)?await adminInstructors(args):['equipment','equipment-save','equipment-assign','equipment-unassign'].includes(input?.action)?await adminEquipment(args):input?.action==='centre-analytics'?await adminCentreAnalytics(args):['payment-families','payment-family-detail'].includes(input?.action)?await adminPayments(args):['deposit-review','deposit-review-decide','refund-approve-held'].includes(input?.action)?await adminDepositReview(args):['refund-execute','refund-reconcile'].includes(input?.action)?await adminRefundExecute(args):['manual-booking-context','manual-booking-create','manual-booking-reschedule'].includes(input?.action)?await adminManualBooking(args):['pin-recovery-status','pin-recovery-approve'].includes(input?.action)?await adminPinRecovery(args):input?.action==='admin-activity'?await adminActivity(args):input?.action==='admin-report'?await adminReport(args):await dispatchAdminStudents(args);
  return reply(result.ok?200:result.status==='ADMIN_ACCESS_REQUIRED'?403:result.status==='INVALID_INPUT'?400:409,result);
 }catch(e){
  const known=['CONFIGURATION_REQUIRED','DEV_DATABASE_NOT_CONFIGURED','WIX_READ_FAILED','INVALID_WIX_RESPONSE','INVALID_RECORD_ID','INVALID_WIX_TIMESTAMP','WIX_INSERT_UNCONFIRMED','WIX_UPDATE_UNCONFIRMED'];
  const category=known.includes(e?.message)?e.message:e instanceof TypeError?'TYPE_ERROR':'UNCLASSIFIED';
  console.warn('M1_ADMIN_RUNTIME_FAILURE',stage,category);
  return reply(503,{ok:false,status:'ADMIN_OVERVIEW_UNAVAILABLE'});
 }
}

async function probeHitPaySandbox({secret,request}){
 const out=(credential,merchant,httpStatus)=>({ok:true,status:'HITPAY_SANDBOX_PROBE',credential,merchant,httpStatus});
 let apiKey,merchant;
 try{({apiKey,merchant}=await readParallelConfig(secret,{apiKey:'HITPAY_SANDBOX_API_KEY',merchant:'HITPAY_BUSINESS_ID'}));}catch{return out('CONFIGURATION_REQUIRED','UNCONFIRMED',null);}
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(merchant))return out('CONFIGURATION_REQUIRED','UNCONFIRMED',null);
 let r;
 try{r=await request('https://api.sandbox.hit-pay.com/v1/locations?perPage=1',{method:'GET',headers:{'X-BUSINESS-API-KEY':apiKey,'X-Requested-With':'XMLHttpRequest','Accept':'application/json','Content-Type':'application/x-www-form-urlencoded'},redirect:'error'});}catch{return out('TRANSPORT_UNAVAILABLE','UNCONFIRMED',null);}
 const http=Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:null;
 if(http===401||http===403)return out('ACCESS_REJECTED','UNCONFIRMED',http);
 if(http!==200||!r.ok)return out('HTTP_ERROR','UNCONFIRMED',http);
 try{
  const data=await r.json();
  if(!Array.isArray(data?.data)||data.data.length>1)return out('RESPONSE_UNCONFIRMED','UNCONFIRMED',http);
  if(!data.data.length)return out('ACCEPTED','UNCONFIRMED',http);
  const owner=data.data[0]?.business_id;
  if(typeof owner!=='string'||!owner)return out('ACCEPTED','UNCONFIRMED',http);
  return out('ACCEPTED',owner===merchant?'MATCH':'MISMATCH',http);
 }catch{return out('RESPONSE_UNCONFIRMED','UNCONFIRMED',http);}
}

async function diagnoseSandboxCheckout({secret,request,reference}){
 const out=(finding,httpStatus=null)=>({ok:true,status:'HITPAY_CHECKOUT_DIAGNOSTIC',finding,httpStatus});
 let key,merchant;
 try{({key,merchant}=await readParallelConfig(secret,{key:'HITPAY_SANDBOX_API_KEY',merchant:'HITPAY_BUSINESS_ID'}));}catch{return out('CONFIG_REQUIRED');}
 const headers={'X-BUSINESS-API-KEY':key,'X-Requested-With':'XMLHttpRequest','Accept':'application/json','Content-Type':'application/x-www-form-urlencoded'};
 const base='https://api.sandbox.hit-pay.com/v1/payment-requests';
 let r,rows,payload;
 try{r=await request(base+'?'+new URLSearchParams({search:reference,per_page:'100',current_page:'1'}).toString(),{method:'GET',headers,redirect:'error'});}catch{return out('SEARCH_TRANSPORT_ERROR');}
 const code=Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:null;
 if(!r.ok)return out('SEARCH_HTTP_ERROR',code);
 try{payload=await r.json();rows=Array.isArray(payload)?payload:payload?.data;}catch{return out('SEARCH_FORMAT_ERROR',code);}
 if(!Array.isArray(rows)||rows.some(x=>!x||typeof x!=='object'||typeof x.id!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/.test(x.id))||!(x.reference_number==null||typeof x.reference_number==='string')))return out('SEARCH_FORMAT_ERROR',code);
 if(rows.length>=100||payload.next_page_url||payload.links?.next||Number(payload.last_page??payload.meta?.last_page??1)>1||Number(payload.total??payload.meta?.total??rows.length)>rows.length)return out('SEARCH_INCOMPLETE',code);
 const matches=rows.filter(x=>x.reference_number===reference);
 if(matches.length===0)return out('NO_EXACT_MATCH',code);
 if(matches.length!==1)return out('MULTIPLE_MATCHES',code);
 const providerId=matches[0].id;let detail;
 try{r=await request(base+'/'+encodeURIComponent(providerId),{method:'GET',headers,redirect:'error'});}catch{return out('DETAIL_TRANSPORT_ERROR');}
 const detailCode=Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:null;
 if(!r.ok)return out('DETAIL_HTTP_ERROR',detailCode);
 try{detail=await r.json();}catch{return out('DETAIL_FORMAT_ERROR',detailCode);}
 if(detail?.id!==providerId||detail.reference_number!==reference||!/^360(?:\.0{1,2})?$/.test(String(detail.amount))||String(detail.currency).toUpperCase()!=='MYR')return out('DETAIL_MISMATCH',detailCode);
 let observation={merchant,provider:detail};
 if(!enrollmentMerchantConfirmed(observation)||(['expired','canceled'].includes(detail.status)&&detail.payments==null)){
  try{observation=await createSandboxPaymentLookup({apiKey:key,merchant,request})(providerId);}catch{return out('MERCHANT_UNCONFIRMED',detailCode);}
 }
 if(!enrollmentMerchantConfirmed(observation))return out('MERCHANT_UNCONFIRMED',detailCode);
 detail=observation.provider;
 if(detail?.id!==providerId||detail.reference_number!==reference||!/^360(?:\.0{1,2})?$/.test(String(detail.amount))||String(detail.currency).toUpperCase()!=='MYR')return out('DETAIL_MISMATCH',detailCode);
 if(['expired','failed','canceled','inactive'].includes(detail.status)){
  const terminal=detail.status.toUpperCase();
  const history=Array.isArray(detail.payments)&&detail.payments.length?'HISTORY_NONEMPTY':Array.isArray(detail.payments)||terminalUnpaidHistory(observation)?'UNPAID_CONFIRMED':'HISTORY_UNCONFIRMED';
  return out('CHECKOUT_'+terminal+'_'+history,detailCode);
 }
 if(!sandboxCheckoutUrl(detail.url)){const finding=sandboxCheckoutUrlFinding(detail.url);console.warn('M1_CHECKOUT_URL_FAILURE '+finding);return out('CHECKOUT_'+finding,detailCode);}
 if(detail.allow_repeated_payments!==false)return out('REPEAT_SETTING_UNCONFIRMED',detailCode);
 const v=validateEnrollmentPayment({reference,providerId},observation);
 return out(v.ok?'MATCH_COMPLETED':v.status==='PAYMENT_PENDING'?'MATCH_PENDING':'PAYMENT_EVIDENCE_UNCONFIRMED',detailCode);
}
