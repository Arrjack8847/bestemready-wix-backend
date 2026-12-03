// Append in the same scheduling CAS as staff learning commands, not a separate log write.
import {digest} from "./automation-state.js";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(x);
export const learningAudit=s=>s.learningAudit??[];
export function withLearningAudit(s,{bookingId,revision,staffId,at,kind}){
 const e={bookingId,revision,staffId,at,kind,key:digest(["a13-learning",bookingId,revision,staffId,at,kind])};
 return {...s,learningAudit:[...learningAudit(s),e]};
}
export function validateLearningAudit(s){
 const rows=learningAudit(s),keys=["bookingId","revision","staffId","at","kind","key"];
 if(!Array.isArray(rows)||rows.length>2000||new Set(rows.map(x=>x?.key)).size!==rows.length)throw Error("INVALID_LEARNING_AUDIT");
 for(const x of rows){
  const b=s.bookings.find(b=>b.bookingId===x?.bookingId),l=(s.learning??[]).find(l=>l.bookingId===x?.bookingId);
  if(!x||Object.keys(x).length!==keys.length||!keys.every(k=>Object.hasOwn(x,k))||![x.bookingId,x.revision,x.staffId].every(id)||!Number.isSafeInteger(x.at)||!["authorize-learning","end-learning"].includes(x.kind)||x.key!==digest(["a13-learning",x.bookingId,x.revision,x.staffId,x.at,x.kind])||!b||!l||x.at<l.authorizedAt||x.kind==="end-learning"&&x.at!==l.endedAt||x.kind==="authorize-learning"&&(x.at>=b.endAt||l.endedAt!==null&&x.at>l.endedAt))throw Error("INVALID_LEARNING_AUDIT");
 }
}
