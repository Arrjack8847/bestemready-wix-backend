import {extensionSeats} from "./booking/learning-extensions.js";
// C6: recorded outcomes and forward-looking operational planning, never retrospective capacity estimates.
import {DAY,HOUR,businessDay,dayStart,slot,POLICY} from "./booking/policy.js";
import {createSchedulingRepository,validateSchedule} from "./booking/repository.js";
import {hoursForDay} from "./booking/centre-hours.js";
import {capacityFor} from "./booking/centre-capacity.js";
import {n4,reservedOffers} from "./booking/automation-state.js";
import {roster} from "./booking/instructors.js";
import {inventory,kinds} from "./booking/equipment.js";
import {learningRows} from "./booking/learning-state.js";
const count=(a,f)=>a.filter(f).length,percent=(n,d)=>d?Math.round(n/d*1000)/10:null;
const present=b=>["attended","checked-out"].includes(b.bookingStatus);
const fail=status=>({ok:false,status});
export function projectCentreAnalytics(s,now,days){
 validateSchedule(s);if(![7,30].includes(days))throw Error("INVALID_PERIOD");
 const today=dayStart(businessDay(now)),from=today-days*DAY,bookings=s.bookings.filter(b=>b.activity==="robotics"),r=roster(s),e=inventory(s),wait=n4(s).waitlist,learning=new Set(learningRows(s).filter(x=>x.startedAt!==null&&x.startedAt<=now).map(x=>x.bookingId));
 const history=Array.from({length:days},(_,i)=>{
  const day=businessDay(from+i*DAY),b=bookings.filter(x=>x.day===day),attended=count(b,present),noShow=count(b,x=>x.bookingStatus==="no-show"),excused=count(b,x=>x.bookingStatus==="excused"),cancelled=count(b,x=>x.bookingStatus==="cancelled"),unresolved=count(b,x=>["booked","held-unpaid"].includes(x.bookingStatus));
  return {day,records:b.length,attended,noShow,excused,cancelled,unresolved,learningStarted:count(b,x=>learning.has(x.bookingId))};
 });
 const totals=Object.fromEntries(["records","attended","noShow","excused","cancelled","unresolved","learningStarted"].map(k=>[k,history.reduce((n,x)=>n+x[k],0)]));
 const future=Array.from({length:7},(_,i)=>{
  const day=businessDay(today+i*DAY),slots=hoursForDay(s,day).map(h=>slot(day,h,"robotics")).filter(x=>x.startAt>now);
  let seats=0,booked=0,held=0,reserved=0,staffed=0,kitAllocations=0,computerAllocations=0,workstationAllocations=0;
  for(const t of slots){
   const hour=(t.startAt-dayStart(day))/HOUR,b=bookings.filter(x=>x.startAt===t.startAt);
   seats+=capacityFor(s,t);booked+=count(b,x=>x.bookingStatus==="booked");held+=count(b,x=>x.bookingStatus==="held-unpaid");reserved+=reservedOffers(s,t)+extensionSeats(s,t);
   if(r.assignments.some(a=>a.day===day&&a.hour===hour))staffed++;
   for(const a of e.allocations.filter(a=>a.day===day&&a.hour===hour)){const k=e.assets.find(p=>p.id===a.assetId)?.kind;if(k==="robotics-kit")kitAllocations++;else if(k==="computer")computerAllocations++;else if(k==="workstation")workstationAllocations++;}
  }
  return {day,sessions:slots.length,seats,booked,held,reserved,staffed,kitAllocations,computerAllocations,workstationAllocations};
 });
 const planning=Object.fromEntries(["sessions","seats","booked","held","reserved","staffed","kitAllocations","computerAllocations","workstationAllocations"].map(k=>[k,future.reduce((n,x)=>n+x[k],0)]));
 const inPlan=x=>{const start=dayStart(x.day)+x.hour*HOUR;return start>now&&start<today+7*DAY;};
 return {policy:"centre-operational-analytics-v1",timeZone:POLICY.timeZone,observedAt:now,days,history,totals,attendanceRate:percent(totals.attended,totals.attended+totals.noShow),future,planning,bookingFillRate:percent(planning.booked,planning.seats),reservedFillRate:percent(planning.booked+planning.held+planning.reserved,planning.seats),staffCoverage:percent(planning.staffed,planning.sessions),queued:count(wait,w=>w.activity==="robotics"&&w.status==="queued"&&w.startAt>now),activeOffers:count(wait,w=>w.activity==="robotics"&&w.status==="offered"&&w.expiresAt>now),instructors:r.profiles.map(p=>({name:p.name,role:p.role,active:p.active,assignedHours:count(r.assignments,a=>a.instructorId===p.id&&inPlan(a))})),equipment:kinds.map(kind=>({kind,available:count(e.assets,a=>a.kind===kind&&a.status==="available"),maintenance:count(e.assets,a=>a.kind===kind&&a.status==="maintenance"),retired:count(e.assets,a=>a.kind===kind&&a.status==="retired"),allocatedHours:count(e.allocations,a=>inPlan(a)&&e.assets.some(p=>p.id===a.assetId&&p.kind===kind))}))};
}
export async function adminCentreAnalytics({input,db,clock,resolveStaff}){
 if(!input||Object.keys(input).length!==2||input.action!=="centre-analytics"||![7,30].includes(input.days))return fail("INVALID_INPUT");
 try{const a=await resolveStaff();if(!a?.permissions?.includes("schedule:read"))return fail("ADMIN_ACCESS_REQUIRED");const repo=createSchedulingRepository({db,clock:clock.now}),s=await repo.read(),now=clock.now(),analytics=projectCentreAnalytics(s.state,now,input.days),fresh=await repo.read(),b=await resolveStaff();if(b?.staffId!==a.staffId||b.version!==a.version||!b.permissions?.includes("schedule:read"))return fail("ADMIN_ACCESS_REQUIRED");if(fresh.version!==s.version||JSON.stringify(fresh.state)!==JSON.stringify(s.state))return fail("CENTRE_ANALYTICS_CHANGED");return {ok:true,status:"CENTRE_ANALYTICS",analytics};}catch{return fail("CENTRE_ANALYTICS_UNAVAILABLE");}
}
