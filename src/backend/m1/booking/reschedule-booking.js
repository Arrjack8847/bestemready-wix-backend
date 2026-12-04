import {withManualAction,manualActions} from "./manual-actions.js";
import {withinCentreHours} from "./centre-hours.js";
import {withBookingNotice} from "./booking-notices.js";
// B6: cancel the original and create its replacement in ONE canonical CAS.
import {createHash,randomUUID} from "node:crypto";
import {createSchedulingRepository} from "./repository.js";
import {canCancel,canBookSlot,slot,businessDay} from "./policy.js";
import {bookingConflict} from "./booking-rules.js";
import {effectiveEligibility} from "./automation-state.js";
import {readInitialMembership} from "../membership-status.js";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const projection=b=>({bookingId:b.bookingId,day:b.day,startAt:b.startAt,endAt:b.endAt,activity:b.activity,bookingStatus:b.bookingStatus});
export async function rescheduleParentBooking({input,db,crypto,clock,parentId,studentId,accountId,authority,staffAudit}){
 if(!exact(input,["action","bookingId","revision","day","hour","requestId"])||input.action!=="parent-booking-reschedule"||![input.bookingId,input.revision,input.requestId].every(id))return reply(400,"INVALID_INPUT");
 let target;try{target=slot(input.day,input.hour,"robotics");}catch{return reply(400,"INVALID_SLOT");}
 const repo=createSchedulingRepository({db,clock:clock.now}),key=hash([parentId,input.requestId]),fingerprint=hash(["reschedule",studentId,input.bookingId,input.revision,input.day,input.hour,"robotics"]);
 const owned=b=>b.childId===studentId&&b.parentId===parentId&&b.activity==="robotics";
 async function owns(){
  if(await authority()!==parentId)return false;
  const [child,account]=await Promise.all([db.get("Children",studentId),db.get("M1StudentAccounts",accountId)]);
  return child?.childId===studentId&&ref(child.parentId)===parentId&&child.accountStatus==="preview-test"&&account?.studentId===studentId&&account.accountStatus==="preview-test"&&await authority()===parentId;
 }
 async function replay(s){
  const cmd=s.commands?.find(c=>c.key===key);if(!cmd)return null;
  if(cmd.fingerprint!==fingerprint||staffAudit&&!manualActions(s).some(a=>a.key===key&&a.staffId===staffAudit.staffId&&a.reason===staffAudit.reason))return reply(409,"REQUEST_ID_CONFLICT");
  const old=s.bookings.find(b=>b.bookingId===input.bookingId&&owned(b)),b=s.bookings.find(b=>b.bookingId===cmd.bookingId&&owned(b));
  if(!old||old.bookingStatus!=="cancelled"||!b||b.bookingId===old.bookingId||b.startAt!==target.startAt||b.endAt!==target.endAt||!await owns())return reply(409,"COMMIT_UNCONFIRMED");
  return reply(200,"ALREADY_COMMITTED",{booking:projection(b)});
 }
 try{
  for(let i=0;i<8;i++){
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const snap=await repo.read(),s=snap.state,prior=await replay(s);if(prior)return prior;
   const old=s.bookings.find(b=>b.bookingId===input.bookingId&&owned(b));
   if(!old||old.revision!==input.revision||old.bookingStatus!=="booked")return reply(409,"BOOKING_CHANGED");
   if(old.startAt===target.startAt)return reply(400,"SAME_SLOT");
   const now=clock.now();if(!canCancel(old.startAt,now))return reply(409,"RESCHEDULE_CLOSED");
   const m=await readInitialMembership({db,crypto,clock,studentId,accountId});
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const at=clock.now();if(at<now||!canCancel(old.startAt,at))return reply(409,"RESCHEDULE_CLOSED");
   if(businessDay(at)!==businessDay(now)||(!canBookSlot(target,at)||!withinCentreHours(s,target)))return reply(400,"INVALID_SLOT");
   const e=effectiveEligibility(s,{childId:studentId,parentId},{membership:m.status==="active"?"active":"inactive",deposit:"clear"},at);
   if(e.membership!=="active"||at>=m.expiresAt||target.endAt>m.expiresAt)return reply(403,"MEMBERSHIP_REQUIRED");
   if(e.deposit!=="clear")return reply(403,"DEPOSIT_REQUIRED");
   // The old seat is excluded only in the proposed transaction, never in storage before commit.
   const cancelled={...old,bookingStatus:"cancelled",revision:randomUUID(),updatedAt:at};
   const proposed={...s,bookings:s.bookings.map(b=>b.bookingId===old.bookingId?cancelled:b)};
   const conflict=bookingConflict(proposed,target,studentId,at);if(conflict)return reply(409,conflict);
   const b={...target,bookingId:randomUUID(),childId:studentId,parentId,revision:randomUUID(),bookingStatus:"booked",createdAt:at,updatedAt:at};
   const result=await repo.compareAndSet(snap.version,withBookingNotice(withManualAction({...proposed,bookings:[...proposed.bookings,b],commands:[...(s.commands??[]),{key,fingerprint,bookingId:b.bookingId,at}]},staffAudit,key,b,old.bookingId),"booking-rescheduled",b,at));
   if(result.status==="conflict")continue;
   return await replay((await repo.read()).state)??reply(409,"COMMIT_UNCONFIRMED");
  }
  return reply(409,"BOOKING_BUSY");
 }catch{return reply(503,"SCHEDULING_UNAVAILABLE");}
}
