import {extensionSeats,extensionOverlap,reservedExtensionSlots} from "./learning-extensions.js";
import {capacityFor,capacityOverrideFor} from "./centre-capacity.js";
// B3: identical capacity and overlap rules for display and reservation admission.
import {POLICY} from "./policy.js";
import {hasQueue,reservedOffers,n4} from "./automation-state.js";
export const occupying=b=>b.bookingStatus!=="cancelled";
export const overlaps=(a,b)=>a.startAt<b.endAt&&b.startAt<a.endAt;
function remainingFromCount(state,target,queued,occupied){
 if(queued)return 0;
 const capacity=capacityFor(state,target);
 if(occupied>capacity&&!capacityOverrideFor(state,target))throw Error("INVALID_CAPACITY");
 return Math.max(0,capacity-occupied);
}
export function remainingSeats(state,target){
 if(hasQueue(state,target))return 0;
 const occupied=state.bookings.filter(b=>occupying(b)&&b.activity===target.activity&&b.startAt===target.startAt).length+reservedOffers(state,target)+extensionSeats(state,target);
 return remainingFromCount(state,target,false,occupied);
}
// Read-only projection over a validated, unchanged request-local schedule.
// Admission still uses remainingSeats on the live CAS snapshot.
export function createAvailabilitySeatReader(state){
 const counts=new Map(),queued=new Set();
 const key=x=>x.activity+"/"+x.startAt;
 const add=x=>{const k=key(x);counts.set(k,(counts.get(k)??0)+1);};
 for(const b of state.bookings)if(occupying(b))add(b);
 for(const w of n4(state).waitlist){
  if(w.status==="queued")queued.add(key(w));
  if(w.status==="offered")add(w);
 }
 for(const x of reservedExtensionSlots(state))add(x);
 return target=>remainingFromCount(state,target,queued.has(key(target)),counts.get(key(target))??0);
}
export function bookingConflict(state,target,studentId,now){
 const owned=state.bookings.filter(b=>occupying(b)&&b.childId===studentId);
 if(extensionOverlap(state,target,studentId)||owned.some(b=>overlaps(b,target)))return "OVERLAPPING_BOOKING";
 if(owned.filter(b=>["booked","held-unpaid"].includes(b.bookingStatus)&&b.startAt>now).length>=POLICY.maxUpcoming)return "UPCOMING_LIMIT";
 if(remainingSeats(state,target)<=0)return "SLOT_FULL";
 return null;
}
