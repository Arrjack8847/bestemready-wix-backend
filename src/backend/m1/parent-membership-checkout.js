import {parentPinRecovery} from "./pin-recovery.js";
import {dispatchParentDeposit} from "./parent-deposit.js";
import {readBookingHistory,processBookingReminders} from "./booking/booking-notices.js";
import {dispatchWaitlist,advanceWaitlist} from "./booking/waitlist.js";
import {rescheduleParentBooking} from "./booking/reschedule-booking.js";
import {cancelParentBooking} from "./booking/cancel-booking.js";
import {readUpcomingBookings} from "./booking/upcoming-bookings.js";
import {createParentBooking} from "./booking/create-booking.js";
import {readBookingAvailability} from "./booking-availability.js";
import {readMembershipHistory} from "./membership-status.js";
// P5-P6 initial enrollment only; no student membership activation or recurring mandate.
import {dispatchMembershipRenewal} from "./membership-renewal.js";
import {enrollPaidNickname,checkPaidNickname} from "./paid-nickname-enrollment.js";
import {savePaidStudentDetails,recoverPaidStudentDetails} from "./paid-student-details.js";
import {validateEnrollmentPayment,terminalUnpaidHistory} from './parent-payment-verification.js';
import {createPreviewSessionAccess} from "./parent-auth/preview-otp.js";
import {NOTICE_VERSION} from "./parent-auth/family-preview.js";
import {dispatchPendingRegistration} from "./pending-registration.js";
export const CHECKOUT_TERMS="preview-initial-membership-v1";
const C="SandboxBillingState",scope="m1-p5-parent-enrollment-v1";
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const epoch=x=>Date.parse(typeof x==="string"?x:x?.$date);
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
// Validate the documented sandbox checkout origin and path without relying
// on the browser URL constructor in the Wix backend runtime.
export function sandboxCheckoutUrl(value){
 if(typeof value!=="string"||value.length>2048)return false;
 return /^https:\/\/(?:secure)?checkout\.sandbox\.hit-pay\.com\/payment-request\/(?:@?[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?(?:\?[A-Za-z0-9_~.%=&+-]+)?$/.test(value);
}
export function sandboxCheckoutUrlFinding(value){
 if(value==null)return "URL_MISSING";
 if(typeof value!=="string")return "URL_NOT_STRING";
 if(!value.length)return "URL_EMPTY";
 if(value.length>2048)return "URL_TOO_LONG";
 if(!value.startsWith("https://"))return "URL_SCHEME_UNEXPECTED";
 if(value.startsWith("https://securecheckout.hit-pay.com/")||value.startsWith("https://checkout.hit-pay.com/"))return "URL_LIVE_ORIGIN_REFUSED";
 const prefixes=["https://securecheckout.sandbox.hit-pay.com/","https://checkout.sandbox.hit-pay.com/"];
 if(!prefixes.some(prefix=>value.startsWith(prefix)))return "URL_SANDBOX_ORIGIN_UNCONFIRMED";
 if(!prefixes.some(prefix=>value.startsWith(prefix+"payment-request/")))return "URL_PATH_UNEXPECTED";
 return sandboxCheckoutUrl(value)?"URL_ACCEPTED":"URL_PATH_FORMAT_UNCONFIRMED";
}
export function createSandboxMembershipRequest({apiKey,request}){
 if(typeof apiKey!=="string"||!apiKey.trim())throw Error("SANDBOX_CONFIG_REQUIRED");
 return async reference=>{
  if(!/^(p5|m4)-[a-f0-9]{32}$/.test(reference))throw Error("INVALID_REFERENCE");
  // Explicit sandbox endpoint, fixed amount, no customer PII or real payment credentials.
  // Use the provider guide form encoding. Webhooks are configured separately; authenticated GET remains the payment authority.
  const r=await request("https://api.sandbox.hit-pay.com/v1/payment-requests",{method:"POST",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest","Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:new URLSearchParams({amount:"360.00",currency:"MYR",purpose:reference.startsWith("m4-")?"BE STEM READY membership renewal sandbox":"BE STEM READY initial membership sandbox",reference_number:reference,allow_repeated_payments:"false",send_email:"false",send_sms:"false",expires_after:"30 mins"}).toString(),redirect:"error"});
  if(!r.ok)throw Error("PROVIDER_UNCONFIRMED");
  const p=await r.json();
  if(!id(p?.id)||!sandboxCheckoutUrl(p.url)||p.reference_number!==reference||String(p.currency).toUpperCase()!=="MYR"||!/^360(?:\.0{1,2})?$/.test(String(p.amount))||p.status!=="pending")throw Error("PROVIDER_UNCONFIRMED");
  return {providerId:p.id,checkoutUrl:p.url};
 };
}
// B4: read-only exact-reference discovery. The list response is not payment evidence.
export function createSandboxCheckoutSearch({apiKey,request}){
 if(typeof apiKey!=="string"||!apiKey.trim())throw Error("SANDBOX_CONFIG_REQUIRED");
 return async reference=>{
  if(!/^(?:(?:p5|m4)-[a-f0-9]{32}|deposit-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(reference))throw Error("INVALID_REFERENCE");
  const query=new URLSearchParams({search:reference,per_page:"100",current_page:"1"});
  const r=await request("https://api.sandbox.hit-pay.com/v1/payment-requests?"+query.toString(),{method:"GET",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest","Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},redirect:"error"});
  if(!r.ok)throw Error("SEARCH_UNCONFIRMED");
  const payload=await r.json(),rows=Array.isArray(payload)?payload:payload?.data;
  if(!Array.isArray(rows)||rows.length>=100||rows.some(row=>!row||!(row.reference_number==null||typeof row.reference_number==="string")||!id(row.id)))throw Error("SEARCH_UNCONFIRMED");
  // Never infer absence from a partial or unrecognized page.
  if(!Array.isArray(payload)&&(payload.next_page_url||payload.links?.next||Number(payload.last_page??payload.meta?.last_page??1)>1||Number(payload.total??payload.meta?.total??rows.length)>rows.length))throw Error("SEARCH_UNCONFIRMED");
  const matches=rows.filter(row=>row.reference_number===reference);
  if(matches.length!==1)return null;
  return matches[0].id;
 };
}
// PAY5.2: immutable sandbox receipt from the verified enrollment and authenticated provider evidence.
export function initialPaymentReceipt(record,observation){
 const e=validateEnrollmentPayment(record,observation);
 if(!e.ok||record.status!=="verified"||record.paymentId!==e.paymentId||!/^p5-[a-f0-9]{32}$/.test(record.reference)||!Number.isSafeInteger(record.verifiedAt)||record.verifiedAt<0)throw Error("RECEIPT_EVIDENCE_REQUIRED");
 const payment=observation.provider.payments[0];
 const method=typeof payment.payment_type==="string"&&/^[a-zA-Z0-9_-]{1,64}$/.test(payment.payment_type)?payment.payment_type:null;
 // Provider may omit a timezone. Preserve its reported timestamp without inventing one.
 const reported=typeof payment.created_at==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?$/.test(payment.created_at)&&Number.isFinite(Date.parse(payment.created_at))?payment.created_at:null;
 return {schema:"bsr-initial-receipt-v1",receiptNumber:"BSR-SBX-"+record.reference.slice(3).toUpperCase(),environment:"sandbox",description:"Initial Robotics membership",amountMinor:36000,currency:"MYR",status:"paid",reference:record.reference,providerId:record.providerId,paymentId:record.paymentId,paymentMethod:method,providerReportedCreatedAt:reported,verifiedAt:record.verifiedAt};
}
// Keep storage failures distinct from parent authentication failures. No raw errors or IDs leave Wix.
async function saveRegistrationDetails(args){
 try{return await savePaidStudentDetails(args);}
 catch{return reply(503,"STUDENT_DETAILS_STORAGE_UNCONFIRMED");}
}
export async function dispatchParentCheckout({input,token="",db,crypto,clock,providerFor,lookupFor,recoverySearchFor,studentCryptoFor,depositProviderFor,receiptEmailFor}){
 try{
  const availability=input?.action==="parent-booking-availability";
  const booking=input?.action==="parent-booking-create";
  const cancellation=input?.action==="parent-booking-cancel";
  const reschedule=input?.action==="parent-booking-reschedule";
  const waitlist=["parent-waitlist-view","parent-waitlist-join","parent-waitlist-accept","parent-waitlist-decline"].includes(input?.action);
  const upcoming=input?.action==="parent-booking-upcoming";
  const bookingHistory=input?.action==="parent-booking-history";
  const deposit=["parent-deposit-status","parent-deposit-create","parent-deposit-verify"].includes(input?.action);
  const recovery=["parent-pin-recovery-status","parent-pin-recovery-reset"].includes(input?.action);
  const history=recovery||deposit||input?.action==="parent-membership-history"||availability||booking||upcoming||cancellation||reschedule||waitlist||bookingHistory;
  if(history&&!recovery&&!booking&&!cancellation&&!reschedule&&!waitlist&&!exact(input,["action"]))return reply(400,"INVALID_INPUT");
  const renewal=["parent-renewal-status","parent-renewal-create","parent-renewal-verify"].includes(input?.action);
  const combined=input?.action==="parent-registration-checkout";
  if(combined&&!exact(input,["action","name","birthDate","guardianConsent","noticeVersion","termsVersion"]))return reply(400,"INVALID_INPUT");
  let registration=null;
  if(combined){
   // Do not create a draft for a previously paid or unresolved legacy checkout.
   const pre=await createPreviewSessionAccess({store:db,crypto,clock,accountType:"parent-test"}).resolveIdentity(token);
   if(!pre)return reply(401,"NOT_AUTHORIZED");
   const owner="qa-j2-"+pre.accountId,existing=await db.get(C,"p5-"+crypto.identityDigest(scope,owner));
   if(existing){
    const v=JSON.parse(existing.stateJson);
    if(existing.environment!=="sandbox-qa"||v.scope!==scope||v.parentId!==owner)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
    if(!v.registrationDigest&&(v.status==="verified"||!v.terminalProof))return reply(409,"LEGACY_CHECKOUT_REQUIRES_RECOVERY");
   }
   const saved=await dispatchPendingRegistration({input:{...input,action:"parent-registration-save"},token,db,crypto,clock});
   if(!saved.body.ok)return saved;
   registration=saved.body.registration;
  }
  const details=input?.action==="parent-student-details";
  const enrollment=input?.action==="parent-student-enroll";
  const recoveringStudent=input?.action==="parent-student-recover";
  const checkingNickname=input?.action==="parent-nickname-check";
  const verifying=input?.action==="parent-payment-verify"||details||enrollment||recoveringStudent||checkingNickname;
  const statusOnly=input?.action==="parent-checkout-status"||verifying;
  if(!history&&!renewal&&!combined&&(checkingNickname?!exact(input,["action","nickname"]):enrollment?!exact(input,["action","nickname","pin","confirmPin"]):details?!exact(input,["action","name","birthYear"]):statusOnly?!exact(input,["action"]):input?.action!=="parent-checkout-create"||!exact(input,["action","accepted","termsVersion"])||input.accepted!==true||input.termsVersion!==CHECKOUT_TERMS))return reply(400,"INVALID_INPUT");
  const sessions=createPreviewSessionAccess({store:db,crypto,clock,accountType:"parent-test"});
  async function authority(){
   const a=await sessions.resolveIdentity(token);if(!a)return null;
   const p="qa-j2-"+a.accountId;
   const [record,consent]=await Promise.all([db.get("Parents",p),db.get("PrivacyConsents",p+"-consent")]);
   if(record?.parentId!==p||record.accountStatus!=="preview-test"||record.emailVerified!==true||record.email!==p+"@example.invalid"||ref(consent?.parentId)!==p||consent.noticeVersion!==NOTICE_VERSION||!Number.isFinite(epoch(consent.acceptedAt))||epoch(consent.acceptedAt)>clock.now())return null;
   return (await sessions.resolveIdentity(token))?.accountId===a.accountId?p:null;
  }
  const parentId=await authority();if(!parentId)return reply(401,"NOT_AUTHORIZED");
  const key="p5-"+crypto.identityDigest(scope,parentId);
  const encode=record=>({environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(record)});
  function decode(row){
   if(!row)return null;
   const p=JSON.parse(row.stateJson);
   if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||p.scope!==scope||p.parentId!==parentId||p.amountMinor!==36000||p.currency!=="MYR"||p.termsVersion!==CHECKOUT_TERMS||!/^p5-[a-f0-9]{32}$/.test(p.reference)||!Number.isSafeInteger(p.createdAt)||p.createdAt>clock.now()||!["reserved","bound","verified"].includes(p.status)||(p.status!=="reserved"&&(!id(p.providerId)||!sandboxCheckoutUrl(p.checkoutUrl)))||(p.status==="verified"&&(!id(p.paymentId)||!Number.isSafeInteger(p.verifiedAt)||p.verifiedAt<p.createdAt||p.verifiedAt>clock.now())))throw Error("INVALID_CHECKOUT");
   if(p.registrationDigest!==undefined&&!/^[a-f0-9]{64}$/.test(p.registrationDigest))throw Error("INVALID_REGISTRATION_BINDING");
   if(p.previousClosedReference!==undefined&&(!/^p5-[a-f0-9]{32}$/.test(p.previousClosedReference)||p.previousClosedReference===p.reference))throw Error("INVALID_CHECKOUT_HISTORY");
   return p;
  }
  const terminalProof=p=>["reserved","bound"].includes(p?.status)&&p.terminalProof&&(p.status!=="bound"||p.providerId===p.terminalProof.providerId)&&id(p.terminalProof.providerId)&&["expired","canceled"].includes(p.terminalProof.status)&&Number.isSafeInteger(p.terminalProof.observedAt)&&p.terminalProof.observedAt>=p.createdAt&&p.terminalProof.observedAt<=clock.now();
  async function present(row){const p=decode(row);if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");if(!p||terminalProof(p))return reply(200,"CHECKOUT_AVAILABLE",{amountMinor:36000,currency:"MYR",termsVersion:CHECKOUT_TERMS});if(p.status==="verified")return reply(200,"PAYMENT_VERIFIED",{amountMinor:36000,currency:"MYR"});if(p.status==="bound")return reply(200,"PAYMENT_PENDING",{amountMinor:36000,currency:"MYR",checkoutUrl:p.checkoutUrl});return reply(409,"RECONCILIATION_REQUIRED");}
  let old=await db.get(C,key);
  const registrationDigest=r=>crypto.identityDigest("m1-reg2-checkout-binding-"+parentId,JSON.stringify([r.name,r.birthDate,r.guardianConsent,r.amountMinor,r.currency,r.membership]));
  const initial=decode(old);
  // A new checkout may never silently adopt an existing legacy payment.
  if(combined&&initial&&!terminalProof(initial)&&!initial.registrationDigest)return reply(409,"LEGACY_CHECKOUT_REQUIRES_RECOVERY");
  if(initial?.registrationDigest&&(combined||verifying||statusOnly)){
   const draft=await dispatchPendingRegistration({input:{action:"parent-registration-status"},token,db,crypto,clock});
   if(!draft.body.ok||!draft.body.registration||registrationDigest(draft.body.registration)!==initial.registrationDigest)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
   if(combined&&registrationDigest(registration)!==initial.registrationDigest)return reply(409,"REGISTRATION_DETAILS_CONFLICT");
   registration=draft.body.registration;
  }
  // The old manual student-details path must not replace a bound full birthday.
  // REG2.6 will finalize the verified draft directly.
  if(initial?.registrationDigest&&details)return reply(409,"REGISTRATION_FINALIZATION_REQUIRED");
  if(history){
   const p=decode(old);
   if(p?.status!=="verified")return reply(409,"MEMBERSHIP_NOT_ENROLLED");
   const studentId="qa-j2-"+crypto.identityDigest("m1-p7-paid-child",p.reference);
   const grant=await db.get(C,"membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",studentId));
   if(!grant)return reply(409,"MEMBERSHIP_NOT_ENROLLED");
   const m=JSON.parse(grant.stateJson);
   if(m.parentId!==parentId||m.reference!==p.reference||m.paymentId!==p.paymentId||m.providerId!==p.providerId)return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
   const account=await db.get("M1StudentAccounts",m.accountId);
   if(account?.studentId!==studentId||account.accountStatus!=="preview-test")return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
   if(recovery)return parentPinRecovery({input,db,crypto,clock,parentId,studentId,accountId:m.accountId,authority,studentCryptoFor});
   if(deposit)return dispatchParentDeposit({input,db,crypto,clock,parentId,studentId,accountId:m.accountId,authority,depositProviderFor,lookupFor,recoverySearchFor});
   if(bookingHistory){const result=await readBookingHistory({db,clock,studentId,accountId:m.accountId,parentId});if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");return reply(200,"BOOKING_HISTORY",{history:result});}
   if(upcoming){try{await processBookingReminders({db,clock});}catch{}const bookings=await readUpcomingBookings({db,clock,studentId,accountId:m.accountId,parentId});if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");return reply(200,"UPCOMING_BOOKINGS",{bookings});}
   if(waitlist)return await dispatchWaitlist({input,db,crypto,clock,parentId,studentId,accountId:m.accountId,authority});
   if(reschedule||cancellation){
    const result=await (reschedule?rescheduleParentBooking:cancelParentBooking)({input,db,crypto,clock,parentId,studentId,accountId:m.accountId,authority});
    // A verified reservation change must not be reported as failed if offer processing is unavailable.
    if(result.http===200)try{await advanceWaitlist({db,crypto,clock});}catch{}
    return result;
   }
   if(booking)return await createParentBooking({input,db,crypto,clock,parentId,studentId,accountId:m.accountId,authority});
   if(availability){const result=await readBookingAvailability({db,crypto,clock,studentId,accountId:m.accountId});if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");return reply(200,"BOOKING_AVAILABILITY",{availability:result});}
   const result=await readMembershipHistory({db,crypto,clock,studentId,accountId:m.accountId});
   if(result.membership.status==="not_enrolled")return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
   if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
   return reply(200,"MEMBERSHIP_HISTORY",{history:result});
  }
  if(renewal)return await dispatchMembershipRenewal({input,initial:decode(old),parentId,db,crypto,clock,authority,providerFor,lookupFor,recoverySearchFor,allowedUrl:sandboxCheckoutUrl});
  // Terminal recovery is allowed only on authenticated, exact, unpaid expiry/cancellation evidence.
  async function inspectTerminal(reserved){
   const providerId=reserved.status==="bound"?reserved.providerId:await (await recoverySearchFor())(reserved.reference);
   if(!id(providerId))return null;
   const lookup=await lookupFor(),observation=await lookup(providerId),p=observation?.provider;
   const evidence=validateEnrollmentPayment({...reserved,providerId},observation);
   if(evidence.status!=="PAYMENT_NOT_COMPLETED"||!terminalUnpaidHistory(observation))return null;
   return {providerId,status:p.status,observedAt:clock.now()};
  }
  // Recover only on explicit payment-status verification; never replay checkout creation.
  if(input?.action==="parent-payment-verify"&&decode(old)?.status==="reserved"&&recoverySearchFor){
   const reserved=decode(old);
   let recovered;
   try{
    const search=await recoverySearchFor(),providerId=await search(reserved.reference);
    if(!id(providerId))return reply(409,"RECONCILIATION_REQUIRED");
    const lookup=await lookupFor(),observation=await lookup(providerId),p=observation?.provider;
    const evidence=validateEnrollmentPayment({...reserved,providerId},observation);
    if(evidence.status==="PAYMENT_NOT_COMPLETED"&&terminalUnpaidHistory(observation)){
     if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
     if(terminalProof(reserved)){if(reserved.terminalProof.providerId!==providerId||reserved.terminalProof.status!==p.status)return reply(409,"RECONCILIATION_REQUIRED");return await present(old);}
     const next=encode({...reserved,terminalProof:{providerId,status:p.status,observedAt:clock.now()}});
     if(await db.replaceIfVersion(C,key,old.stateVersion,next)!==true)return reply(409,"RECONCILIATION_REQUIRED");
     const fresh=await db.get(C,key);
     if(fresh?.stateVersion!==next.stateVersion||!terminalProof(decode(fresh)))return reply(409,"RECONCILIATION_REQUIRED");
     return await present(fresh);
    }
    if(!sandboxCheckoutUrl(p?.url)||p.allow_repeated_payments!==false||(!evidence.ok&&evidence.status!=="PAYMENT_PENDING"))return reply(409,"RECONCILIATION_REQUIRED");
    recovered={...reserved,status:"bound",providerId,checkoutUrl:p.url};
   }catch{return reply(409,"RECONCILIATION_REQUIRED");}
   if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
   const next=encode(recovered);
   if(await db.replaceIfVersion(C,key,old.stateVersion,next)!==true)return reply(409,"RECONCILIATION_REQUIRED");
   old=await db.get(C,key);
   if(old?.stateVersion!==next.stateVersion||decode(old)?.providerId!==recovered.providerId||decode(old)?.reference!==reserved.reference)return reply(409,"RECONCILIATION_REQUIRED");
   // Fall through to the existing authenticated payment verification and durable claim.
  }
  if(verifying||(statusOnly&&decode(old)?.status==="verified")){
   const p=decode(old);if((recoveringStudent||checkingNickname)&&p?.status!=="verified")return reply(409,"PAYMENT_VERIFICATION_REQUIRED");
   if(!p||p.status==="reserved")return (details||enrollment)?reply(409,"PAYMENT_VERIFICATION_REQUIRED"):await present(old);
   if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
   let observation;
   try{const lookup=await lookupFor();observation=await lookup(p.providerId);}catch{return reply(503,"PAYMENT_LOOKUP_UNAVAILABLE");}
   const evidence=validateEnrollmentPayment(p,observation);
   if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
   const provider=observation?.provider;
   if(input?.action==="parent-payment-verify"&&p.status==="bound"&&evidence.status==="PAYMENT_NOT_COMPLETED"&&terminalUnpaidHistory(observation)){
    if(terminalProof(p))return p.terminalProof.status===provider.status?await present(old):reply(409,"RECONCILIATION_REQUIRED");
    const next=encode({...p,terminalProof:{providerId:p.providerId,status:provider.status,observedAt:clock.now()}});
    if(await db.replaceIfVersion(C,key,old.stateVersion,next)!==true)return reply(409,"RECONCILIATION_REQUIRED");
    const fresh=await db.get(C,key);
    if(fresh?.stateVersion!==next.stateVersion||!terminalProof(decode(fresh)))return reply(409,"RECONCILIATION_REQUIRED");
    return await present(fresh);
   }
   if(!evidence.ok)return reply(evidence.status==="PAYMENT_PENDING"&&!details&&!enrollment&&!recoveringStudent&&!checkingNickname?200:409,evidence.status,evidence.status==="PAYMENT_PENDING"?{amountMinor:36000,currency:"MYR",checkoutUrl:p.checkoutUrl}:{});
   if(p.status==="verified"&&p.paymentId!==evidence.paymentId)return reply(409,"PAYMENT_REVIEW_REQUIRED");
   if(checkingNickname&&!p.registrationDigest){try{return await checkPaidNickname({input,payment:p,db,crypto,clock,authority,studentCryptoFor});}catch{return reply(503,"NICKNAME_CHECK_UNAVAILABLE");}}
   if(recoveringStudent&&!p.registrationDigest){try{return await recoverPaidStudentDetails({payment:p,db,crypto,clock,authority});}catch{return reply(503,"STUDENT_DETAILS_STORAGE_UNCONFIRMED");}}
   // One provider payment may satisfy at most one enrollment. Durable claim survives CAS conflicts.
   const claimKey="p6-"+crypto.identityDigest("m1-p6-payment-binding",evidence.paymentId);
   const binding={scope:"m1-p6-payment-binding",parentId,reference:p.reference,providerId:p.providerId,paymentId:evidence.paymentId,amountMinor:36000,currency:"MYR"};
   let confirmed=await db.get(C,claimKey);
   if(!confirmed){try{await db.insert(C,claimKey,encode(binding));}catch{}confirmed=await db.get(C,claimKey);}
   if(confirmed?.environment!=="sandbox-qa"||typeof confirmed.stateVersion!=="string"||Object.entries(binding).some(([k,v])=>JSON.parse(confirmed.stateJson)[k]!==v))return reply(409,"PAYMENT_REVIEW_REQUIRED");
   async function deliverReceipt(){
    if(!receiptEmailFor)return;
    try{
     const current=decode(await db.get(C,key));
     if(current?.status==="verified"&&current.paymentId===evidence.paymentId&&current.reference===p.reference&&current.receipt&&await authority()===parentId){
      // REG2.7: email is independent of student finalization. Log only a bounded
      // delivery classification, never recipient, provider IDs, or receipt contents.
      const outcome=await receiptEmailFor({record:current,parentId,authority});
      if(["PROVIDER_ACCEPTED","ALREADY_RESERVED","NOT_CONFIGURED","RECIPIENT_NOT_AUTHORIZED","EMAIL_BUDGET_LIMIT","DELIVERY_UNCONFIRMED","DISPATCH_UNCONFIRMED"].includes(outcome))console.info("M1_RECEIPT_EMAIL_OUTCOME",outcome);
      else console.warn("M1_RECEIPT_EMAIL_UNCONFIRMED");
     }
    }catch{console.warn("M1_RECEIPT_EMAIL_UNCONFIRMED");}
   }
   async function finalizeCombined(record){
    if(!record.registrationDigest)return null;
    const draft=await dispatchPendingRegistration({input:{action:"parent-registration-status"},token,db,crypto,clock});
    const r=draft.body.registration;
    if(!draft.body.ok||!r||registrationDigest(r)!==record.registrationDigest)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
    return await saveRegistrationDetails({input:{name:r.name,birthYear:Number(r.birthDate.slice(0,4))},registration:r,payment:record,db,crypto,clock,authority});
   }
   async function completeVerified(record,row){
    if(record.registrationDigest){
     const existing=await recoverPaidStudentDetails({payment:record,db,crypto,clock,authority});
     const finalized=existing.http===200?existing:await finalizeCombined(record);
     if(finalized?.http!==200){
      // Payment stays verified even if student storage needs reconciliation.
      if(recoveringStudent||checkingNickname||enrollment)return finalized;
      return await present(row);
     }
     if(recoveringStudent)return await recoverPaidStudentDetails({payment:record,db,crypto,clock,authority});
     if(checkingNickname)return await checkPaidNickname({input,payment:record,db,crypto,clock,authority,studentCryptoFor});
    }
    return enrollment?await enrollPaidNickname({input,payment:record,db,crypto,clock,authority,studentCryptoFor}):details?await saveRegistrationDetails({input,payment:record,db,crypto,clock,authority}):await present(row);
   }
   if(p.status==="verified"){
    // Backfill legacy verified records on an authenticated recheck; a receipt
    // storage failure must not revoke payment or prevent student registration.
    if(p.receipt===undefined){
     try{
      const receipt=initialPaymentReceipt(p,observation);
      await db.replaceIfVersion(C,key,old.stateVersion,encode({...p,receipt}));
     }catch{console.warn("M1_RECEIPT_BACKFILL_UNCONFIRMED");}
    }
    // Receipt delivery is driven by explicit payment verification, not credential enrollment.
    // The verified receipt and its durable delivery reservation remain intact.
    if(!enrollment&&!checkingNickname&&!recoveringStudent)await deliverReceipt();
    return await completeVerified(p,old);
   }
   const {terminalProof:discardedProof,...verifiedBase}=p;
   const verified={...verifiedBase,status:"verified",paymentId:evidence.paymentId,verifiedAt:clock.now()};
   // Receipt is committed atomically with the verified payment; no extra collection.
   const next=encode({...verified,receipt:initialPaymentReceipt(verified,observation)});
   const won=await db.replaceIfVersion(C,key,old.stateVersion,next);
   const fresh=await db.get(C,key),record=decode(fresh);
   if(record?.status!=="verified"||record.paymentId!==evidence.paymentId||record.providerId!==p.providerId||record.reference!==p.reference||(won===true&&fresh.stateVersion!==next.stateVersion))return reply(409,"RECONCILIATION_REQUIRED");
   await deliverReceipt();
   return await completeVerified(record,fresh);
  }
  const prior=decode(old),retry=terminalProof(prior);
  if(!combined&&input?.action==="parent-checkout-create"){
   const draft=await dispatchPendingRegistration({input:{action:"parent-registration-status"},token,db,crypto,clock});
   if(!draft.body.ok)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
   if(draft.body.registration&&(!old||retry||prior?.registrationDigest))return reply(409,"REGISTRATION_CHECKOUT_REQUIRED");
  }
  if((old&&!retry)||statusOnly){if(prior?.status==="verified")return reply(409,"PAYMENT_VERIFICATION_REQUIRED");return await present(old);}
  if(retry){
   let proof;
   try{proof=await inspectTerminal(prior);}catch{return reply(409,"RECONCILIATION_REQUIRED");}
   if(!proof||proof.providerId!==prior.terminalProof.providerId||proof.status!==prior.terminalProof.status)return reply(409,"RECONCILIATION_REQUIRED");
   if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
   // Preserve the original record before replacing its active slot. Stable archive
   // key makes repeated attempts idempotent without deleting provider history.
   const archiveKey="p5-closed-"+crypto.identityDigest("m1-p5-closed-checkout",prior.reference);
   const archive={scope:"m1-p5-closed-checkout-v1",parentId,reference:prior.reference,providerId:proof.providerId,status:proof.status,amountMinor:36000,currency:"MYR",original:prior};
   let archived=await db.get(C,archiveKey);
   if(!archived){await db.insert(C,archiveKey,encode(archive));archived=await db.get(C,archiveKey);}
   if(archived?.environment!=="sandbox-qa"||JSON.stringify(JSON.parse(archived.stateJson))!==JSON.stringify(archive))return reply(409,"RECONCILIATION_REQUIRED");
  }
  // Resolve configuration before reserving. One pending enrollment per parent. Never automatically retry a POST.
  const provider=await providerFor();
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  const p={scope,parentId,amountMinor:36000,currency:"MYR",termsVersion:CHECKOUT_TERMS,reference:"p5-"+crypto.newVersion(),createdAt:clock.now(),status:"reserved",...(combined?{registrationDigest:registrationDigest(registration)}:{}),...(retry?{previousClosedReference:prior.reference}:{})};
  const reserved=encode(p);
  if((retry?await db.replaceIfVersion(C,key,old.stateVersion,reserved):await db.insert(C,key,reserved))!==true)return await present(await db.get(C,key));
  const saved=await db.get(C,key);
  if(saved?.stateVersion!==reserved.stateVersion||decode(saved)?.reference!==p.reference||await authority()!==parentId)return reply(409,"RECONCILIATION_REQUIRED");
  try{
   const result=await provider(p.reference);
   if(!id(result?.providerId)||!sandboxCheckoutUrl(result.checkoutUrl))throw Error("PROVIDER_UNCONFIRMED");
   const next=encode({...p,status:"bound",providerId:result.providerId,checkoutUrl:result.checkoutUrl});
   if(await db.replaceIfVersion(C,key,saved.stateVersion,next)!==true)return reply(409,"RECONCILIATION_REQUIRED");
   const fresh=await db.get(C,key);if(fresh?.stateVersion!==next.stateVersion||decode(fresh)?.providerId!==result.providerId)return reply(409,"RECONCILIATION_REQUIRED");
   return await present(fresh);
  }catch{return reply(409,"RECONCILIATION_REQUIRED");}
 }catch{return reply(503,"AUTH_UNAVAILABLE");}
}
