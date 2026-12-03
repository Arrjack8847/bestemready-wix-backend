import {digest} from "./automation-state.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(x);
export const validStaffReason=x=>typeof x==="string"&&x.trim()===x&&x.length>=3&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
export const manualActions=s=>s.manualBookingActions??[];
export function withManualAction(s,staff,key,b,old=null){
 if(!staff)return s;
 return {...s,manualBookingActions:[...manualActions(s),{key,staffId:staff.staffId,reason:staff.reason,bookingId:b.bookingId,previousBookingId:old,at:b.createdAt}]};
}
export function manualRequestId(staffId,requestId){return digest(["a10-staff-booking",staffId,requestId]);}
export function validateManualActions(s){
 const rows=manualActions(s);
 if(!Array.isArray(rows)||rows.length>1000||new Set(rows.map(a=>a.key)).size!==rows.length||rows.some(a=>!exact(a,["key","staffId","reason","bookingId","previousBookingId","at"])||!/^[a-f0-9]{64}$/.test(a.key??"")||!/^staff-[a-z0-9-]{10,64}$/.test(a.staffId??"")||!validStaffReason(a.reason)||!id(a.bookingId)||!(a.previousBookingId===null||id(a.previousBookingId)&&a.previousBookingId!==a.bookingId)||!Number.isSafeInteger(a.at)||a.at<=0||!s.commands.some(c=>c.key===a.key&&c.bookingId===a.bookingId&&c.at===a.at)||!s.bookings.some(b=>b.bookingId===a.bookingId&&b.createdAt===a.at)||a.previousBookingId!==null&&!s.bookings.some(b=>b.bookingId===a.previousBookingId&&b.bookingStatus==="cancelled"&&s.bookings.some(n=>n.bookingId===a.bookingId&&n.childId===b.childId&&n.parentId===b.parentId))))throw Error("INVALID_MANUAL_BOOKING_AUDIT");
}
