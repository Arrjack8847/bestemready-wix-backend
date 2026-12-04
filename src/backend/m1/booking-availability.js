import {closures} from "./booking/centre-closures.js";
import {capacityWeek} from "./booking/centre-capacity.js";
import {centreWeek,hoursForDay} from "./booking/centre-hours.js";
// B3: use canonical schedule validation and the same seat count as booking creation.
import {POLICY,DAY,businessDay,dayStart,slot,canBookSlot} from "./booking/policy.js";
import {createSchedulingRepository,validateSchedule} from "./booking/repository.js";
import {createAvailabilitySeatReader} from "./booking/booking-rules.js";
import {readInitialMembership} from "./membership-status.js";
export function projectAvailability(state,now,membership){
 validateSchedule(state);
 if(state.bookings.some(b=>b.createdAt>now||b.updatedAt>now)||(state.n4?.waitlist??[]).some(w=>w.joinedAt>now||(w.offeredAt!==null&&w.offeredAt>now)))throw Error("FUTURE_RECORD");
 const seats=createAvailabilitySeatReader(state),days=[],today=dayStart(businessDay(now));
 for(let d=0;d<=POLICY.advanceDays;d++){
  const day=businessDay(today+d*DAY),slots=[];
  for(const hour of hoursForDay(state,day)){
   const s=slot(day,hour,"robotics");if(!canBookSlot(s,now))continue;
   slots.push({hour,startAt:s.startAt,endAt:s.endAt,remaining:seats(s),withinMembership:membership.status==="active"&&s.endAt<=membership.expiresAt});
  }
  days.push({day,slots});
 }
 return {timeZone:POLICY.timeZone,activity:"robotics",capacity:POLICY.capacityPerActivity,advanceDays:POLICY.advanceDays,serverNow:now,membershipStatus:membership.status,days,...(state.centreHours?{operatingWeek:centreWeek(state)}:{}),...(state.centreCapacity?{capacityWeek:capacityWeek(state)}:{}),...(state.centreClosures?{closures:closures(state).filter(e=>days.some(d=>d.day===e.day)).map(({day,hours})=>({day,hours}))}:{})};
}
export async function readBookingAvailability({db,crypto,clock,studentId,accountId}){
 const repo=createSchedulingRepository({db,clock:clock.now}),snapshot=await repo.read();
 const membership=await readInitialMembership({db,crypto,clock,studentId,accountId});
 const fresh=await repo.read();
 if(fresh.version!==snapshot.version||JSON.stringify(fresh.state)!==JSON.stringify(snapshot.state))throw Error("SCHEDULE_CHANGED");
 const now=clock.now();
 if(membership.status==="active"&&now>=membership.expiresAt)membership.status="expired";
 return projectAvailability(snapshot.state,now,membership);
}
