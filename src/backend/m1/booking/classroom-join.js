// CI-N4: one canonical scheduling CAS for attendance, audit and session-bound pass.
import {createHmac,randomUUID} from "node:crypto";
import {activeClassroom} from "./classroom-session.js";
import {classroomCodeMatches} from "./classroom-code.js";
import {effectiveEligibility,digest} from "./automation-state.js";
import {isChildId} from "./contract.js";
import {bookingConflict} from "./booking-rules.js";
import {withinCentreHours} from "./centre-hours.js";
import {canBookSlot} from "./policy.js";
import {codes} from "./checkin-state.js";
import {staffAudit} from "./staff-state.js";
import {learningRows} from "./learning-state.js";
import {revokeCheckin} from "./checkin-service.js";
const fail=status=>({ok:false,status});
const key=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const validActor=a=>a&&isChildId(a.childId)&&/^s1-[a-f0-9]{64}$/.test(a.accountId??"")&&typeof a.sessionToken==="string"&&/^[a-zA-Z0-9_-]{43}$/.test(a.sessionToken)&&typeof a.sessionVersion==="string"&&a.sessionVersion;
const sameActor=(a,b)=>validActor(b)&&a.childId===b.childId&&a.accountId===b.accountId&&a.sessionToken===b.sessionToken&&a.sessionVersion===b.sessionVersion;
const current=(b,now)=>b.activity==="robotics"&&now>=b.startAt&&now<b.endAt&&["booked","attended"].includes(b.bookingStatus);
export function createClassroomJoin({repository,resolveStudent,readOwner,readEligibility,rate,secret,passSecret,clock=Date.now,newId=randomUUID}){
 if(!key(secret)||!key(passSecret))throw Error("CLASSROOM_JOIN_DISABLED");
 const mac=(purpose,...v)=>createHmac("sha256",Buffer.from(passSecret,"hex")).update(JSON.stringify([purpose,...v])).digest("hex");
 async function join(plain){
  if(typeof plain!=="string"||!/^\d{6}$/.test(plain))return fail("INVALID_INPUT");
  try{
   const a=await resolveStudent();if(!validActor(a))return fail("STUDENT_AUTH_REQUIRED");
   const sessionDigest=mac("pass-session-v1",a.sessionToken);
   let charged=false,original,walkInId,walkInRevision;
   for(let retry=0;retry<8;retry++){
    const snap=await repository.read(),s=snap.state,now=clock();
    let b=s.bookings.find(x=>x.childId===a.childId&&current(x,now));
    const r=activeClassroom(s,now),walkIn=!b;
    if(walkIn){
     if(!r?.codeState)return fail("CLASSROOM_NOT_OPEN");
     const target={activity:"robotics",day:r.day,startAt:r.startAt,endAt:r.endAt};
     if(!canBookSlot(target,now,{walkIn:true})||!withinCentreHours(s,target))return fail("CLASSROOM_NOT_OPEN");
     const conflict=bookingConflict(s,target,a.childId,now);if(conflict)return fail(conflict);
     const owner=await readOwner(a.childId,undefined);
     if(owner?.childId!==a.childId||!isChildId(owner.parentId)||owner.accountId!==a.accountId)return fail("CLASSROOM_BOOKING_REQUIRED");
     walkInId??=newId();walkInRevision??=newId();
     b={...target,bookingId:walkInId,revision:walkInRevision,childId:a.childId,parentId:owner.parentId,bookingStatus:"booked",createdAt:now,updatedAt:now};
    }
    const active=codes(s).find(x=>x.bookingId===b.bookingId&&x.status!=="revoked");
    const audit=staffAudit(s).find(x=>x.bookingId===b.bookingId&&["manual-attendance","verified-check-in"].includes(x.kind));
    // An existing pass may be recovered by its original authenticated session,
    // even after classroom close. Never switch devices using a shared code.
    const existing=b.bookingStatus==="attended"&&audit&&active?.status==="redeemed"&&active.grantRevision===b.revision&&active.sessionDigest===sessionDigest&&active.validUntil>now;
    if(b.bookingStatus==="attended"&&!existing)return fail("CLASSROOM_STAFF_REQUIRED");
    if(!existing){
     if(!r?.codeState||r.startAt!==b.startAt||r.endAt!==b.endAt||r.day!==b.day)return fail("CLASSROOM_NOT_OPEN");
     if(learningRows(s).some(x=>x.bookingId===b.bookingId)||audit)return fail("CLASSROOM_STAFF_REQUIRED");
     const pin=JSON.stringify([b.bookingId,b.revision,r.id,r.codeState.digests.length,r.codeState.digests.at(-1)]);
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
    if(final.membership!=="active"||final.validUntil!==e.validUntil||!current(b,at)||at>=final.validUntil)return fail("CLASSROOM_CHANGED");
    if(walkIn){
     if(final.deposit!=="clear")return fail("DEPOSIT_REQUIRED");
     if(final.validUntil<b.endAt)return fail("MEMBERSHIP_REQUIRED");
     if(!canBookSlot(b,at,{walkIn:true})||!withinCentreHours(s,b))return fail("CLASSROOM_NOT_OPEN");
     const conflict=bookingConflict(s,b,a.childId,at);if(conflict)return fail(conflict);
    }
    if(existing){
     if(active.memberUntil!==final.validUntil||at>=active.validUntil)return fail("CLASSROOM_STAFF_REQUIRED");
     if((await repository.read()).version!==snap.version)continue;
     if(clock()>=active.validUntil)return fail("CLASSROOM_CHANGED");
     return {ok:true,status:"CHECKED_IN",bookingId:b.bookingId,validUntil:active.validUntil};
    }
    if(!classroomCodeMatches({state:s,now:at,sessionId:r.id,plain,secret}))return fail("CLASSROOM_CODE_REFUSED");
    const grantId=newId(),revision=newId(),validUntil=Math.min(b.endAt,final.validUntil);
    const row={id:grantId,bookingId:b.bookingId,bookingRevision:b.revision,childId:b.childId,parentId:b.parentId,day:b.day,digest:mac("classroom-pass-v1",grantId,r.id,b.bookingId),issuedAt:at,expiresAt:Math.min(at+300000,b.endAt),attempts:1,status:"redeemed",claimId:null,issuerId:r.staffId,grantRevision:revision,sessionDigest,validUntil,memberUntil:final.validUntil};
    const attended={...b,bookingStatus:"attended",revision,updatedAt:at};
    const next={...s,bookings:walkIn?[...s.bookings,attended]:s.bookings.map(x=>x.bookingId===b.bookingId?attended:x),n5:[...staffAudit(s),{key:digest(["classroom-checkin",grantId]),fingerprint:digest([r.id,b.bookingId,b.childId]),bookingId:b.bookingId,childId:b.childId,actorId:grantId,kind:"verified-check-in",at,revision,reason:""}],checkins:[...codes(s).map(x=>x.bookingId===b.bookingId?revokeCheckin(x):x),row]};
    const saved=await repository.compareAndSet(snap.version,next);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
    return {ok:true,status:"CHECKED_IN",bookingId:b.bookingId,validUntil};
   }
   return fail("CLASSROOM_CHANGED");
  }catch{return fail("CLASSROOM_UNAVAILABLE");}
 }
 return {join};
}
