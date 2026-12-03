import {extensionSeats} from "./booking/learning-extensions.js";
// A4: protected, read-only Robotics schedule projection from the canonical Wix aggregate.
import {createSchedulingRepository} from "./booking/repository.js";
import {POLICY,dayStart,slot} from "./booking/policy.js";
import {n4} from "./booking/automation-state.js";
const statuses=["all","booked","cancelled","attended","no-show","excused","checked-out","held-unpaid"];
const fail=status=>({ok:false,status});
export async function dispatchAdminBookings({input,db,clock,resolveStaff}){
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==4||input.action!=="bookings"||!statuses.includes(input.filter)||!Number.isInteger(input.page)||input.page<1||input.page>100||!Object.hasOwn(input,"day"))return fail("INVALID_INPUT");
 try{dayStart(input.day);}catch{return fail("INVALID_INPUT");}
 try{
  const repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read(),fresh=await repo.read(),again=await resolveStaff();
  if(!again||again.staffId!==actor.staffId||again.version!==actor.version)return fail("ADMIN_ACCESS_REQUIRED");
  if(snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))return fail("BOOKINGS_CHANGED");
  const observedAt=clock.now();if(!Number.isSafeInteger(observedAt)||observedAt<=0)throw Error("INVALID_CLOCK");
  const bookings=snap.state.bookings.filter(b=>b.activity==="robotics"&&b.day===input.day),wait=n4(snap.state).waitlist.filter(w=>w.activity==="robotics"&&w.day===input.day);
  const slots=POLICY.openHours.map(hour=>{
   const {startAt,endAt}=slot(input.day,hour,"robotics"),occupied=bookings.filter(b=>b.startAt===startAt&&b.bookingStatus!=="cancelled").length+extensionSeats(snap.state,{activity:"robotics",startAt}),reserved=wait.filter(w=>w.startAt===startAt&&w.status==="offered").length;
   return {startAt,endAt,capacity:POLICY.capacityPerActivity,occupied,reserved,remaining:POLICY.capacityPerActivity-occupied-reserved,queued:wait.filter(w=>w.startAt===startAt&&w.status==="queued").length};
  });
  const matched=bookings.filter(b=>input.filter==="all"||b.bookingStatus===input.filter).sort((a,b)=>a.startAt-b.startAt||a.bookingId.localeCompare(b.bookingId));
  const items=matched.slice((input.page-1)*10,input.page*10).map(b=>({bookingId:b.bookingId,studentId:b.childId,startAt:b.startAt,endAt:b.endAt,status:b.bookingStatus}));
  return {ok:true,status:"ADMIN_BOOKINGS",day:input.day,page:input.page,observedAt,total:matched.length,slots,items};
 }catch{return fail("BOOKINGS_UNAVAILABLE");}
}
