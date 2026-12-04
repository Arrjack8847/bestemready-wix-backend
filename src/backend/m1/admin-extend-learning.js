import {createSchedulingRepository} from "./booking/repository.js";
import {extensions,validExtensionReason} from "./booking/learning-extensions.js";
import {learningRows} from "./booking/learning-state.js";
import {codes} from "./booking/checkin-state.js";
import {slot,dayStart,HOUR} from "./booking/policy.js";
import {withinCentreHours} from "./booking/centre-hours.js";
import {bookingConflict} from "./booking/booking-rules.js";
import {digest,effectiveEligibility} from "./booking/automation-state.js";
import {checkinContext} from "./admin-checkins.js";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(x),fail=status=>({ok:false,status});
export async function adminExtendLearning({input,db,clock,resolveStaff,membershipCryptoFor}){
 if(!input||Object.keys(input).length!==7||input.action!=="extend-learning"||![input.bookingId,input.revision,input.requestId].every(id)||![15,30,60].includes(input.minutes)||!validExtensionReason(input.reason)||!Number.isSafeInteger(input.expectedEnd))return fail("INVALID_INPUT");
 try{
 const actor=await resolveStaff();if(!actor?.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 const auth=async()=>{const a=await resolveStaff();return a?.staffId===actor.staffId&&a.version===actor.version&&a.permissions?.includes("schedule:attendance");};
 const crypto=await membershipCryptoFor(),{readOwner,readEligibility}=checkinContext({db,clock,crypto}),repo=createSchedulingRepository({db,clock:clock.now}),key=digest(["a11",actor.staffId,input.requestId]);
 const result=e=>({ok:true,status:"LEARNING_EXTENDED",bookingId:e.bookingId,endsAt:e.endsAt});
 for(let i=0;i<8;i++){
 const snap=await repo.read(),s=snap.state,now=clock.now(),prior=extensions(s).find(e=>e.key===key);
 if(!await auth())return fail("ADMIN_ACCESS_REQUIRED");
 if(prior)return prior.bookingId===input.bookingId&&prior.revision===input.revision&&prior.reason===input.reason&&prior.previousEnd===input.expectedEnd&&prior.endsAt-prior.previousEnd===input.minutes*60000?result(prior):fail("REQUEST_ID_CONFLICT");
 const b=s.bookings.find(b=>b.bookingId===input.bookingId&&b.revision===input.revision&&b.activity==="robotics"&&b.bookingStatus==="attended"),r=learningRows(s).find(r=>r.bookingId===input.bookingId);
 if(!b||!r||r.passRevision!==b.revision||r.endedAt!==null||r.startedAt===null||r.endsAt!==input.expectedEnd||r.endsAt!==b.endAt||now>=r.endsAt||now<r.startedAt)return fail("EXTENSION_NOT_RUNNING");
 if(extensions(s).some(e=>e.bookingId===b.bookingId))return fail("EXTENSION_ALREADY_GRANTED");
 const c=codes(s).find(c=>c.bookingId===b.bookingId&&c.status==="redeemed"&&c.grantRevision===b.revision&&c.validUntil===r.endsAt);
 if(!c)return fail("CHECKIN_REQUIRED");
 let target;try{target=slot(b.day,(b.endAt-dayStart(b.day))/HOUR,"robotics");}catch{return fail("EXTENSION_CLOSED");}
 if(!withinCentreHours(s,target))return fail("EXTENSION_CLOSED");
 const endsAt=r.endsAt+input.minutes*60000;
 const conflict=bookingConflict(s,target,b.childId,now);if(conflict)return fail(conflict);
 const owner=await readOwner(b.childId,b.parentId),eligibility=owner&&await readEligibility(owner);
 if(!owner||!eligibility||eligibility.validUntil!==c.memberUntil||endsAt>c.memberUntil||effectiveEligibility(s,owner,{...eligibility,deposit:"clear"},now).membership!=="active")return fail("MEMBERSHIP_REQUIRED");
 const again=await readOwner(b.childId,b.parentId),fresh=again&&await readEligibility(again);
 if(!await auth())return fail("ADMIN_ACCESS_REQUIRED");
 const at=clock.now();
 if(!again||JSON.stringify(owner)!==JSON.stringify(again)||effectiveEligibility(s,again,fresh,at).membership!=="active"||fresh?.validUntil!==c.memberUntil||at<now||at>=r.endsAt)return fail("EXTENSION_CHANGED");
 const e={bookingId:b.bookingId,revision:b.revision,key,staffId:actor.staffId,reason:input.reason,at,previousEnd:r.endsAt,endsAt};
 const saved=await repo.compareAndSet(snap.version,{...s,learningExtensions:[...extensions(s),e]});
 if(saved.status==="conflict")continue;
 const confirmed=extensions((await repo.read()).state).find(x=>x.key===key);return confirmed&&JSON.stringify(confirmed)===JSON.stringify(e)&&await auth()?result(confirmed):fail("COMMIT_UNCONFIRMED");
 }return fail("EXTENSION_CHANGED");
 }catch{return fail("EXTENSION_UNAVAILABLE");}
}
