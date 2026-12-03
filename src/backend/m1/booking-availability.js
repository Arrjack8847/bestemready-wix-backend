// B1 read-only projection from the existing combined Nizar scheduling authority.
// Historical Drone records retain their original schema and capacity pool.
import {POLICY,DAY,HOUR,businessDay,dayStart,slot,canBookSlot} from "./booking/policy.js";
import {validateBooking,isChildId} from "./booking/contract.js";
import {readInitialMembership} from "./membership-status.js";
const COLLECTION="NizarSchedulingPreview",RECORD="combined-scheduling-preview-v1";
const occupied=b=>b.bookingStatus!=="cancelled";
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
export function projectAvailability(state,now,membership){
 if(state?.scope!==RECORD||!Array.isArray(state.bookings)||state.bookings.length>1000||state.bookings.some(b=>!validateBooking(b)||b.createdAt>now||b.updatedAt>now)||new Set(state.bookings.map(b=>b.bookingId)).size!==state.bookings.length)throw Error("INVALID_SCHEDULE");
 const queue=state.n4?.waitlist??[];
 if(!Array.isArray(queue)||queue.length>2000||new Set(queue.map(w=>w.id)).size!==queue.length)throw Error("INVALID_WAITLIST");
 const counts=new Map(),queued=new Set(),active=new Set();
 const add=(activity,t)=>{const k=activity+"/"+t,n=(counts.get(k)??0)+1;if(n>POLICY.capacityPerActivity)throw Error("INVALID_CAPACITY");counts.set(k,n);};
 for(const b of state.bookings.filter(occupied))add(b.activity,b.startAt);
 for(const w of queue){
  if(!w||!id(w.id)||!isChildId(w.childId)||!isChildId(w.parentId)||!Number.isSafeInteger(w.joinedAt)||w.joinedAt<=0||w.joinedAt>now||w.joinedAt>=w.startAt||!["queued","offered","accepted","declined","expired","ineligible"].includes(w.status))throw Error("INVALID_WAITLIST");
  const s=slot(w.day,(w.startAt-dayStart(w.day))/HOUR,w.activity);if(s.endAt!==w.endAt)throw Error("INVALID_WAITLIST_SLOT");
  if(!["queued","offered"].includes(w.status))continue;
  const key=w.activity+"/"+w.startAt,a=w.childId+"/"+key;if(active.has(a))throw Error("DUPLICATE_WAITLIST");active.add(a);
  if(w.status==="queued"){queued.add(key);continue;}
  if(!Number.isSafeInteger(w.offeredAt)||w.offeredAt<w.joinedAt||w.offeredAt>now||w.offeredAt>=w.startAt||w.expiresAt!==Math.min(w.offeredAt+POLICY.offerMs,w.startAt))throw Error("INVALID_OFFER");
  // Keep expired offers reserved until the canonical worker advances them.
  add(w.activity,w.startAt);
 }
 const days=[],today=dayStart(businessDay(now));
 for(let d=0;d<=POLICY.advanceDays;d++){
  const day=businessDay(today+d*DAY),slots=[];
  for(const hour of POLICY.openHours){
   const s=slot(day,hour,"robotics");if(!canBookSlot(s,now))continue;
   const k=s.activity+"/"+s.startAt;
   slots.push({hour,startAt:s.startAt,endAt:s.endAt,remaining:queued.has(k)?0:POLICY.capacityPerActivity-(counts.get(k)??0),withinMembership:membership.status==="active"&&s.endAt<=membership.expiresAt});
  }
  days.push({day,slots});
 }
 return {timeZone:POLICY.timeZone,activity:"robotics",capacity:POLICY.capacityPerActivity,advanceDays:POLICY.advanceDays,serverNow:now,membershipStatus:membership.status,days};
}
export async function readBookingAvailability({db,crypto,clock,studentId,accountId}){
 const row=await db.get(COLLECTION,RECORD);
 if(row&&(row.environment!=="private-preview"||typeof row.stateVersion!=="string"||!row.stateVersion||typeof row.stateJson!=="string"||Buffer.byteLength(row.stateJson)>200000))throw Error("INVALID_SCHEDULE_ROW");
 const state=row?JSON.parse(row.stateJson):{scope:RECORD,bookings:[],commands:[]};
 const membership=await readInitialMembership({db,crypto,clock,studentId,accountId});
 const fresh=await db.get(COLLECTION,RECORD);
 if(row?(!fresh||fresh.stateVersion!==row.stateVersion||fresh.stateJson!==row.stateJson):fresh!==null)throw Error("SCHEDULE_CHANGED");
 const now=clock.now();
 if(membership.status==="active"&&now>=membership.expiresAt)membership.status="expired";
 return projectAvailability(state,now,membership);
}
