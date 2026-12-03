import {extensionSeats,extensionOverlap} from "./learning-extensions.js";
import {capacityFor} from "./centre-capacity.js";
// B3: identical capacity and overlap rules for display and reservation admission.
import {POLICY} from "./policy.js";
import {hasQueue,reservedOffers} from "./automation-state.js";
export const occupying=b=>b.bookingStatus!=="cancelled";
export const overlaps=(a,b)=>a.startAt<b.endAt&&b.startAt<a.endAt;
export function remainingSeats(state,target){
 if(hasQueue(state,target))return 0;
 const occupied=state.bookings.filter(b=>occupying(b)&&b.activity===target.activity&&b.startAt===target.startAt).length+reservedOffers(state,target)+extensionSeats(state,target);
 if(occupied>capacityFor(state,target))throw Error("INVALID_CAPACITY");
 return capacityFor(state,target)-occupied;
}
export function bookingConflict(state,target,studentId,now){
 const owned=state.bookings.filter(b=>occupying(b)&&b.childId===studentId);
 if(extensionOverlap(state,target,studentId)||owned.some(b=>overlaps(b,target)))return "OVERLAPPING_BOOKING";
 if(owned.filter(b=>["booked","held-unpaid"].includes(b.bookingStatus)&&b.startAt>now).length>=POLICY.maxUpcoming)return "UPCOMING_LIMIT";
 if(remainingSeats(state,target)<=0)return "SLOT_FULL";
 return null;
}
