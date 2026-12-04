import {extendedEnd,extensionFor} from "./learning-extensions.js";
import {createHmac,randomInt,randomUUID,timingSafeEqual} from "node:crypto";
import {businessDay} from "./policy.js";
import {isChildId} from "./contract.js";
import {effectiveEligibility,digest} from "./automation-state.js";
import {staffAudit} from "./staff-state.js";
import {codes} from "./checkin-state.js";
import {learningRows} from "./learning-state.js";
const transferable=(s,b,now)=>{const r=learningRows(s).find(x=>x.bookingId===b?.bookingId);return !r||r.endedAt===null&&(r.endsAt===null||now<r.endsAt);};
// CI1: server-only fixed diagnostic labels. Never include student IDs, codes,
// tokens, request bodies, digests or raw exception messages.
const fail=reason=>{
 try{console.warn("BSR_CHECKIN_DIAGNOSTIC",reason);}catch{}
 return {ok:false,status:"REFUSED"};
};
const validId=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const matches=(a,b)=>typeof a==="string"&&typeof b==="string"&&/^[a-f0-9]{64}$/.test(a)&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const inHour=(b,now)=>b&&b.activity==="robotics"&&now>=b.startAt&&now<b.endAt&&b.day===businessDay(now)&&["booked","attended"].includes(b.bookingStatus);
export const revokeCheckin=c=>({...c,status:"revoked",claimId:null,grantRevision:null,sessionDigest:null,validUntil:null,memberUntil:null});
const revoke=revokeCheckin;
const sameOwner=(a,b)=>a&&b&&a.childId===b.childId&&a.parentId===b.parentId&&a.stateVersion===b.stateVersion;
export function createCombinedCheckin({repository,resolveStaff,resolveStudent,readOwner,readEligibility,secret,clock=Date.now,newId=randomUUID,newCode=()=>String(randomInt(1000000)).padStart(6,"0")}){
 if(typeof secret!=="string"||! /^[a-f0-9]{64}$/.test(secret))throw Error("CHECKIN_DISABLED");
 const mac=(purpose,...v)=>createHmac("sha256",Buffer.from(secret,"hex")).update(JSON.stringify([purpose,...v])).digest("hex");
 const codeDigest=(day,code)=>mac("code-v1",day,code);
 const student=async actor=>{const a=await resolveStudent(actor);return a&&isChildId(a.childId)&&typeof a.sessionToken==="string"&&/^[a-zA-Z0-9_-]{43}$/.test(a.sessionToken)?{childId:a.childId,sessionDigest:mac("pass-session-v1",a.sessionToken)}:null;};
 const staff=async actor=>{const a=await resolveStaff(actor);return a&&validId(a.staffId)&&a.permissions?.includes("schedule:attendance")?a:null;};
 const paid=async(s,o,now)=>{const e=effectiveEligibility(s,o,await readEligibility(o),now);return e.membership==="active"&&Number.isSafeInteger(e.validUntil)&&e.validUntil>now?e:null;};
 async function issue(actor,{bookingId,revision,childId}){
  if(!validId(bookingId)||!validId(revision)||!isChildId(childId))return fail("ISSUE_INVALID_INPUT");
  // CI3: retry unrelated scheduling conflicts, but never silently replace a
  // code issued or modified by another operation during this command.
  let originalCodes;
  try{for(let retry=0;retry<8;retry++){
   const a=await staff(actor);if(!a)return fail("ISSUE_STAFF_AUTH_REQUIRED");
   const snap=await repository.read(),s=structuredClone(snap.state),now=clock(),b=s.bookings.find(x=>x.bookingId===bookingId&&x.childId===childId&&x.revision===revision);
   if(!inHour(b,now))return fail("ISSUE_BOOKING_NOT_CURRENT");
   if(!transferable(s,b,now)||extensionFor(s,b))return fail("ISSUE_LEARNING_STATE_CONFLICT");
   const bookingCodes=codes(s).filter(c=>c.bookingId===b.bookingId);
   const observedCodes=JSON.stringify(bookingCodes);
   if(originalCodes===undefined)originalCodes=observedCodes;
   else if(originalCodes!==observedCodes)return fail("ISSUE_CODE_STATE_CHANGED");
   if(bookingCodes.length>=10)return fail("ISSUE_LIMIT_REACHED");
   const o=await readOwner(childId,b.parentId);if(o?.childId!==childId||o.parentId!==b.parentId)return fail("ISSUE_OWNER_UNCONFIRMED");
   if(!await paid(s,o,now))return fail("ISSUE_MEMBERSHIP_INACTIVE");
   const fresh=await staff(actor);if(fresh?.staffId!==a.staffId||fresh.version!==a.version||!sameOwner(o,await readOwner(childId,b.parentId)))return fail("ISSUE_AUTHORITY_CHANGED");
   const finalEligibility=await paid(s,o,clock()),at=clock();if(!inHour(b,at)||!transferable(s,b,at)||!finalEligibility||at>=finalEligibility.validUntil)return fail("ISSUE_ELIGIBILITY_CHANGED");
   let plain,d;for(let n=0;n<50;n++){plain=newCode();if(!/^\d{6}$/.test(plain))return fail("ISSUE_CODE_GENERATION_INVALID");d=codeDigest(b.day,plain);if(!codes(s).some(c=>c.day===b.day&&c.digest===d))break;plain=null;}
   if(!plain)return fail("ISSUE_CODE_GENERATION_EXHAUSTED");
   const row={id:newId(),bookingId:b.bookingId,bookingRevision:b.revision,childId:b.childId,parentId:b.parentId,day:b.day,digest:d,issuedAt:at,expiresAt:Math.min(at+300000,b.endAt),attempts:0,status:"issued",claimId:null,issuerId:a.staffId,grantRevision:null,sessionDigest:null,validUntil:null,memberUntil:null};
   s.checkins=[...codes(s).map(c=>c.bookingId===b.bookingId?revoke(c):c),row];
   const saved=await repository.compareAndSet(snap.version,s);if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("ISSUE_COMMIT_UNCONFIRMED");
   return {ok:true,status:"ISSUED",code:plain,expiresAt:row.expiresAt};
  }}catch{return fail("ISSUE_INTERNAL_EXCEPTION");}return fail("ISSUE_CONFLICT_RETRY_EXHAUSTED");
 }
 // Claim the attempt durably BEFORE any code comparison. Concurrent requests cannot
 // observe correctness or consume another attempt while a claim is in flight.
 // An interrupted/unconfirmed claim is fail-closed; staff must issue a new code.
 async function redeem(actor,{bookingId,code}){
  if(!validId(bookingId)||typeof code!=="string"||code.length>32)return fail("REDEEM_INVALID_INPUT");
  try{
   const a=await student(actor);if(!a)return fail("REDEEM_STUDENT_AUTH_REQUIRED");
   let claim=null,originalCodeId;
   for(let retry=0;retry<8;retry++){
    const snap=await repository.read(),s=structuredClone(snap.state),now=clock(),b=s.bookings.find(x=>x.bookingId===bookingId&&x.childId===a.childId);
    if(!b)return fail("REDEEM_BOOKING_NOT_FOUND");
    if(!inHour(b,now))return fail("REDEEM_BOOKING_NOT_CURRENT");
    if(!transferable(s,b,now))return fail("REDEEM_LEARNING_STATE_CONFLICT");
    const c=codes(s).find(c=>c.bookingId===b.bookingId&&c.bookingRevision===b.revision&&c.status==="issued");
    if(!c){
     const existing=codes(s).find(x=>x.bookingId===b.bookingId&&x.status!=="revoked");
     return fail(!existing?"REDEEM_NO_ACTIVE_CODE":existing.status==="checking"?"REDEEM_CLAIM_IN_PROGRESS":existing.status==="redeemed"?"REDEEM_ALREADY_USED":existing.status==="locked"?"REDEEM_CODE_LOCKED":"REDEEM_BOOKING_REVISION_CHANGED");
    }
    // A retry after a CAS conflict must not charge an attempt to a replacement code.
    if(originalCodeId===undefined)originalCodeId=c.id;
    else if(originalCodeId!==c.id)return fail("REDEEM_CODE_REPLACED_DURING_CLAIM");
    if(now>=c.expiresAt)return fail("REDEEM_CODE_EXPIRED");
    if(c.attempts>=3)return fail("REDEEM_CODE_LOCKED");
    const o=await readOwner(b.childId,b.parentId),e=o&&await paid(s,o,now);
    if(!o||o.childId!==b.childId||o.parentId!==b.parentId)return fail("REDEEM_OWNER_UNCONFIRMED");
    if(!e)return fail("REDEEM_MEMBERSHIP_INACTIVE");
    const fresh=await student(actor);
    if(fresh?.childId!==a.childId||fresh.sessionDigest!==a.sessionDigest||!sameOwner(o,await readOwner(b.childId,b.parentId)))return fail("REDEEM_AUTHORITY_CHANGED_BEFORE_CLAIM");
    const at=clock();if(!inHour(b,at)||at>=c.expiresAt||at>=e.validUntil)return fail("REDEEM_ELIGIBILITY_CHANGED_BEFORE_CLAIM");
    const claimId=newId();
    s.checkins=codes(s).map(x=>x.id===c.id?{...x,attempts:x.attempts+1,status:"checking",claimId}:x);
    const saved=await repository.compareAndSet(snap.version,s);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("REDEEM_CLAIM_COMMIT_UNCONFIRMED");
    claim={id:c.id,claimId,bookingRevision:b.revision,owner:o};break;
   }
   if(!claim)return fail("REDEEM_CLAIM_CONFLICT_RETRY_EXHAUSTED");
   for(let retry=0;retry<8;retry++){
    const snap=await repository.read(),s=structuredClone(snap.state),now=clock(),b=s.bookings.find(x=>x.bookingId===bookingId&&x.childId===a.childId&&x.revision===claim.bookingRevision);
    const c=codes(s).find(x=>x.id===claim.id&&x.status==="checking"&&x.claimId===claim.claimId);
    if(!c)return fail("REDEEM_CLAIM_LOST");
    if(!inHour(b,now)||!transferable(s,b,now))return fail("REDEEM_BOOKING_CHANGED_AFTER_CLAIM");
    if(now>=c.expiresAt)return fail("REDEEM_CODE_EXPIRED_AFTER_CLAIM");
    const fresh=await student(actor),o=await readOwner(b.childId,b.parentId),e=o&&await paid(s,o,now);
    if(fresh?.childId!==a.childId||fresh.sessionDigest!==a.sessionDigest||!sameOwner(o,claim.owner)||!e)return fail("REDEEM_AUTHORITY_CHANGED_AFTER_CLAIM");
    const latestOwner=await readOwner(b.childId,b.parentId),latestStudent=await student(actor);
    if(!sameOwner(o,latestOwner)||latestStudent?.childId!==a.childId||latestStudent.sessionDigest!==a.sessionDigest)return fail("REDEEM_AUTHORITY_CHANGED_BEFORE_SETTLEMENT");
    const latestEligibility=await paid(s,latestOwner,clock()),at=clock();
    if(!latestEligibility||latestEligibility.validUntil!==e.validUntil||!inHour(b,at)||!transferable(s,b,at)||at>=c.expiresAt||at>=latestEligibility.validUntil)return fail("REDEEM_ELIGIBILITY_CHANGED_BEFORE_SETTLEMENT");
    const correct=/^\d{6}$/.test(code)&&matches(codeDigest(c.day,code),c.digest);
    let next={...c,claimId:null,status:c.attempts===3?"locked":"issued"};
    if(correct){
     const revision=newId(),audit=staffAudit(s);
     if(b.bookingStatus==="booked")s.n5=[...audit,{key:digest(["combined-code",c.id]),fingerprint:digest([c.id,b.bookingId,b.childId]),bookingId:b.bookingId,childId:b.childId,actorId:c.id,kind:"verified-check-in",at,revision,reason:""}];
     else if(!audit.some(x=>x.bookingId===b.bookingId&&["manual-attendance","verified-check-in"].includes(x.kind)))return fail("REDEEM_ATTENDANCE_AUDIT_MISSING");
     s.bookings=s.bookings.map(x=>x.bookingId===b.bookingId?{...x,bookingStatus:"attended",revision,updatedAt:at}:x);
     next={...next,status:"redeemed",grantRevision:revision,sessionDigest:a.sessionDigest,validUntil:Math.min(b.endAt,e.validUntil),memberUntil:e.validUntil};
    }
    s.checkins=codes(s).map(x=>x.id===c.id?next:x);
    const saved=await repository.compareAndSet(snap.version,s);if(saved.status==="conflict")continue;
    return saved.status==="committed"&&correct?{ok:true,status:"CHECKED_IN",bookingId:b.bookingId,validUntil:next.validUntil}:fail(saved.status!=="committed"?"REDEEM_SETTLEMENT_UNCONFIRMED":"REDEEM_CODE_INCORRECT");
   }
  }catch{return fail("REDEEM_INTERNAL_EXCEPTION");}return fail("REDEEM_SETTLEMENT_CONFLICT_RETRY_EXHAUSTED");
 }
 // CI5: an existing staff-confirmed attendance audit is a one-time invitation
 // for the student's authenticated session. No numeric code is issued.
 async function claimManual(actor,{bookingId}){
  if(!validId(bookingId))return fail("MANUAL_INVALID_INPUT");
  try{
   const a=await student(actor);if(!a)return fail("MANUAL_STUDENT_AUTH_REQUIRED");
   for(let retry=0;retry<8;retry++){
    const snap=await repository.read(),s=structuredClone(snap.state),now=clock();
    const b=s.bookings.find(x=>x.bookingId===bookingId&&x.childId===a.childId);
    if(!inHour(b,now)||b.bookingStatus!=="attended"||!transferable(s,b,now)||extensionFor(s,b))return fail("MANUAL_BOOKING_NOT_ELIGIBLE");
    const audit=staffAudit(s).find(x=>x.bookingId===b.bookingId&&x.childId===a.childId&&x.kind==="manual-attendance"&&x.revision===b.revision);
    if(!audit)return fail("MANUAL_ATTENDANCE_REQUIRED");
    // Once claimed or explicitly replaced/revoked, staff must use the existing
    // device-switch procedure. Never automatically grant a second session.
    if(codes(s).some(x=>x.bookingId===b.bookingId&&(x.bookingRevision===b.revision||x.status!=="revoked")))return fail("MANUAL_GRANT_ALREADY_HANDLED");
    const o=await readOwner(b.childId,b.parentId);
    if(o?.childId!==b.childId||o.parentId!==b.parentId)return fail("MANUAL_OWNER_UNCONFIRMED");
    const e=await paid(s,o,now);if(!e)return fail("MANUAL_MEMBERSHIP_REQUIRED");
    const fresh=await student(actor),latest=await readOwner(b.childId,b.parentId);
    if(fresh?.childId!==a.childId||fresh.sessionDigest!==a.sessionDigest||!sameOwner(o,latest))return fail("MANUAL_AUTHORITY_CHANGED");
    const final=await paid(s,latest,clock()),at=clock();
    if(!final||final.validUntil!==e.validUntil||!inHour(b,at)||!transferable(s,b,at)||at>=final.validUntil)return fail("MANUAL_ELIGIBILITY_CHANGED");
    const grantId=newId(),validUntil=Math.min(b.endAt,final.validUntil);
    // Reuse the existing terminal pass representation, with a distinct HMAC
    // domain: this digest is not a redeemable six-digit code.
    const row={id:grantId,bookingId:b.bookingId,bookingRevision:b.revision,childId:b.childId,parentId:b.parentId,day:b.day,digest:mac("manual-pass-v1",grantId,b.bookingId,b.revision),issuedAt:at,expiresAt:Math.min(at+300000,b.endAt),attempts:1,status:"redeemed",claimId:null,issuerId:audit.actorId,grantRevision:b.revision,sessionDigest:a.sessionDigest,validUntil,memberUntil:final.validUntil};
    s.checkins=[...codes(s),row];
    const saved=await repository.compareAndSet(snap.version,s);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("MANUAL_COMMIT_UNCONFIRMED");
    return {ok:true,status:"CHECKED_IN",bookingId:b.bookingId,validUntil};
   }
  }catch{return fail("MANUAL_INTERNAL_EXCEPTION");}
  return fail("MANUAL_CONFLICT_RETRY_EXHAUSTED");
 }
 // LS9.3: expose the already verified scheduling snapshot to the internal learning service only.
 async function verifyPass(actor,includeSnapshot=false){
  try{
   const a=await student(actor);if(!a)return null;
   const snap=await repository.read(),s=snap.state,now=clock(),b=s.bookings.find(x=>x.childId===a.childId&&x.bookingStatus==="attended"&&(inHour(x,now)||extensionFor(s,x)?.endsAt>now&&now>=x.startAt&&x.day===businessDay(now)));
   if(!b||!staffAudit(s).some(x=>x.bookingId===b.bookingId&&x.childId===a.childId&&["manual-attendance","verified-check-in"].includes(x.kind)))return null;
   const c=codes(s).find(x=>x.bookingId===b.bookingId&&x.status==="redeemed"&&x.grantRevision===b.revision&&matches(x.sessionDigest,a.sessionDigest));
   const until=extendedEnd(s,b,c);if(!c||now>=until)return null;
   const o=await readOwner(b.childId,b.parentId),e=o&&await paid(s,o,now);
   if(!e||e.validUntil!==c.memberUntil){
    // Once membership loss or a changed billing period is observed, retire the grant.
    // Do not revive an old grant after recovery; require a newly issued code.
    try{await repository.compareAndSet(snap.version,{...s,checkins:codes(s).map(x=>x.id===c.id?revoke(x):x)});}catch{}
    return null;
   }
   const fresh=await student(actor);
   if(fresh?.childId!==a.childId||fresh.sessionDigest!==a.sessionDigest||!sameOwner(o,await readOwner(b.childId,b.parentId))||(await repository.read()).version!==snap.version||clock()>=until)return null;
   const pass={bookingId:b.bookingId,revision:b.revision,validUntil:until};
   return includeSnapshot?{pass,snapshot:snap}:pass;
  }catch{return null;}
 }
 return {issue,redeem,claimManual,verifyPass,verifyLearningPass:actor=>verifyPass(actor,true)};
}
