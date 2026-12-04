import {withManualAction,manualActions} from "./manual-actions.js";
import {withinCentreHours} from "./centre-hours.js";
import {withBookingNotice} from "./booking-notices.js";
// B2: same canonical aggregate, one CAS for booking and replay receipt. No new payment.
import {createHash,randomUUID} from "node:crypto";
import {createSchedulingRepository} from "./repository.js";
import {slot,canBookSlot,businessDay,isQaNoonSlot} from "./policy.js";
import {bookingConflict} from "./booking-rules.js";
import {effectiveEligibility} from "./automation-state.js";
import {readInitialMembership} from "../membership-status.js";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const projection=b=>({bookingId:b.bookingId,day:b.day,startAt:b.startAt,endAt:b.endAt,activity:b.activity,bookingStatus:b.bookingStatus});
export async function createParentBooking({input,db,crypto,clock,parentId,studentId,accountId,authority,staffAudit}){
 if(!exact(input,["action","day","hour","requestId"])||input.action!=="parent-booking-create"||typeof input.requestId!=="string"||! /^[a-zA-Z0-9_-]{16,128}$/.test(input.requestId))return reply(400,"INVALID_INPUT");
 let target;try{target=slot(input.day,input.hour,"robotics");}catch{return reply(400,"INVALID_SLOT");}
 const temporary=isQaNoonSlot(input.day,input.hour,"robotics");
 // The one-off current-hour booking is staff-only; never expose a new student self-booking rule.
 if(temporary&&!staffAudit)return reply(400,"INVALID_SLOT");
 // Permit staff to reserve a currently active slot for the owner\u2019s one-day QA acceptance session only.
 const qaStaffWalkIn=Boolean(staffAudit)&&input.day==="2026-12-04";
 const bookable=now=>temporary?canBookSlot(target,now,{walkIn:true}):canBookSlot(target,now)||(qaStaffWalkIn&&canBookSlot(target,now,{walkIn:true}));
 const repo=createSchedulingRepository({db,clock:clock.now});
 const key=hash([parentId,input.requestId]),fingerprint=hash(["book",studentId,null,null,input.day,input.hour,"robotics"]);
 async function owns(){
  if(await authority()!==parentId)return false;
  // Independent strong reads can run together; the surrounding authority checks remain unchanged.
  const [child,account]=await Promise.all([db.get("Children",studentId),db.get("M1StudentAccounts",accountId)]);
  return child?.childId===studentId&&ref(child.parentId)===parentId&&child.accountStatus==="preview-test"&&account?.studentId===studentId&&account.accountStatus==="preview-test"&&await authority()===parentId;
 }
 async function replay(state){
  const r=state.commands?.find(c=>c.key===key);
  if(!r)return null;
  if(r.fingerprint!==fingerprint||staffAudit&&!manualActions(state).some(a=>a.key===key&&a.staffId===staffAudit.staffId&&a.reason===staffAudit.reason))return reply(409,"REQUEST_ID_CONFLICT");
  const b=state.bookings.find(b=>b.bookingId===r.bookingId&&b.childId===studentId&&b.parentId===parentId);
  if(!b||!await owns())return reply(409,"COMMIT_UNCONFIRMED");
  return reply(200,"ALREADY_COMMITTED",{booking:projection(b)});
 }
 try{
  for(let i=0;i<8;i++){
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const snap=await repo.read(),s=snap.state;
   const prior=await replay(s);if(prior)return prior;
   const membership=await readInitialMembership({db,crypto,clock,studentId,accountId});
   const now=clock.now(),eligibility=effectiveEligibility(s,{childId:studentId,parentId},{membership:membership.status==="active"?"active":"inactive",deposit:"clear"},now);
   if(eligibility.membership!=="active"||target.endAt>membership.expiresAt)return reply(403,"MEMBERSHIP_REQUIRED");
   if(eligibility.deposit!=="clear")return reply(403,"DEPOSIT_REQUIRED");
   if((!bookable(now)||!withinCentreHours(s,target)))return reply(400,"INVALID_SLOT");
   const conflict=bookingConflict(s,target,studentId,now);if(conflict)return reply(409,conflict);
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const final=await readInitialMembership({db,crypto,clock,studentId,accountId});
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const at=clock.now();
   if(final.status!=="active"||at>=final.expiresAt||target.endAt>final.expiresAt)return reply(403,"MEMBERSHIP_REQUIRED");
   if(at<now||businessDay(at)!==businessDay(now)||(!bookable(at)||!withinCentreHours(s,target)))return reply(409,"SLOT_CHANGED");
   const finalEligibility=effectiveEligibility(s,{childId:studentId,parentId},{membership:"active",deposit:"clear"},at);
   if(finalEligibility.membership!=="active")return reply(403,"MEMBERSHIP_REQUIRED");
   if(finalEligibility.deposit!=="clear")return reply(403,"DEPOSIT_REQUIRED");
   const finalConflict=bookingConflict(s,target,studentId,at);if(finalConflict)return reply(409,finalConflict);
   const b={...target,bookingId:randomUUID(),childId:studentId,parentId,revision:randomUUID(),bookingStatus:"booked",createdAt:at,updatedAt:at};
   const result=await repo.compareAndSet(snap.version,withBookingNotice(withManualAction({...s,bookings:[...s.bookings,b],commands:[...(s.commands??[]),{key,fingerprint,bookingId:b.bookingId,at}]},staffAudit,key,b),"booking-confirmed",b,at));
   if(result.status==="conflict")continue;
   const confirmed=await replay((await repo.read()).state);
   return confirmed??reply(409,"COMMIT_UNCONFIRMED");
  }
  return reply(409,"BOOKING_BUSY");
 }catch{return reply(503,"SCHEDULING_UNAVAILABLE");}
}
