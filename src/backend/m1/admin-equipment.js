import {randomUUID} from "node:crypto";
import {POLICY,DAY,HOUR,dayStart,businessDay} from "./booking/policy.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {exact,identifier} from "./booking/instructors.js";
import {kinds,statuses,assetCode,validAsset,validAllocation,allocationKey,inventory,allocationAllowed,equipmentConflict} from "./booking/equipment.js";
const fail=status=>({ok:false,status}),canEdit=a=>a?.permissions?.includes("schedule:attendance")===true,same=(a,b)=>b?.staffId===a.staffId&&b.version===a.version,rev=x=>x===null||identifier(x);
function view(s,a,now){const r=inventory(s);return {policy:"qa-equipment-v1",timeZone:POLICY.timeZone,allowedHours:[...POLICY.openHours],revision:r.revision,observedAt:now,canEdit:canEdit(a),assets:r.assets,allocations:r.allocations.filter(x=>x.day>=businessDay(now)).sort((a,b)=>a.day.localeCompare(b.day)||a.hour-b.hour||a.assetId.localeCompare(b.assetId))};}
export async function adminEquipment({input,db,clock,resolveStaff}){
 const action=input?.action,get=action==="equipment",edit=action==="equipment-save",assign=action==="equipment-assign",remove=action==="equipment-unassign";
 if(!(get&&exact(input,["action"])||edit&&exact(input,["action","revision","id","code","kind","status"])&&rev(input.revision)&&rev(input.id)&&assetCode(input.code)&&kinds.includes(input.kind)&&statuses.includes(input.status)||(assign||remove)&&exact(input,["action","revision","day","hour","assetId"])&&rev(input.revision)&&validAllocation({day:input.day,hour:input.hour,assetId:input.assetId})))return fail("INVALID_INPUT");
 try{
 const a=await resolveStaff();if(!a||!get&&!canEdit(a))return fail("ADMIN_ACCESS_REQUIRED");
 const repo=createSchedulingRepository({db,clock:clock.now});
 for(let i=0;i<4;i++){
  const snap=await repo.read(),s=snap.state,now=clock.now(),b=await resolveStaff();
  if(!same(a,b)||!get&&!canEdit(b))return fail("ADMIN_ACCESS_REQUIRED");
  if(get){if((await repo.read()).version!==snap.version)continue;return {ok:true,status:"EQUIPMENT",inventory:view(s,b,now)};}
  const prior=inventory(s);if(prior.revision!==input.revision)return fail("EQUIPMENT_CHANGED");
  const next=structuredClone(prior);
  if(edit){
   if(input.id!==null&&!next.assets.some(p=>p.id===input.id))return fail("ASSET_NOT_FOUND");
   if(next.assets.some(p=>p.id!==input.id&&p.code===input.code))return fail("ASSET_DUPLICATE");
   const p={id:input.id??randomUUID(),code:input.code,kind:input.kind,status:input.status};
   if(!validAsset(p))return fail("INVALID_INPUT");
   // Preserve historical resource type after any allocation.
   const old=next.assets.find(x=>x.id===p.id);
   if(old&&old.kind!==p.kind&&next.allocations.some(x=>x.assetId===p.id))return fail("EQUIPMENT_CONFLICT");
   next.assets=next.assets.filter(x=>x.id!==p.id);next.assets.push(p);next.assets.sort((a,b)=>a.code.localeCompare(b.code));
  }else{
   const start=dayStart(input.day)+input.hour*HOUR,today=dayStart(businessDay(now));
   if(start<=now||dayStart(input.day)>today+365*DAY)return fail("INVALID_INPUT");
   const target={day:input.day,hour:input.hour,assetId:input.assetId},key=allocationKey(target);
   if(assign){
    if(!allocationAllowed(s,target,next.assets.find(p=>p.id===target.assetId)))return fail("ASSET_UNAVAILABLE");
    if(!next.allocations.some(x=>allocationKey(x)===key))next.allocations.push(target);
   }else next.allocations=next.allocations.filter(x=>allocationKey(x)!==key);
  }
  if(next.assets.length>100||next.allocations.length>400)return fail("EQUIPMENT_LIMIT");
  if(JSON.stringify(next)===JSON.stringify(prior))return {ok:true,status:"EQUIPMENT",inventory:view(s,b,now)};
  Object.assign(next,{revision:randomUUID(),updatedAt:now,staffId:b.staffId});const state={...s,equipment:next};
  if(equipmentConflict(state,now))return fail("EQUIPMENT_CONFLICT");
  const result=await repo.compareAndSet(snap.version,state);if(result.status==="conflict")continue;if(result.status!=="committed")return fail("EQUIPMENT_UNCONFIRMED");
  const c=await resolveStaff();if(!same(a,c)||!canEdit(c))return fail("ADMIN_ACCESS_REQUIRED");
  return {ok:true,status:"EQUIPMENT",inventory:view(state,c,clock.now())};
 }return fail("EQUIPMENT_CHANGED");
 }catch{return fail("EQUIPMENT_UNAVAILABLE");}
}
