// A11: one adjacent-slot capacity reservation per running learning session.
import {slot,dayStart,HOUR,MAX_ROBOTICS_CAPACITY} from "./policy.js";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(x),time=x=>Number.isSafeInteger(x)&&x>0;
export const validExtensionReason=x=>typeof x==="string"&&x===x.trim()&&x.length>=3&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
export const extensions=s=>s.learningExtensions??[];
export const extensionFor=(s,b)=>extensions(s).find(e=>e.bookingId===b?.bookingId&&e.revision===b.revision);
export const extendedEnd=(s,b,c)=>{const e=extensionFor(s,b);return e&&c?.grantRevision===e.revision&&c.validUntil===e.previousEnd&&c.memberUntil>=e.endsAt?e.endsAt:c?.validUntil??null;};
export const reservedExtensionSlots=s=>extensions(s).map(e=>{const b=s.bookings.find(b=>b.bookingId===e.bookingId);return {...slot(b.day,(e.previousEnd-dayStart(b.day))/HOUR,"robotics"),childId:b.childId,parentId:b.parentId};});
export const extensionSeats=(s,target)=>reservedExtensionSlots(s).filter(x=>x.activity===target.activity&&x.startAt===target.startAt).length;
export const extensionOverlap=(s,target,studentId)=>reservedExtensionSlots(s).some(x=>x.childId===studentId&&x.startAt<target.endAt&&target.startAt<x.endAt);
export function validateExtensions(s){
 const a=extensions(s),keys=["bookingId","revision","key","staffId","reason","at","previousEnd","endsAt"];
 if(!Array.isArray(a)||a.length>1000||new Set(a.map(e=>e.bookingId)).size!==a.length||new Set(a.map(e=>e.key)).size!==a.length)throw Error("INVALID_EXTENSIONS");
 for(const e of a){
 const b=s.bookings.find(b=>b.bookingId===e.bookingId),r=(s.learning??[]).find(r=>r.bookingId===e.bookingId);
 if(!e||Object.keys(e).length!==keys.length||!keys.every(k=>Object.hasOwn(e,k))||!id(e.bookingId)||!id(e.revision)||!id(e.staffId)||!(/^[a-f0-9]{64}$/.test(e.key??""))||!validExtensionReason(e.reason)||!time(e.at)||!b||b.activity!=="robotics"||!["attended","checked-out"].includes(b.bookingStatus)||!r||!time(r.startedAt)||r.endsAt!==e.previousEnd||e.previousEnd!==b.endAt||e.at<r.startedAt||e.at>=e.previousEnd||![900000,1800000,3600000].includes(e.endsAt-e.previousEnd))throw Error("INVALID_EXTENSION");
 const t=slot(b.day,(e.previousEnd-dayStart(b.day))/HOUR,"robotics");if(t.endAt<e.endsAt)throw Error("INVALID_EXTENSION_SLOT");
 if(s.bookings.some(x=>x.childId===b.childId&&x.bookingStatus!=="cancelled"&&x.startAt<t.endAt&&t.startAt<x.endAt))throw Error("EXTENSION_OVERLAP");
 }
 const slots=reservedExtensionSlots(s),counts=new Map();for(const x of [...s.bookings.filter(b=>b.activity==="robotics"&&b.bookingStatus!=="cancelled"),...slots,...(s.n4?.waitlist??[]).filter(w=>w.activity==="robotics"&&w.status==="offered")]){const n=(counts.get(x.startAt)??0)+1;if(n>MAX_ROBOTICS_CAPACITY)throw Error("EXTENSION_CAPACITY");counts.set(x.startAt,n);}
 if(slots.some((x,i)=>slots.slice(0,i).some(y=>x.childId===y.childId&&x.startAt<y.endAt&&y.startAt<x.endAt)))throw Error("EXTENSION_OVERLAP");
}
