// C5: private QA resource inventory. No coupling to booking capacity.
import {POLICY,HOUR,dayStart} from "./policy.js";
import {withinCentreHours} from "./centre-hours.js";
import {validDay} from "./centre-closures.js";
import {exact,identifier} from "./instructors.js";
export const kinds=["robotics-kit","computer","workstation"],statuses=["available","maintenance","retired"];
export const assetCode=x=>typeof x==="string"&&/^QA-[A-Z0-9][A-Z0-9-]{1,29}$/.test(x);
export const validAsset=x=>exact(x,["id","code","kind","status"])&&identifier(x.id)&&assetCode(x.code)&&kinds.includes(x.kind)&&statuses.includes(x.status);
export const validAllocation=x=>exact(x,["day","hour","assetId"])&&validDay(x.day)&&POLICY.openHours.includes(x.hour)&&identifier(x.assetId);
export const allocationKey=x=>x.day+"/"+x.hour+"/"+x.assetId;
export const inventory=s=>s.equipment??{revision:null,assets:[],allocations:[],updatedAt:null,staffId:null};
export function validateEquipment(s){
 if(!Object.hasOwn(s,"equipment"))return;
 const x=s.equipment;
 if(!exact(x,["revision","assets","allocations","updatedAt","staffId"])||!identifier(x.revision)||!identifier(x.staffId)||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||!Array.isArray(x.assets)||x.assets.length>100||!x.assets.every(validAsset)||new Set(x.assets.map(p=>p.id)).size!==x.assets.length||new Set(x.assets.map(p=>p.code)).size!==x.assets.length||!Array.isArray(x.allocations)||x.allocations.length>400||!x.allocations.every(a=>validAllocation(a)&&x.assets.some(p=>p.id===a.assetId))||new Set(x.allocations.map(allocationKey)).size!==x.allocations.length)throw Error("INVALID_EQUIPMENT");
}
export function allocationAllowed(s,a,p){
 return p?.status==="available"&&validAllocation(a)&&withinCentreHours(s,{day:a.day,startAt:dayStart(a.day)+a.hour*HOUR});
}
export function equipmentConflict(s,now){const r=inventory(s);return r.allocations.some(a=>dayStart(a.day)+(a.hour+1)*HOUR>now&&!allocationAllowed(s,a,r.assets.find(p=>p.id===a.assetId)));}
