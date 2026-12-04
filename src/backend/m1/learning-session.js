import {withLearningAudit} from "./booking/learning-audit.js";
import {extendedEnd,extensionFor,extensions} from "./booking/learning-extensions.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {learningRows} from "./booking/learning-state.js";
import {codes} from "./booking/checkin-state.js";
import {dayStart} from "./booking/policy.js";
import {checkinContext} from "./admin-checkins.js";
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=status=>({ok:false,status});
const same=(a,b)=>a&&b&&a.staffId===b.staffId&&a.version===b.version;
const activeCode=(s,b,now)=>codes(s).find(c=>c.bookingId===b.bookingId&&c.status==="redeemed"&&c.grantRevision===b.revision&&extendedEnd(s,b,c)>now);
function projection(r,b,c,now,s){
 const until=extendedEnd(s,b,c),extension=extensions(s).find(e=>e.bookingId===b?.bookingId);
 const valid=b?.bookingStatus==="attended"&&c&&r?.passRevision===b.revision&&now<until;
 const end=r?.endsAt===null||r?.endsAt===undefined?null:Math.min(extension?.endsAt??r.endsAt,until??(extension?.endsAt??r.endsAt));
 const status=!r?"not-authorized":r.endedAt!==null?"ended":!valid||end!==null&&now>=end?"expired":r.startedAt===null?"authorized":"running";
 return {status,startedAt:r?.startedAt??null,endsAt:end};
}
export async function dispatchAdminLearning({input,db,clock,resolveStaff}){
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 const list=input?.action==="learning-sessions",write=["authorize-learning","end-learning"].includes(input?.action);
 if(list?(!exact(input,["action","day","page"])||!Number.isInteger(input.page)||input.page<1||input.page>100):write?(!exact(input,["action","bookingId","revision"])||!id(input.bookingId)||!id(input.revision)):true)return fail("INVALID_INPUT");
 if(write&&!actor.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 try{
 const repo=createSchedulingRepository({db,clock:clock.now});
 if(list){
  try{dayStart(input.day);}catch{return fail("INVALID_INPUT");}
  const snap=await repo.read(),fresh=await repo.read(),a=await resolveStaff(),now=clock.now();
  if(!same(actor,a))return fail("ADMIN_ACCESS_REQUIRED");
  if(snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))return fail("LEARNING_CHANGED");
  const rows=snap.state.bookings.filter(b=>b.activity==="robotics"&&b.day===input.day&&["attended","checked-out"].includes(b.bookingStatus)).sort((a,b)=>a.startAt-b.startAt||a.bookingId.localeCompare(b.bookingId));
  return {ok:true,status:"ADMIN_LEARNING",day:input.day,page:input.page,total:rows.length,observedAt:now,canManage:actor.permissions?.includes("schedule:attendance")===true,items:rows.slice((input.page-1)*10,input.page*10).map(b=>{const c=activeCode(snap.state,b,now),r=learningRows(snap.state).find(r=>r.bookingId===b.bookingId);return {bookingId:b.bookingId,revision:b.revision,studentId:b.childId,bookingEnd:extensions(snap.state).find(e=>e.bookingId===b.bookingId)?.endsAt??b.endAt,canExtend:!!c&&!!r&&r.endedAt===null&&r.startedAt!==null&&r.endsAt===b.endAt&&r.passRevision===b.revision&&now<r.endsAt&&!extensions(snap.state).some(e=>e.bookingId===b.bookingId),canAuthorize:!!c&&b.bookingStatus==="attended"&&(!r||r.endedAt===null&&r.passRevision!==b.revision&&(r.endsAt===null||now<r.endsAt)),...projection(r,b,c,now,snap.state)};})};
 }
 for(let i=0;i<8;i++){
  const snap=await repo.read(),s=snap.state,b=s.bookings.find(b=>b.bookingId===input.bookingId&&b.activity==="robotics"&&b.revision===input.revision),a=await resolveStaff(),now=clock.now();
  if(!same(actor,a)||!a.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
  if(!b)return fail("LEARNING_CHANGED");
  const rows=learningRows(s),r=rows.find(r=>r.bookingId===b.bookingId);
  let next;
  if(input.action==="authorize-learning"){
   if(r&&(r.endedAt!==null||r.passRevision===b.revision||r.endsAt!==null&&now>=r.endsAt))return fail("LEARNING_ALREADY_AUTHORIZED");
   if(b.bookingStatus!=="attended"||!activeCode(s,b,now)||now<b.startAt||now>=b.endAt)return fail("CHECKIN_REQUIRED");
   next=r?{...r,passRevision:b.revision,staffId:actor.staffId}:{bookingId:b.bookingId,passRevision:b.revision,staffId:actor.staffId,authorizedAt:now,startedAt:null,endsAt:null,endedAt:null};
  }else{
   if(!r)return fail("LEARNING_NOT_AUTHORIZED");
   if(r.endedAt!==null)return {ok:true,status:"LEARNING_ENDED",bookingId:b.bookingId};
   next={...r,endedAt:now};
  }
  const saved=await repo.compareAndSet(snap.version,withLearningAudit({...s,learning:[...rows.filter(x=>x.bookingId!==b.bookingId),next]},{bookingId:b.bookingId,revision:b.revision,staffId:actor.staffId,at:now,kind:input.action}));
  if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
  return {ok:true,status:input.action==="authorize-learning"?"LEARNING_AUTHORIZED":"LEARNING_ENDED",bookingId:b.bookingId};
 }
 return fail("LEARNING_CHANGED");
 }catch{return fail("LEARNING_UNAVAILABLE");}
}
export async function studentLearning({db,clock,crypto,resolveStudent}){
 const {repository,service}=checkinContext({db,clock,crypto,resolveStudent});
 return studentLearningFromContext({repository,service,clock});
}
// Internal boundary: production calls this only with the verified check-in service.
export async function studentLearningFromContext({repository,service,clock}){
 try{
 for(let i=0;i<8;i++){
  const verified=typeof service.verifyLearningPass==="function"?await service.verifyLearningPass(null):null;
  if(typeof service.verifyLearningPass==="function"&&!verified)return fail("CHECKIN_REQUIRED");
  const pass=verified?verified.pass:await service.verifyPass(null),now=clock.now();
  if(!pass)return fail("CHECKIN_REQUIRED");
  const snap=verified?verified.snapshot:await repository.read(),s=snap.state,b=s.bookings.find(b=>b.bookingId===pass.bookingId&&b.revision===pass.revision),r=learningRows(s).find(r=>r.bookingId===pass.bookingId);
  if(!b||r&&(r.passRevision!==pass.revision||r.endedAt!==null))return fail("LEARNING_NOT_AUTHORIZED");
  const c=activeCode(s,b,now);
  if(!c||now>=pass.validUntil||b.bookingStatus!=="attended")return fail("CHECKIN_REQUIRED");
  // The real service already brackets identity, ownership, eligibility and
  // the exact snapshot revision. No duplicate network read is needed before
  // a synchronous projection; new learning writes still use the revision CAS.
  const again=verified?pass:await service.verifyPass(null),at=clock.now();
  if(!again||again.bookingId!==pass.bookingId||again.revision!==pass.revision||again.validUntil!==pass.validUntil||at>=pass.validUntil)return fail("CHECKIN_REQUIRED");
  if(r&&r.startedAt!==null){
   if(!verified&&(await repository.read()).version!==snap.version)continue;
   const observedAt=clock.now();if(observedAt>=pass.validUntil)return fail("LEARNING_EXPIRED");
   const v=projection(r,b,c,observedAt,s);if(v.status==="expired")return fail("LEARNING_EXPIRED");
   return {ok:true,status:v.status==="running"?"LEARNING_RUNNING":"LEARNING_READY",observedAt,endsAt:v.endsAt};
  }
  const endsAt=Math.min(at+3600000,pass.validUntil,b.endAt);
  if(endsAt<=at)return fail("LEARNING_EXPIRED");
  // LS1: verified check-in is sufficient to start learning, including on refresh.
  // Never reopen a staff-ended or revision-mismatched session. System attribution
  // is distinct from a manually authorized staff action.
  if(at<b.startAt||at>=b.endAt)return fail("LEARNING_EXPIRED");
  const next=r?{...r,startedAt:at,endsAt}:{bookingId:b.bookingId,passRevision:pass.revision,staffId:"staff-system-checkin-auto",authorizedAt:at,startedAt:at,endsAt,endedAt:null};
  const state={...s,learning:[...learningRows(s).filter(x=>x.bookingId!==b.bookingId),next]};
  const proposed=r?state:withLearningAudit(state,{bookingId:b.bookingId,revision:pass.revision,staffId:next.staffId,at,kind:"authorize-learning"});
  const saved=await repository.compareAndSet(snap.version,proposed);
  if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
  const observedAt=clock.now();if(observedAt>=endsAt)return fail("LEARNING_EXPIRED");
  return {ok:true,status:"LEARNING_RUNNING",observedAt,endsAt};
 }
 return fail("LEARNING_CHANGED");
 }catch{return fail("LEARNING_UNAVAILABLE");}
}
