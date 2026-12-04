import {reservedExtensionSlots} from "./learning-extensions.js";
import {POLICY,MAX_ROBOTICS_CAPACITY,dayStart,HOUR,isQaNoonSlot,businessDay,slot} from "./policy.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
export const validCapacityWeek=w=>Array.isArray(w)&&w.length===7&&w.every(a=>Array.isArray(a)&&a.length===POLICY.openHours.length&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=MAX_ROBOTICS_CAPACITY));
export const defaultCapacityWeek=()=>Array.from({length:7},()=>POLICY.openHours.map(()=>POLICY.capacityPerActivity));
export const capacityWeek=s=>s.centreCapacity?.week??defaultCapacityWeek();
export const capacityOverrides=s=>s.capacityOverrides??[];
export const capacityOverrideFor=(s,target)=>target.activity==="robotics"?capacityOverrides(s).find(x=>x.startAt===target.startAt):undefined;
export function capacityFor(s,target){
 if(target.activity!=="robotics")return POLICY.capacityPerActivity;
 const override=capacityOverrideFor(s,target);if(override)return override.limit;
 const start=dayStart(target.day),day=(new Date(start+8*HOUR).getUTCDay()+6)%7,i=POLICY.openHours.indexOf((target.startAt-start)/HOUR);
 if(i<0&&isQaNoonSlot(target.day,(target.startAt-start)/HOUR,target.activity))return POLICY.capacityPerActivity;
 if(i<0)throw Error("INVALID_CAPACITY_SLOT");
 return capacityWeek(s)[day][i];
}
const id=x=>typeof x==="string"&&/^[-a-zA-Z0-9_]{16,128}$/.test(x);
const seatKey=x=>x.bookingId??x.id??("extension:"+x.childId);
export function occupiedCapacityKeys(s,target){
 const same=x=>x.activity==="robotics"&&x.startAt===target.startAt;
 return [...s.bookings.filter(b=>b.bookingStatus!=="cancelled"&&same(b)),...(s.n4?.waitlist??[]).filter(w=>w.status==="offered"&&same(w)),...reservedExtensionSlots(s).filter(same)].map(seatKey);
}
export function validateCapacityOverrides(s,now){
 const rows=capacityOverrides(s);
 if(!Array.isArray(rows)||rows.length>1000||new Set(rows.map(x=>x?.startAt)).size!==rows.length)throw Error("INVALID_CAPACITY_OVERRIDES");
 for(const x of rows){
  if(!exact(x,["startAt","limit","revision","staffId","updatedAt","grandfathered"])||!Number.isSafeInteger(x.startAt)||x.startAt<=0||!Number.isSafeInteger(x.limit)||x.limit<0||x.limit>MAX_ROBOTICS_CAPACITY||!id(x.revision)||!id(x.staffId)||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<x.startAt||x.updatedAt>=x.startAt+HOUR||now!==undefined&&x.updatedAt>now||!Array.isArray(x.grandfathered)||x.grandfathered.length>MAX_ROBOTICS_CAPACITY||new Set(x.grandfathered).size!==x.grandfathered.length||x.grandfathered.some(k=>!id(k)&&!(typeof k==="string"&&/^extension:qa-j2-[a-f0-9]{64}$/.test(k))))throw Error("INVALID_CAPACITY_OVERRIDE");
  const day=businessDay(x.startAt);if(slot(day,(x.startAt-dayStart(day))/HOUR,"robotics").startAt!==x.startAt)throw Error("INVALID_CAPACITY_OVERRIDE_SLOT");
 }
}
export function validateCentreCapacity(s){
 if(!Object.hasOwn(s,"centreCapacity"))return;
 const x=s.centreCapacity;
 if(!exact(x,["revision","week","updatedAt","staffId"])||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.revision??"")||!validCapacityWeek(x.week)||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.staffId??""))throw Error("INVALID_CENTRE_CAPACITY");
}
export function conflictsWithCapacity(s,week,now){
 const next={...s,centreCapacity:{week}},groups=new Map();
 const active=[...reservedExtensionSlots(s).filter(b=>b.endAt>now),...s.bookings.filter(b=>b.activity==="robotics"&&b.bookingStatus!=="cancelled"&&b.endAt>now),...(s.n4?.waitlist??[]).filter(w=>w.activity==="robotics"&&w.status==="offered"&&w.endAt>now)];
 for(const b of active){const k=b.startAt,g=groups.get(k)??[];g.push(b);groups.set(k,g);}
 for(const group of groups.values()){
  const target=group[0],limit=capacityFor(next,target);
  if(group.length<=limit)continue;
  const override=capacityOverrideFor(next,target);
  if(!override||group.some(x=>!override.grandfathered.includes(seatKey(x))))return true;
 }
 return false;
}
