import {n4,digest} from "./automation-state.js";
import {deposits} from "./deposit-state.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export const validReason=x=>typeof x==="string"&&x===x.trim()&&x.length>=3&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
export const reviews=s=>s.refundReviews??[];
// Bind each refundable cycle to its original charge. Ambiguous legacy cycles remain read-only.
export function refundCases(s){
 const groups=new Map(),out=[];
 for(const e of n4(s).ledger){
  const key=e.childId+"/"+e.month;
  const g=groups.get(key)??{owner:e.parentId,charge:null,due:null,ambiguous:false};
  if(g.owner!==e.parentId)g.ambiguous=true;
  if(e.kind==="paid"){
   if(g.due)g.ambiguous=true;
   const matches=deposits(s).filter(d=>d.status==="settled"&&d.childId===e.childId&&d.parentId===e.parentId&&d.month===e.month&&digest(["deposit-charge",d.paymentId])===e.reference);
   g.charge=matches.length===1?matches[0]:null;
  }else if(e.kind==="refund-due"){
   g.due=e;
   out.push({id:e.id,childId:e.childId,parentId:e.parentId,month:e.month,dueAt:e.at,depositId:g.ambiguous?null:g.charge?.id??null,paymentId:g.ambiguous?null:g.charge?.paymentId??null,paidAt:null});
  }else if(e.kind==="refund-paid"){
   const c=out.find(x=>x.id===g.due?.id);
   if(c)c.paidAt=e.at;
   g.due=null;
  }
  groups.set(key,g);
 }
 return out;
}
export function validateRefundReviews(s){
 const a=reviews(s),cases=refundCases(s);
 if(!Array.isArray(a)||a.length>500||new Set(a.map(x=>x?.caseId)).size!==a.length||a.some(x=>!exact(x,["caseId","depositId","paymentId","decision","reason","staffId","at"])||!hash(x.caseId)||!["approved","rejected"].includes(x.decision)||!validReason(x.reason)||typeof x.staffId!=="string"||!/^staff-[a-z0-9-]{10,64}$/.test(x.staffId)||!Number.isSafeInteger(x.at)||!cases.some(c=>c.id===x.caseId&&c.depositId!==null&&c.depositId===x.depositId&&c.paymentId===x.paymentId&&x.at>=c.dueAt&&(c.paidAt===null||x.at<=c.paidAt))))throw Error("INVALID_REFUND_REVIEW");
}
