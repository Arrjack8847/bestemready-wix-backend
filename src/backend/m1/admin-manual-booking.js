import {account,clean} from "./admin-students.js";
import {nicknameRecordId} from "./student-registration.js";
import {NOTICE_VERSION} from "./parent-auth/family-preview.js";
import {readInitialMembership} from "./membership-status.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {createParentBooking} from "./booking/create-booking.js";
import {rescheduleParentBooking} from "./booking/reschedule-booking.js";
import {advanceWaitlist} from "./booking/waitlist.js";
import {slot,canCancel} from "./booking/policy.js";
import {validStaffReason,manualRequestId} from "./booking/manual-actions.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v)),id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(x),nick=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(x);
const ref=x=>typeof x==="string"?x:x?._id??x?.id,epoch=x=>Date.parse(typeof x==="string"?x:x?.$date),fail=status=>({ok:false,status});
const allowed=a=>a?.permissions?.includes("schedule:read")&&a.permissions.includes("schedule:walk-in");
export async function adminManualBooking({input,db,clock,resolveStaff,membershipCryptoFor}){
 const view=input?.action==="manual-booking-context",create=input?.action==="manual-booking-create",move=input?.action==="manual-booking-reschedule";
 if(!(view&&exact(input,["action","nickname"])||create&&exact(input,["action","nickname","day","hour","requestId","reason"])||move&&exact(input,["action","nickname","day","hour","requestId","reason","bookingId","revision"]))||!nick(input.nickname)||!view&&(!id(input.requestId)||!validStaffReason(input.reason))||move&&(!id(input.bookingId)||!id(input.revision)))return fail("INVALID_INPUT");
 if(!view)try{slot(input.day,input.hour,"robotics");}catch{return fail("INVALID_SLOT");}
 try{
 const actor=await resolveStaff();if(!allowed(actor))return fail("ADMIN_ACCESS_REQUIRED");
 const crypto=await membershipCryptoFor(),accountId=nicknameRecordId(input.nickname),a=await account(db,accountId);
 if(!a)return fail("STUDENT_NOT_FOUND");const student=clean(a,clock.now()),studentId=a.studentId;
 const child=await db.get("Children",studentId),parentId=ref(child?.parentId);
 if(!/^qa-j2-[a-f0-9]{64}$/.test(parentId??""))return fail("FAMILY_LINK_REQUIRED");
 const authority=async()=>{
 const b=await resolveStaff();if(!allowed(b)||b.staffId!==actor.staffId||b.version!==actor.version)return null;
 const [fresh,c,p,consent,grant]=await Promise.all([account(db,accountId),db.get("Children",studentId),db.get("Parents",parentId),db.get("PrivacyConsents",parentId+"-consent"),db.get("SandboxBillingState","membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",studentId))]);
 if(JSON.stringify(fresh)!==JSON.stringify(a)||c?.childId!==studentId||c.accountStatus!=="preview-test"||ref(c.parentId)!==parentId||p?.parentId!==parentId||p.accountStatus!=="preview-test"||p.emailVerified!==true||p.email!==parentId+"@example.invalid"||ref(consent?.parentId)!==parentId||consent.noticeVersion!==NOTICE_VERSION||!Number.isFinite(epoch(consent.acceptedAt))||epoch(consent.acceptedAt)>clock.now()||!grant||grant.environment!=="sandbox-qa")return null;
 const m=JSON.parse(grant.stateJson);if(m.parentId!==parentId||m.studentId!==studentId||m.accountId!==accountId)return null;
 return parentId;
 };
 if(await authority()!==parentId)return fail("FAMILY_LINK_REQUIRED");
 if(view){
 const repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read(),m=await readInitialMembership({db,crypto,clock,studentId,accountId}),now=clock.now();
 const bookings=snap.state.bookings.filter(b=>b.childId===studentId&&b.parentId===parentId&&b.activity==="robotics"&&b.bookingStatus==="booked"&&b.startAt>now).sort((a,b)=>a.startAt-b.startAt).map(b=>({bookingId:b.bookingId,revision:b.revision,day:b.day,startAt:b.startAt,endAt:b.endAt,canReschedule:canCancel(b.startAt,now)}));
 if((await repo.read()).version!==snap.version||await authority()!==parentId)return fail("BOOKINGS_CHANGED");
 return {ok:true,status:"MANUAL_BOOKING_CONTEXT",student,membershipStatus:m.status,expiresAt:m.expiresAt,observedAt:now,bookings};
 }
 const requestId=manualRequestId(actor.staffId,input.requestId),command={action:create?"parent-booking-create":"parent-booking-reschedule",day:input.day,hour:input.hour,requestId,...(move?{bookingId:input.bookingId,revision:input.revision}:{})};
 const result=await (create?createParentBooking:rescheduleParentBooking)({input:command,db,crypto,clock,parentId,studentId,accountId,authority,staffAudit:{staffId:actor.staffId,reason:input.reason}});
 if(result.body.ok&&move)try{await advanceWaitlist({db,crypto,clock});}catch{}
 return result.body;
 }catch{return fail("MANUAL_BOOKING_UNAVAILABLE");}
}
