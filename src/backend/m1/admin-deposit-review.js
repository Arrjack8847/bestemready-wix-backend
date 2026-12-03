import {createSchedulingRepository} from "./booking/repository.js";
import {n4,depositBalance,monthlyNoShows,appendLedger,digest} from "./booking/automation-state.js";
import {deposits} from "./booking/deposit-state.js";
import {refundCases,reviews,validReason} from "./booking/refund-review.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const month=x=>typeof x==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const fail=status=>({ok:false,status}),canRead=a=>a?.permissions?.includes("finance:read"),canReview=a=>canRead(a)&&a.permissions.includes("finance:refund"),same=(a,b)=>b?.staffId===a.staffId&&b.version===a.version;
export function projectDepositReview(s,m,page,now,edit){
 const keys=new Set(),rows=[];
 for(const e of [...deposits(s),...n4(s).ledger].filter(x=>x.month===m)){
  const key=e.childId+"/"+e.parentId;
  if(keys.has(key))continue;keys.add(key);
  if([...deposits(s),...n4(s).ledger].some(x=>x.childId===e.childId&&x.month===m&&x.parentId!==e.parentId))throw Error("OWNER_CONFLICT");
  const charges=deposits(s).filter(x=>x.childId===e.childId&&x.parentId===e.parentId&&x.month===m);
  const cases=refundCases(s).filter(x=>x.childId===e.childId&&x.parentId===e.parentId&&x.month===m).map(c=>{const d=reviews(s).find(r=>r.caseId===c.id);return {id:c.id,dueAt:c.dueAt,depositId:c.depositId,paymentId:c.paymentId,paidAt:c.paidAt,decision:d?.decision??null,reviewedAt:d?.at??null,reason:d?.reason??null,canReview:edit&&c.paidAt===null&&c.depositId!==null&&!d};});
  rows.push({studentId:e.childId,noShows:monthlyNoShows(s,e.childId,m),balance:depositBalance(s,e.childId,m),charges:charges.map(c=>({id:c.id,status:c.status,providerId:c.providerId,paymentId:c.paymentId,createdAt:c.createdAt,paidAt:c.paidAt})),cases});
 }
 rows.sort((a,b)=>a.studentId.localeCompare(b.studentId));
 // Bound individual response sizes; don't silently omit financial records.
 const total=rows.length,items=rows.slice((page-1)*5,page*5);
 if(items.some(x=>x.charges.length>50||x.cases.length>50))throw Error("REVIEW_LIMIT");
 return {month:m,page,total,observedAt:now,canReview:edit,items};
}
export async function adminDepositReview({input,db,clock,resolveStaff}){
 const read=input?.action==="deposit-review",write=input?.action==="deposit-review-decide",approveHeld=input?.action==="refund-approve-held";
 if(!(read&&exact(input,["action","month","page"])&&month(input.month)&&Number.isInteger(input.page)&&input.page>=1&&input.page<=1000||approveHeld&&exact(input,["action","depositId","reason"])&&typeof input.depositId==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(input.depositId)&&validReason(input.reason)||write&&exact(input,["action","caseId","decision","reason"])&&hash(input.caseId)&&["approved","rejected"].includes(input.decision)&&validReason(input.reason)))return fail("INVALID_INPUT");
 try{const a=await resolveStaff();if(!canRead(a)||(write||approveHeld)&&!canReview(a))return fail("ADMIN_ACCESS_REQUIRED");const repo=createSchedulingRepository({db,clock:clock.now});
 for(let i=0;i<4;i++){
  const snap=await repo.read(),s=snap.state,now=clock.now(),b=await resolveStaff();if(!same(a,b)||!canRead(b)||(write||approveHeld)&&!canReview(b))return fail("ADMIN_ACCESS_REQUIRED");
  if(read){const view=projectDepositReview(s,input.month,input.page,now,canReview(b));const fresh=await repo.read(),c=await resolveStaff();if(!same(a,c)||!canRead(c))return fail("ADMIN_ACCESS_REQUIRED");if(fresh.version!==snap.version)continue;return {ok:true,status:"DEPOSIT_REVIEW",review:view};}
  if(approveHeld){
   const d=deposits(s).find(x=>x.id===input.depositId&&x.status==="settled");
   if(!d)return fail("REFUND_NOT_REVIEWABLE");
   const ref=digest(["a9-held-refund",d.id,d.paymentId]),caseId=digest(["refund-due",d.childId,d.month,ref]);
   const old=reviews(s).find(x=>x.caseId===caseId);
   if(old)return old.decision==="approved"&&old.reason===input.reason?{ok:true,status:"REFUND_REVIEW_RECORDED",caseId,decision:"approved"}:fail("REFUND_ALREADY_REVIEWED");
   const balance=depositBalance(s,d.childId,d.month),rows=n4(s).ledger.filter(x=>x.childId===d.childId&&x.month===d.month),last=rows.filter(x=>x.kind==="paid").at(-1);
   if(balance.held!==5000||balance.due!==0||last?.reference!==digest(["deposit-charge",d.paymentId])||rows.some(x=>x.parentId!==d.parentId)||deposits(s).some(x=>x.childId===d.childId&&x.status!=="settled")||refundCases(s).some(x=>x.paymentId===d.paymentId)||d.paidAt>now)return fail("REFUND_NOT_REVIEWABLE");
   if(reviews(s).length>=500)return fail("REFUND_REVIEW_LIMIT");
   const ledger=structuredClone(n4(s));appendLedger(ledger,d,d.month,"refund-due",ref,now);
   const next={...s,n4:ledger,refundReviews:[...reviews(s),{caseId,depositId:d.id,paymentId:d.paymentId,decision:"approved",reason:input.reason,staffId:b.staffId,at:now}]};
   const final=await resolveStaff();if(!same(a,final)||!canReview(final))return fail("ADMIN_ACCESS_REQUIRED");
   const saved=await repo.compareAndSet(snap.version,next);if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("REFUND_REVIEW_UNCONFIRMED");return {ok:true,status:"REFUND_REVIEW_RECORDED",caseId,decision:"approved"};
  }
  const c=refundCases(s).find(x=>x.id===input.caseId),old=reviews(s).find(x=>x.caseId===input.caseId);
  if(old)return old.decision===input.decision&&old.reason===input.reason?{ok:true,status:"REFUND_REVIEW_RECORDED",caseId:old.caseId,decision:old.decision}:fail("REFUND_ALREADY_REVIEWED");
  if(!c||!c.depositId||!c.paymentId||c.paidAt!==null||c.dueAt>now||depositBalance(s,c.childId,c.month).due!==5000)return fail("REFUND_NOT_REVIEWABLE");
  if(reviews(s).length>=500)return fail("REFUND_REVIEW_LIMIT");
  const next={...s,refundReviews:[...reviews(s),{caseId:c.id,depositId:c.depositId,paymentId:c.paymentId,decision:input.decision,reason:input.reason,staffId:b.staffId,at:now}]};
  const final=await resolveStaff();if(!same(a,final)||!canReview(final))return fail("ADMIN_ACCESS_REQUIRED");
  const result=await repo.compareAndSet(snap.version,next);if(result.status==="conflict")continue;if(result.status!=="committed")return fail("REFUND_REVIEW_UNCONFIRMED");
  return {ok:true,status:"REFUND_REVIEW_RECORDED",caseId:c.id,decision:input.decision};
 }return fail("REFUND_REVIEW_CHANGED");}catch{return fail("DEPOSIT_REVIEW_UNAVAILABLE");}
}
