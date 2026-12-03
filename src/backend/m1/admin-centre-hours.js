import {equipmentConflict} from "./booking/equipment.js";
import {instructorConflict} from "./booking/instructors.js";
import {randomUUID} from "node:crypto";
import {POLICY} from "./booking/policy.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {validWeek,centreWeek,conflictsWithHours} from "./booking/centre-hours.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status}),canEdit=a=>a?.permissions?.includes("schedule:attendance")===true;
const same=(a,b)=>b?.staffId===a.staffId&&b.version===a.version;
function view(s,a,now){return {policy:"centre-weekly-hours-v1",timeZone:POLICY.timeZone,allowedHours:[...POLICY.openHours],week:centreWeek(s),revision:s.centreHours?.revision??null,updatedAt:s.centreHours?.updatedAt??null,observedAt:now,canEdit:canEdit(a)};}
export async function adminCentreHours({input,db,clock,resolveStaff}){
 const get=input?.action==="centre-hours",save=input?.action==="centre-hours-save";
 if(!(get&&exact(input,["action"])||save&&exact(input,["action","revision","week"])&&(input.revision===null||typeof input.revision==="string"&&/^[-a-zA-Z0-9_]{16,128}$/.test(input.revision))&&validWeek(input.week)))return fail("INVALID_INPUT");
 try{
  const a=await resolveStaff();if(!a||save&&!canEdit(a))return fail("ADMIN_ACCESS_REQUIRED");
  const repo=createSchedulingRepository({db,clock:clock.now});
  for(let i=0;i<4;i++){
   const snap=await repo.read(),s=snap.state,now=clock.now(),b=await resolveStaff();
   if(!same(a,b)||save&&!canEdit(b))return fail("ADMIN_ACCESS_REQUIRED");
   if(get){const fresh=await repo.read();if(fresh.version!==snap.version)continue;return {ok:true,status:"CENTRE_HOURS",hours:view(s,b,now)};}
   if((s.centreHours?.revision??null)!==input.revision)return fail("HOURS_CHANGED");
   if(JSON.stringify(centreWeek(s))===JSON.stringify(input.week))return {ok:true,status:"CENTRE_HOURS",hours:view(s,b,now)};
   if(conflictsWithHours(s,input.week,now))return fail("HOURS_CONFLICT");
   const next={...s,centreHours:{revision:randomUUID(),week:input.week.map(x=>[...x]),updatedAt:now,staffId:b.staffId}};
   if(instructorConflict(next,now)||equipmentConflict(next,now))return fail("HOURS_CONFLICT");
   const result=await repo.compareAndSet(snap.version,next);if(result.status==="conflict")continue;if(result.status!=="committed")return fail("HOURS_UNCONFIRMED");
   const c=await resolveStaff();if(!same(a,c)||!canEdit(c))return fail("ADMIN_ACCESS_REQUIRED");
   return {ok:true,status:"CENTRE_HOURS",hours:view(next,c,clock.now())};
  }
  return fail("HOURS_CHANGED");
 }catch{return fail("HOURS_UNAVAILABLE");}
}
