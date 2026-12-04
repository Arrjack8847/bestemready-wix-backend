import {reservedExtensionSlots} from "./learning-extensions.js";
import {closedHours} from "./centre-closures.js";
import {POLICY,dayStart,HOUR,isQaNoonSlot} from "./policy.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
export const validWeek=w=>Array.isArray(w)&&w.length===7&&w.every(a=>Array.isArray(a)&&a.length<=POLICY.openHours.length&&a.every((h,i)=>POLICY.openHours.includes(h)&&(i===0||h>a[i-1])));
export const defaultWeek=()=>Array.from({length:7},()=>[...POLICY.openHours]);
export function validateCentreHours(s){
 if(!Object.hasOwn(s,"centreHours"))return;
 const x=s.centreHours;if(!exact(x,["revision","week","updatedAt","staffId"])||typeof x.revision!=="string"||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.revision)||!validWeek(x.week)||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||typeof x.staffId!=="string"||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.staffId))throw Error("INVALID_CENTRE_HOURS");
}
export const centreWeek=s=>s.centreHours?.week??defaultWeek();
export const hoursForDay=(s,day)=>centreWeek(s)[(new Date(dayStart(day)+8*HOUR).getUTCDay()+6)%7].filter(h=>!closedHours(s,day).includes(h));
export function withinCentreHours(s,target){try{const hour=(target.startAt-dayStart(target.day))/HOUR;return hoursForDay(s,target.day).includes(hour)||isQaNoonSlot(target.day,hour,target.activity)&&!closedHours(s,target.day).includes(hour);}catch{return false;}}
export function conflictsWithHours(s,week,now){
 const next={centreHours:{week}};
 return [...reservedExtensionSlots(s).filter(b=>b.endAt>now),...s.bookings.filter(b=>["booked","held-unpaid"].includes(b.bookingStatus)&&b.endAt>now),...(s.n4?.waitlist??[]).filter(w=>["queued","offered"].includes(w.status)&&w.startAt>now)].some(b=>!withinCentreHours(next,b));
}
