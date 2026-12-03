import {equipmentConflict} from "./booking/equipment.js";
import {instructorConflict} from "./booking/instructors.js";
import {randomUUID} from "node:crypto";
import {POLICY,DAY,dayStart,businessDay} from "./booking/policy.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {validDay,validClosedHours,validReason,closures,conflictsWithClosures} from "./booking/centre-closures.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status}),canEdit=a=>a?.permissions?.includes("schedule:attendance")===true,same=(a,b)=>b?.staffId===a.staffId&&b.version===a.version;
const revision=x=>x===null||typeof x==="string"&&/^[-a-zA-Z0-9_]{16,128}$/.test(x);
function view(s,a,now){return {policy:"centre-date-closures-v1",timeZone:POLICY.timeZone,allowedHours:[...POLICY.openHours],entries:closures(s).filter(e=>e.day>=businessDay(now)),revision:s.centreClosures?.revision??null,observedAt:now,canEdit:canEdit(a)};}
export async function adminCentreClosures({input,db,clock,resolveStaff}){
 const get=input?.action==="centre-closures",save=input?.action==="centre-closure-save",remove=input?.action==="centre-closure-remove";
 if(!(get&&exact(input,["action"])||save&&exact(input,["action","revision","day","hours","reason"])&&revision(input.revision)&&validDay(input.day)&&validClosedHours(input.hours)&&input.hours.length>0&&validReason(input.reason)||remove&&exact(input,["action","revision","day"])&&revision(input.revision)&&validDay(input.day)))return fail("INVALID_INPUT");
 try{const a=await resolveStaff();if(!a||!get&&!canEdit(a))return fail("ADMIN_ACCESS_REQUIRED");
 const repo=createSchedulingRepository({db,clock:clock.now});
 for(let i=0;i<4;i++){
  const snap=await repo.read(),s=snap.state,now=clock.now(),b=await resolveStaff(),today=businessDay(now);
  if(!same(a,b)||!get&&!canEdit(b))return fail("ADMIN_ACCESS_REQUIRED");
  if(get){if((await repo.read()).version!==snap.version)continue;return {ok:true,status:"CENTRE_CLOSURES",closures:view(s,b,now)};}
  if(input.day<today||dayStart(input.day)>dayStart(today)+365*DAY)return fail("INVALID_INPUT");
  if((s.centreClosures?.revision??null)!==input.revision)return fail("CLOSURES_CHANGED");
  const old=closures(s),entries=old.filter(e=>e.day>=today&&e.day!==input.day);
  if(save)entries.push({day:input.day,hours:[...input.hours],reason:input.reason});
  entries.sort((a,b)=>a.day.localeCompare(b.day));
  if(entries.length>120)return fail("CLOSURE_LIMIT");
  if(JSON.stringify(entries)===JSON.stringify(old))return {ok:true,status:"CENTRE_CLOSURES",closures:view(s,b,now)};
  if(conflictsWithClosures(s,entries,now))return fail("CLOSURE_CONFLICT");
  const next={...s,centreClosures:{revision:randomUUID(),entries,updatedAt:now,staffId:b.staffId}};
  if(instructorConflict(next,now)||equipmentConflict(next,now))return fail("CLOSURE_CONFLICT");
  const result=await repo.compareAndSet(snap.version,next);if(result.status==="conflict")continue;if(result.status!=="committed")return fail("CLOSURE_UNCONFIRMED");
  const c=await resolveStaff();if(!same(a,c)||!canEdit(c))return fail("ADMIN_ACCESS_REQUIRED");
  return {ok:true,status:"CENTRE_CLOSURES",closures:view(next,c,clock.now())};
 }return fail("CLOSURES_CHANGED");}catch{return fail("CLOSURES_UNAVAILABLE");}
}
