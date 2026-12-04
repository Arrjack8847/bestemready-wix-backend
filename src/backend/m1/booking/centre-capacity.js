import {reservedExtensionSlots} from "./learning-extensions.js";
import {POLICY,MAX_ROBOTICS_CAPACITY,dayStart,HOUR,isQaNoonSlot} from "./policy.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
export const validCapacityWeek=w=>Array.isArray(w)&&w.length===7&&w.every(a=>Array.isArray(a)&&a.length===POLICY.openHours.length&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=MAX_ROBOTICS_CAPACITY));
export const defaultCapacityWeek=()=>Array.from({length:7},()=>POLICY.openHours.map(()=>POLICY.capacityPerActivity));
export const capacityWeek=s=>s.centreCapacity?.week??defaultCapacityWeek();
export function capacityFor(s,target){
 if(target.activity!=="robotics")return POLICY.capacityPerActivity;
 const start=dayStart(target.day),day=(new Date(start+8*HOUR).getUTCDay()+6)%7,i=POLICY.openHours.indexOf((target.startAt-start)/HOUR);
 if(i<0&&isQaNoonSlot(target.day,(target.startAt-start)/HOUR,target.activity))return POLICY.capacityPerActivity;
 if(i<0)throw Error("INVALID_CAPACITY_SLOT");
 return capacityWeek(s)[day][i];
}
export function validateCentreCapacity(s){
 if(!Object.hasOwn(s,"centreCapacity"))return;
 const x=s.centreCapacity;
 if(!exact(x,["revision","week","updatedAt","staffId"])||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.revision??"")||!validCapacityWeek(x.week)||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.staffId??""))throw Error("INVALID_CENTRE_CAPACITY");
}
export function conflictsWithCapacity(s,week,now){
 const next={centreCapacity:{week}},counts=new Map();
 const active=[...reservedExtensionSlots(s).filter(b=>b.endAt>now),...s.bookings.filter(b=>b.activity==="robotics"&&b.bookingStatus!=="cancelled"&&b.endAt>now),...(s.n4?.waitlist??[]).filter(w=>w.activity==="robotics"&&w.status==="offered"&&w.endAt>now)];
 for(const b of active){const key=b.activity+"/"+b.startAt,n=(counts.get(key)??0)+1;if(n>capacityFor(next,b))return true;counts.set(key,n);}
 return false;
}
