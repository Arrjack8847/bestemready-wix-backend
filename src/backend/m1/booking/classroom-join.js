// CI-N4: one canonical scheduling CAS for attendance, audit and session-bound pass.
import {createHmac,randomUUID} from "node:crypto";
import {activeClassroom} from "./classroom-session.js";
import {classroomCodeMatches} from "./classroom-code.js";
import {effectiveEligibility,digest,hasQueue,reservedOffers} from "./automation-state.js";
import {isChildId} from "./contract.js";
import {bookingConflict} from "./booking-rules.js";
import {withinCentreHours} from "./centre-hours.js";
import {canBookSlot} from "./policy.js";
import {codes} from "./checkin-state.js";
import {staffAudit} from "./staff-state.js";
import {learningRows} from "./learning-state.js";
import {withLearningAudit} from "./learning-audit.js";
import {revokeCheckin} from "./checkin-service.js";
const fail=status=>({ok:false,status});
const key=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const validActor=a=>a&&isChildId(a.childId)&&/^s1-[a-f0-9]{64}$/.test(a.accountId??"")&&typeof a.sessionToken==="string"&&/^[a-zA-Z0-9_-]{43}$/.test(a.sessionToken)&&typeof a.sessionVersion==="string"&&a.sessionVersion;
const sameActor=(a,b)=>validActor(b)&&a.childId===b.childId&&a.accountId===b.accountId&&a.sessionToken===b.sessionToken&&a.sessionVersion===b.sessionVersion;
// SC3: release only a seat actually needed for a valid walk-in, never by a periodic job.
const RELEASE_GRACE_MS=15*60000;
function releaseCandidate(s,r,now){
 if(now<Math.max(r.startAt,r.openedAt)+RELEASE_GRACE_MS||hasQueue(s,{...r,activity:"robotics"})||reservedOffers(s,{...r,activity:"robotics"}))return null;
 const protectedIds=new Set([...staffAudit(s).map(a=>a.bookingId),...codes(s).filter(c=>c.status!=="revoked").map(c=>c.bookingId),...learningRows(s).map(l=>l.bookingId)]);
 return s.bookings.filter(b=>b.activity==="robotics"&&b.startAt===r.startAt&&b.endAt===r.endAt&&b.bookingStatus==="booked"&&!protectedIds.has(b.bookingId)).sort((a,b)=>a.createdAt-b.createdAt||a.bookingId.localeCompare(b.bookingId))[0]??null;
}
const current=(b,now)=>b.activity==="robotics"&&now>=b.startAt&&now<b.endAt&&["booked","attended"].includes(b.bookingStatus);
export function createClassroomJoin({repository,resolveStudent,readOwner,readEligibility,rate,secret,passSecret,clock=Date.now,newId=randomUUID}){
 if(!key(secret)||!key(passSecret))throw Error("CLASSROOM_JOIN_DISABLED");
 const mac=(purpose,...v)=>createHmac("sha256",Buffer.from(passSecret,"hex")).update(JSON.stringify([purpose,...v])).digest("hex");
 // LS9.2: prepare learning in the same scheduling CAS as attendance.
 function prepareLearning(state,b,revision,validUntil,at){
  const previous=learningRows(state).find(x=>x.bookingId===b.bookingId);
  if(previous&&(previous.passRevision!==revision||previous.endedAt!==null||previous.endsAt!==null&&previous.endsAt<=at))return {state,endsAt:null};
  if(previous?.startedAt!=null)return {state,endsAt:Math.min(previous.endsAt,validUntil)};
  const endsAt=Math.min(at+3600000,validUntil,b.endAt);
  if(endsAt<=at)return {state,endsAt:null};
  const next=previous?{...previous,startedAt:at,endsAt}:{bookingId:b.bookingId,passRevision:revision,staffId:"staff-system-checkin-auto",authorizedAt:at,startedAt:at,endsAt,endedAt:null};
  const proposed={...state,learning:[...learningRows(state).filter(x=>x.bookingId!==b.bookingId),next]};
  return {state:previous?proposed:withLearningAudit(proposed,{bookingId:b.bookingId,revision,staffId:next.staffId,at,kind:"authorize-learning"}),endsAt};
 }
 function receipt(b,validUntil,endsAt,version){
  return {ok:true,status:"CHECKED_IN",bookingId:b.bookingId,validUntil,...(endsAt>clock()?{learningWindow:{endsAt,version}}:{})};
 }
 async function join(plain,{activateLearning=false}={}){
  if(typeof plain!=="string"||!/^\d{6}$/.test(plain))return fail("INVALID_INPUT");
  try{
   const a=await resolveStudent();if(!validActor(a))return fail("STUDENT_AUTH_REQUIRED");
   const sessionDigest=mac("pass-session-v1",a.sessionToken);
   let charged=false,original,walkInId,walkInRevision;
   for(let retry=0;retry<8;retry++){
    const snap=await repository.read(),now=clock();let s=snap.state;
    let b=s.bookings.find(x=>x.childId===a.childId&&current(x,now));
    const r=activeClassroom(s,now),walkIn=!b;
    if(walkIn){
     if(!r?.codeState)return fail("CLASSROOM_NOT_OPEN");
     const target={activity:"robotics",day:r.day,startAt:r.startAt,endAt:r.endAt};
     if(!canBookSlot(target,now,{walkIn:true})||!withinCentreHours(s,target))return fail("CLASSROOM_NOT_OPEN");
     let conflict=bookingConflict(s,target,a.childId,now);
     if(conflict==="SLOT_FULL"){
      const candidate=releaseCandidate(s,r,now);
      if(candidate){
       const revision=newId(),row={...candidate,bookingStatus:"cancelled",revision,updatedAt:now};
       const audit={key:digest(["classroom-reservation-release",r.id,candidate.bookingId]),fingerprint:digest([r.id,candidate.bookingId,revision]),bookingId:candidate.bookingId,childId:candidate.childId,actorId:r.staffId,kind:"reservation-released",at:now,revision,reason:"Unclaimed reservation released for walk-in after grace period"};
       const proposed={...s,bookings:s.bookings.map(x=>x.bookingId===candidate.bookingId?row:x),n5:[...staffAudit(s),audit]};
       conflict=bookingConflict(proposed,target,a.childId,now);
       if(!conflict){s=proposed;}
      }
     }
     if(conflict)return fail(conflict);
     const owner=await readOwner(a.childId,undefined);
     if(owner?.childId!==a.childId||!isChildId(owner.parentId)||owner.accountId!==a.accountId)return fail("CLASSROOM_BOOKING_REQUIRED");
     walkInId??=newId();walkInRevision??=newId();
     b={...target,bookingId:walkInId,revision:walkInRevision,childId:a.childId,parentId:owner.parentId,bookingStatus:"booked",createdAt:now,updatedAt:now};
    }
    const active=codes(s).find(x=>x.bookingId===b.bookingId&&x.status!=="revoked");
    const audit=staffAudit(s).find(x=>x.bookingId===b.bookingId&&["manual-attendance","verified-check-in"].includes(x.kind));
    // LS7: recover a live shared-code grant only after re-verifying the current
    // classroom code, identity, membership and the original attendance evidence.
    const existing=b.bookingStatus==="attended"&&audit&&active?.status==="redeemed"&&active.grantRevision===b.revision&&active.sessionDigest===sessionDigest&&active.validUntil>now;
    const learning=learningRows(s).find(x=>x.bookingId===b.bookingId);
    const recovery=b.bookingStatus==="attended"&&!existing&&audit?.kind==="verified-check-in"&&active?.status==="redeemed"&&active.grantRevision===b.revision&&active.validUntil>now&&active.sessionDigest!==sessionDigest&&!!r?.codeState&&r.day===b.day&&r.startAt===b.startAt&&r.endAt===b.endAt&&active.issuerId===r.staffId&&active.digest===mac("classroom-pass-v1",active.id,r.id,b.bookingId)&&(!learning||learning.passRevision===b.revision&&learning.endedAt===null&&(learning.endsAt===null||learning.endsAt>now));
    if(b.bookingStatus==="attended"&&!existing&&!recovery)return fail("CLASSROOM_STAFF_REQUIRED");
    if(!existing){
     if(!r?.codeState||r.startAt!==b.startAt||r.endAt!==b.endAt||r.day!==b.day)return fail("CLASSROOM_NOT_OPEN");
     if(!recovery&&(learning||audit))return fail("CLASSROOM_STAFF_REQUIRED");
     const pin=JSON.stringify([b.bookingId,b.revision,r.id,r.codeState.digests.length,r.codeState.digests.at(-1),recovery?active.sessionDigest:null]);
     if(original===undefined)original=pin;else if(original!==pin)return fail("CLASSROOM_CHANGED");
    }
    const o=await readOwner(a.childId,b.parentId);
    if(o?.childId!==a.childId||o.parentId!==b.parentId||o.accountId!==a.accountId)return fail("CLASSROOM_BOOKING_REQUIRED");
    const e=effectiveEligibility(s,o,{deposit:"clear",...await readEligibility(o)},clock());
    if(e.membership!=="active"||!Number.isSafeInteger(e.validUntil)||e.validUntil<=clock()||walkIn&&e.validUntil<b.endAt)return fail("MEMBERSHIP_REQUIRED");
    if(walkIn&&e.deposit!=="clear")return fail("DEPOSIT_REQUIRED");
    if(!existing&&!charged){
     if(!await rate.reserve("payer","m1-classroom-join-v1:"+a.childId,5,300000)||!await rate.reserve("global","m1-classroom-join-v1",120,60000))return fail("CLASSROOM_ATTEMPT_LIMIT");
     charged=true;
    }
    const [fresh,owner]=await Promise.all([resolveStudent(),readOwner(a.childId,b.parentId)]);
    if(!sameActor(a,fresh))return fail("STUDENT_AUTH_REQUIRED");
    if(owner?.childId!==o.childId||owner.parentId!==o.parentId||owner.accountId!==o.accountId||owner.stateVersion!==o.stateVersion)return fail("CLASSROOM_CHANGED");
    const final=effectiveEligibility(s,owner,{deposit:"clear",...await readEligibility(owner)},clock()),at=clock();
    if(final.membership!=="active"||final.validUntil!==e.validUntil||!current(b,at)||at>=final.validUntil||at<now)return fail("CLASSROOM_CHANGED");
    if(walkIn){
     if(final.deposit!=="clear")return fail("DEPOSIT_REQUIRED");
     if(final.validUntil<b.endAt)return fail("MEMBERSHIP_REQUIRED");
     if(!canBookSlot(b,at,{walkIn:true})||!withinCentreHours(s,b))return fail("CLASSROOM_NOT_OPEN");
     const conflict=bookingConflict(s,b,a.childId,at);if(conflict)return fail(conflict);
    }
    if(existing){
     if(active.memberUntil!==final.validUntil||at>=active.validUntil)return fail("CLASSROOM_STAFF_REQUIRED");
     const prepared=activateLearning?prepareLearning(s,b,b.revision,active.validUntil,at):{state:s,endsAt:null};
     let version=snap.version;
     if(prepared.state!==s){
      const saved=await repository.compareAndSet(snap.version,prepared.state);
      if(saved.status==="conflict")continue;
      if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
      version=saved.version;
     }else if((await repository.read()).version!==snap.version)continue;
     if(clock()>=active.validUntil)return fail("CLASSROOM_CHANGED");
     return receipt(b,active.validUntil,prepared.endsAt,version);
    }
    if(!classroomCodeMatches({state:s,now:at,sessionId:r.id,plain,secret}))return fail("CLASSROOM_CODE_REFUSED");
    if(recovery){
     if(active.memberUntil!==final.validUntil||at>=active.validUntil||learning?.endsAt!=null&&at>=learning.endsAt)return fail("CLASSROOM_STAFF_REQUIRED");
     // Recovery preserves an existing learning deadline and may activate an older unstarted pass.
     const next={...s,checkins:codes(s).map(x=>x.id===active.id?{...x,sessionDigest}:x)};
     const prepared=activateLearning?prepareLearning(next,b,b.revision,active.validUntil,at):{state:next,endsAt:null};
     const saved=await repository.compareAndSet(snap.version,prepared.state);
     if(saved.status==="conflict")continue;
     if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
     if(clock()>=active.validUntil)return fail("CLASSROOM_CHANGED");
     return receipt(b,active.validUntil,prepared.endsAt,saved.version);
    }
    const grantId=newId(),revision=newId(),validUntil=Math.min(b.endAt,final.validUntil);
    const row={id:grantId,bookingId:b.bookingId,bookingRevision:b.revision,childId:b.childId,parentId:b.parentId,day:b.day,digest:mac("classroom-pass-v1",grantId,r.id,b.bookingId),issuedAt:at,expiresAt:Math.min(at+300000,b.endAt),attempts:1,status:"redeemed",claimId:null,issuerId:r.staffId,grantRevision:revision,sessionDigest,validUntil,memberUntil:final.validUntil};
    const attended={...b,bookingStatus:"attended",revision,updatedAt:at};
    // The release and replacement attendance are persisted together only after code verification.
    const next={...s,bookings:walkIn?[...s.bookings,attended]:s.bookings.map(x=>x.bookingId===b.bookingId?attended:x),n5:[...staffAudit(s),...(walkIn?[{key:digest(["classroom-walk-in",r.id,b.bookingId]),fingerprint:digest([r.id,b.bookingId,b.childId]),bookingId:b.bookingId,childId:b.childId,actorId:r.staffId,kind:"walk-in",at,revision,reason:"Student joined using the shared classroom code"}]:[]),{key:digest(["classroom-checkin",grantId]),fingerprint:digest([r.id,b.bookingId,b.childId]),bookingId:b.bookingId,childId:b.childId,actorId:grantId,kind:"verified-check-in",at,revision,reason:""}],checkins:[...codes(s).map(x=>x.bookingId===b.bookingId?revokeCheckin(x):x),row]};
    const prepared=activateLearning?prepareLearning(next,attended,revision,validUntil,at):{state:next,endsAt:null};
    const saved=await repository.compareAndSet(snap.version,prepared.state);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
    return receipt(b,validUntil,prepared.endsAt,saved.version);
   }
   return fail("CLASSROOM_CHANGED");
  }catch{return fail("CLASSROOM_UNAVAILABLE");}
 }
 return {join};
}
