import {POLICY,slotFor,bookingWindow,membershipStatus} from './booking-fixture.js';
// Isolated server-only fixture; canonical DTOs and actual provider adapters remain pending.
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=error=>({ok:false,error});
const valid=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
function createCentreService({repository,resolvePrincipal,resolveDevice,clock,newId,selectWaiter,timerPolicy,allowAdjustment}){
 const active=(s,student,now)=>{const p=s.periods.filter(x=>x.studentId===student&&membershipStatus(x,s.strikes,student,now)==="active");return p.length===1?p[0]:null};
 const covers=(p,slot)=>p&&slot.startAt>=p.startAt&&slot.endAt<=p.endAtExclusive;
 const booked=(s,slot,now)=>s.bookings.filter(b=>b.slotId===slot.slotId&&["booked","attended","no-show"].includes(b.status)).length+s.offers.filter(o=>o.slotId===slot.slotId&&o.status==="offered"&&now<o.expiresAt).length;
 const conflict=(s,student,slot,now)=>s.bookings.some(b=>b.studentId===student&&["booked","attended"].includes(b.status)&&b.endAt>now&&b.startAt<=slot.endAt&&slot.startAt<=b.endAt);
 const notice=(s,key,studentId,kind)=>s.outbox.push({key,studentId,kind});
 const audit=(s,p,action,targetId,at)=>s.audit.push({actorId:p.id,action,targetId,at});
 const view=g=>({id:g.id,studentId:g.studentId,periodId:g.periodId,attendanceId:g.attendanceId,state:g.state,startsAt:g.startsAt,endsAt:g.endsAt,version:g.version});
 async function tx(actor,key,action,input,role,fn){
  if(!valid(key))return fail("INVALID_REQUEST");
  try{for(let i=0;i<8;i++){
   const p=await resolvePrincipal(actor);if(!p||!valid(p.id)||p.role!==role)return fail("FORBIDDEN");
   if(role==="admin"&&!p.permissions?.includes("centre:operate"))return fail("FORBIDDEN");
   const snap=await repository.read(),s=copy(snap.state);
   const fresh=await resolvePrincipal(actor);if(!fresh||fresh.id!==p.id||fresh.role!==p.role||fresh.version!==p.version||(role==="admin"&&!fresh.permissions?.includes("centre:operate")))return fail("FORBIDDEN");
   const now=clock();if(!Number.isSafeInteger(now)||now<=0)return fail("INVALID_TIME");
   for(const k of ["waitlist","offers","attendance","grants"])s[k]??=[];
   const fingerprint=JSON.stringify([action,input]);const prior=s.commands.find(x=>x.actorId===p.id&&x.role===p.role&&x.key===key);if(prior)return prior.fingerprint===fingerprint?copy(prior.result):fail("CONFLICT");
   const result=await fn(s,p,now);if(!result.ok)return result;
   s.commands.push({actorId:p.id,role:p.role,key,fingerprint,result:copy(result)});
   const saved=await repository.compareAndSet(snap.version,s);if(saved?.status==="conflict")continue;if(saved?.status!=="committed")return fail("PROVIDER_UNVERIFIED");return result;
  }}catch{return fail("PROVIDER_UNVERIFIED")}return fail("CONFLICT");
 }
 function getSlot(i){try{return slotFor(i.day,i.hour,i.activity)}catch{return null}}
 function makeBooking(s,p,slot,studentId){const b={...slot,id:newId(),studentId,periodId:p.id,status:"booked",version:1};s.bookings.push(b);notice(s,`booking:${b.id}`,studentId,"booking-confirmed");return b}
 function join(actor,key,{day,hour,activity}){const i={day,hour,activity};return tx(actor,key,"waitlist.join",i,"student",(s,p,now)=>{
  const slot=getSlot(i),period=active(s,p.id,now);if(!slot||!bookingWindow(slot,now))return fail("INVALID_SLOT");if(!covers(period,slot))return fail("MEMBERSHIP_REQUIRED");if(conflict(s,p.id,slot,now))return fail("POLICY_PENDING");if(booked(s,slot,now)<POLICY.capacity)return fail("SPACE_AVAILABLE");if(s.waitlist.some(x=>x.studentId===p.id&&x.slotId===slot.slotId&&["waiting","offered"].includes(x.status)))return fail("CONFLICT");
  const w={...slot,id:newId(),studentId:p.id,periodId:period.id,status:"waiting",version:1,joinedAt:now};s.waitlist.push(w);return {ok:true,waitlistId:w.id};
 })}
 function offer(actor,key,{day,hour,activity}){const i={day,hour,activity};return tx(actor,key,"waitlist.offer",i,"admin",async(s,p,now)=>{
  const slot=getSlot(i);if(!slot||slot.startAt-now<POLICY.offerMs)return fail("POLICY_PENDING");if(booked(s,slot,now)>=POLICY.capacity)return fail("CAPACITY");
  for(const o of s.offers.filter(o=>o.status==="offered"&&now>=o.expiresAt)){o.status="expired";const w=s.waitlist.find(w=>w.id===o.waitlistId);if(w)w.status="expired"}
  const candidates=s.waitlist.filter(w=>w.slotId===slot.slotId&&w.status==="waiting"&&covers(active(s,w.studentId,now),slot)&&!conflict(s,w.studentId,slot,now));
  if(!candidates.length)return fail("NO_ELIGIBLE_WAITER");if(typeof selectWaiter!=="function")return fail("POLICY_PENDING");const chosen=await selectWaiter(copy(candidates));const w=candidates.find(x=>x.id===chosen);if(!w)return fail("POLICY_PENDING");
  const o={...slot,id:newId(),waitlistId:w.id,studentId:w.studentId,periodId:w.periodId,status:"offered",expiresAt:now+POLICY.offerMs};s.offers.push(o);w.status="offered";notice(s,`offer:${o.id}`,w.studentId,"waitlist-offer");audit(s,p,"waitlist-offer",o.id,now);return {ok:true,offerId:o.id,expiresAt:o.expiresAt};
 })}
 function accept(actor,key,{offerId}){return tx(actor,key,"waitlist.accept",{offerId},"student",(s,p,now)=>{
  const o=s.offers.find(x=>x.id===offerId&&x.studentId===p.id);if(!o)return fail("FORBIDDEN");if(o.status!=="offered"||now>=o.expiresAt||now>=o.startAt)return fail("CONFLICT");const period=active(s,p.id,now);if(!covers(period,o)||period.id!==o.periodId)return fail("MEMBERSHIP_REQUIRED");if(conflict(s,p.id,o,now))return fail("POLICY_PENDING");if(booked(s,o,now)>POLICY.capacity)return fail("CAPACITY");const w=s.waitlist.find(x=>x.id===o.waitlistId&&x.status==="offered");if(!w)return fail("CONFLICT");const slot=getSlot({day:o.day,hour:(o.startAt-Date.parse(o.day+"T00:00:00+08:00"))/3600000,activity:o.activity});if(!slot||slot.slotId!==o.slotId)return fail("INVALID_SLOT");const b=makeBooking(s,period,slot,p.id);o.status="accepted";w.status="accepted";return {ok:true,booking:copy(b)};
 })}
 function walkIn(actor,key,{studentId,day,hour,activity}){const i={studentId,day,hour,activity};return tx(actor,key,"walk-in",i,"admin",(s,p,now)=>{
  const slot=getSlot(i);if(!valid(studentId)||!slot||now<slot.startAt||now>slot.startAt+POLICY.graceMs)return fail("INVALID_SLOT");const period=active(s,studentId,now);if(!covers(period,slot))return fail("MEMBERSHIP_REQUIRED");if(conflict(s,studentId,slot,now))return fail("POLICY_PENDING");if(booked(s,slot,now)>=POLICY.capacity)return fail("CAPACITY");const b=makeBooking(s,period,slot,studentId);audit(s,p,"walk-in",b.id,now);return {ok:true,booking:copy(b)};
 })}
 function checkIn(actor,key,{bookingId,version}){return tx(actor,key,"attendance.confirm",{bookingId,version},"admin",(s,p,now)=>{
  const b=s.bookings.find(b=>b.id===bookingId);if(!b||b.version!==version||b.status!=="booked")return fail("CONFLICT");if(now<b.startAt||now>b.startAt+POLICY.graceMs)return fail("POLICY_PENDING");const period=active(s,b.studentId,now);if(!period||period.id!==b.periodId)return fail("MEMBERSHIP_REQUIRED");if(s.attendance.some(a=>a.bookingId===b.id)||s.grants.some(g=>g.studentId===b.studentId&&["authorized","active"].includes(g.state)&&(g.endsAt===null||now<g.endsAt)))return fail("CONFLICT");
  const a={id:newId(),bookingId:b.id,studentId:b.studentId,periodId:b.periodId,adminActorId:p.id,checkedInAt:now};const g={id:newId(),studentId:b.studentId,periodId:b.periodId,attendanceId:a.id,authorizedAt:now,state:"authorized",startsAt:null,endsAt:null,deviceBinding:null,version:1};
  s.attendance.push(a);s.grants.push(g);b.status="attended";b.version++;notice(s,`grant:${g.id}`,b.studentId,"check-in-authorized");audit(s,p,"attendance-confirm",a.id,now);return {ok:true,grant:view(g)};
 })}
 async function start(actor,key,{grantId,version}){
  // Device identity resolved from server-issued binding, not caller-supplied device ID.
  const device=await resolveDevice(actor);if(!valid(device))return fail("FORBIDDEN");
  return tx(actor,key,"grant.start",{grantId,version,device},"student",(s,p,now)=>{
   const g=s.grants.find(x=>x.id===grantId&&x.studentId===p.id);if(!g)return fail("FORBIDDEN");if(g.version!==version||g.state!=="authorized")return fail("CONFLICT");const period=active(s,p.id,now);if(!period||period.id!==g.periodId)return fail("MEMBERSHIP_REQUIRED");
   if(!["authorization","student-start"].includes(timerPolicy))return fail("POLICY_PENDING");
   const startsAt=timerPolicy==="authorization"?g.authorizedAt:now,endsAt=startsAt+3600000;
   if(now>=endsAt||endsAt>period.endAtExclusive)return fail("POLICY_PENDING");if(s.grants.some(x=>x.id!==g.id&&x.studentId===p.id&&x.state==="active"&&now<x.endsAt))return fail("CONFLICT");
   Object.assign(g,{state:"active",startsAt,endsAt,deviceBinding:device,version:g.version+1});return {ok:true,grant:view(g)};
  });
 }
 function adjust(actor,key,{grantId,version,endsAt}){return tx(actor,key,"grant.adjust",{grantId,version,endsAt},"admin",async(s,p,now)=>{
  const g=s.grants.find(g=>g.id===grantId);if(!g||g.version!==version||g.state!=="active"||now>=g.endsAt)return fail("CONFLICT");const period=active(s,g.studentId,now);if(!period||period.id!==g.periodId)return fail("MEMBERSHIP_REQUIRED");if(!Number.isSafeInteger(endsAt)||endsAt<=now||endsAt>period.endAtExclusive)return fail("INVALID_TIME");if(endsAt>g.endsAt&&(typeof allowAdjustment!=="function"||await allowAdjustment({grant:view(g),endsAt,now})!==true))return fail("POLICY_PENDING");
  g.endsAt=endsAt;g.version++;notice(s,`adjust:${g.id}:${g.version}`,g.studentId,"learning-time-adjusted");audit(s,p,"grant-adjust",g.id,now);return {ok:true,grant:view(g)};
 })}
 function revoke(actor,key,{grantId,version}){return tx(actor,key,"grant.revoke",{grantId,version},"admin",(s,p,now)=>{
  const g=s.grants.find(g=>g.id===grantId);if(!g||g.version!==version||!["authorized","active"].includes(g.state))return fail("CONFLICT");g.state="revoked";g.version++;g.deviceBinding=null;notice(s,`revoke:${g.id}`,g.studentId,"learning-ended");audit(s,p,"grant-revoke",g.id,now);return {ok:true,grant:view(g)};
 })}
 async function authorize(actor,grantId){
  try{const p=await resolvePrincipal(actor),device=await resolveDevice(actor);if(p?.role!=="student"||!valid(device))return null;const snap=await repository.read(),s=snap.state,now=clock(),g=s.grants?.find(g=>g.id===grantId&&g.studentId===p.id&&g.state==="active"&&g.deviceBinding===device&&g.startsAt<=now&&now<g.endsAt);const period=g&&active(s,p.id,now);if(!g||!period||period.id!==g.periodId)return null;const fresh=await resolvePrincipal(actor);if(fresh?.id!==p.id||fresh.role!==p.role||fresh.version!==p.version||await resolveDevice(actor)!==device||(await repository.read()).version!==snap.version||clock()>=g.endsAt||clock()>=period.endAtExclusive)return null;
   return {...view(g),deviceBinding:device,membershipPeriodId:period.id};
  }catch{return null}
 }
 return {join,offer,accept,walkIn,checkIn,start,adjust,revoke,authorize,switchDevice:async()=>fail("POLICY_PENDING")};
}
export {createCentreService};
