import {reservedExtensionSlots} from "./learning-extensions.js";
import {POLICY,dayStart,HOUR} from "./policy.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
export const validDay=d=>{try{dayStart(d);return true;}catch{return false;}};
export const validClosedHours=a=>Array.isArray(a)&&a.length<=POLICY.openHours.length&&a.every((h,i)=>POLICY.openHours.includes(h)&&(i===0||h>a[i-1]));
export const validReason=x=>typeof x==="string"&&x.length>=3&&x.length<=80&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
export const closures=s=>s.centreClosures?.entries??[];
export function validateClosures(s){
 if(!Object.hasOwn(s,"centreClosures"))return;
 const x=s.centreClosures;if(!exact(x,["revision","entries","updatedAt","staffId"])||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.revision??"")||!/^[-a-zA-Z0-9_]{16,128}$/.test(x.staffId??"")||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||!Array.isArray(x.entries)||x.entries.length>120||x.entries.some((e,i)=>!exact(e,["day","hours","reason"])||!validDay(e.day)||!validClosedHours(e.hours)||e.hours.length===0||!validReason(e.reason)||i>0&&e.day<=x.entries[i-1].day))throw Error("INVALID_CENTRE_CLOSURES");
}
export const closedHours=(s,day)=>closures(s).find(e=>e.day===day)?.hours??[];
export function conflictsWithClosures(s,entries,now){
 const next={centreClosures:{entries}};
 return [...reservedExtensionSlots(s).filter(b=>b.endAt>now),...s.bookings.filter(b=>["booked","held-unpaid","attended"].includes(b.bookingStatus)&&b.endAt>now),...(s.n4?.waitlist??[]).filter(w=>["queued","offered"].includes(w.status)&&w.startAt>now)].some(b=>closedHours(next,b.day).includes((b.startAt-dayStart(b.day))/HOUR));
}
