import {randomUUID} from "node:crypto";
import {POLICY,MAX_ROBOTICS_CAPACITY} from "./booking/policy.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {validCapacityWeek,capacityWeek,conflictsWithCapacity} from "./booking/centre-capacity.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status}),canEdit=a=>a?.permissions?.includes("schedule:attendance")===true;
const same=(a,b)=>b?.staffId===a.staffId&&b.version===a.version;
function view(s,a,now){return {policy:"centre-weekly-capacity-v1",timeZone:POLICY.timeZone,allowedHours:[...POLICY.openHours],maxCapacity:MAX_ROBOTICS_CAPACITY,week:capacityWeek(s),revision:s.centreCapacity?.revision??null,updatedAt:s.centreCapacity?.updatedAt??null,observedAt:now,canEdit:canEdit(a)};}
export async function adminCentreCapacity({input,db,clock,resolveStaff}){
 const get=input?.action==="centre-capacity",save=input?.action==="centre-capacity-save";
 if(!(get&&exact(input,["action"])||save&&exact(input,["action","revision","week"])&&(input.revision===null||typeof input.revision==="string"&&/^[-a-zA-Z0-9_]{16,128}$/.test(input.revision))&&validCapacityWeek(input.week)))return fail("INVALID_INPUT");
 try{
  const a=await resolveStaff();if(!a||save&&!canEdit(a))return fail("ADMIN_ACCESS_REQUIRED");
  const repo=createSchedulingRepository({db,clock:clock.now});
  for(let i=0;i<4;i++){
   const snap=await repo.read(),s=snap.state,now=clock.now(),b=await resolveStaff();
   if(!same(a,b)||save&&!canEdit(b))return fail("ADMIN_ACCESS_REQUIRED");
   if(get){const fresh=await repo.read();if(fresh.version!==snap.version)continue;return {ok:true,status:"CENTRE_CAPACITY",capacity:view(s,b,now)};}
   if((s.centreCapacity?.revision??null)!==input.revision)return fail("CAPACITY_CHANGED");
   if(JSON.stringify(capacityWeek(s))===JSON.stringify(input.week))return {ok:true,status:"CENTRE_CAPACITY",capacity:view(s,b,now)};
   if(conflictsWithCapacity(s,input.week,now))return fail("CAPACITY_CONFLICT");
   const next={...s,centreCapacity:{revision:randomUUID(),week:input.week.map(x=>[...x]),updatedAt:now,staffId:b.staffId}};
   const result=await repo.compareAndSet(snap.version,next);if(result.status==="conflict")continue;if(result.status!=="committed")return fail("CAPACITY_UNCONFIRMED");
   const c=await resolveStaff();if(!same(a,c)||!canEdit(c))return fail("ADMIN_ACCESS_REQUIRED");
   return {ok:true,status:"CENTRE_CAPACITY",capacity:view(next,c,clock.now())};
  }
  return fail("CAPACITY_CHANGED");
 }catch{return fail("CAPACITY_UNAVAILABLE");}
}
