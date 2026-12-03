// Sandbox only. Durable intent before network mutation; independent GET before ledger settlement.
import {createSchedulingRepository} from "./booking/repository.js";
import {refundCases,reviews} from "./booking/refund-review.js";
import {deposits} from "./booking/deposit-state.js";
import {n4,appendLedger,digest,depositBalance} from "./booking/automation-state.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(x),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),amount=x=>["number","string"].includes(typeof x)&&/^50(?:\.0{1,2})?$/.test(String(x));
const fail=status=>({ok:false,status}),authorized=a=>a?.permissions?.includes("finance:read")&&a.permissions.includes("finance:refund"),same=(a,b)=>authorized(b)&&a.staffId===b.staffId&&a.version===b.version;
const executions=s=>s.refundExecutions??[];
export function validateRefundExecutions(s){
 const a=executions(s),cases=refundCases(s);
 if(!Array.isArray(a)||a.length>500||new Set(a.map(x=>x.caseId)).size!==a.length||a.some(x=>!exact(x,["caseId","paymentId","startedAt","receiptId"])||!hash(x.caseId)||typeof x.paymentId!=="string"||!Number.isSafeInteger(x.startedAt)||x.startedAt<=0||!(x.receiptId===null||id(x.receiptId))||!cases.some(c=>c.id===x.caseId&&c.paymentId===x.paymentId&&c.dueAt<=x.startedAt)||!reviews(s).some(r=>r.caseId===x.caseId&&r.decision==="approved"&&r.at<=x.startedAt)))throw Error("INVALID_REFUND_EXECUTION");
 if(new Set(a.filter(x=>x.receiptId!==null).map(x=>x.receiptId)).size!==a.filter(x=>x.receiptId!==null).length)throw Error("DUPLICATE_REFUND_RECEIPT");
}
export function createSandboxRefundProvider({apiKey,merchant,request}){
 if(typeof apiKey!=="string"||!apiKey.trim()||!id(merchant))throw Error("SANDBOX_CONFIG_REQUIRED");
 const headers={"X-BUSINESS-API-KEY":apiKey,"Content-Type":"application/json",Accept:"application/json"};
 const base="https://api.sandbox.hit-pay.com/v1/";
 async function call(path,options){const r=await request(base+path,{...options,redirect:"error"});if(!r.ok)throw Error("SANDBOX_PROVIDER_UNCONFIRMED");return r.json();}
 return {async original(d){const p=await call("payment-requests/"+encodeURIComponent(d.providerId),{method:"GET",headers});const owners=[p.business_id,p.location?.business_id].filter(x=>x!=null);const q=p.payments?.[0];if(p.id!==d.providerId||p.reference_number!==d.id||!owners.length||owners.some(x=>x!==merchant)||p.status!=="completed"||String(p.currency).toUpperCase()!=="MYR"||!amount(p.amount)||p.payments?.length!==1||q?.id!==d.paymentId||q.status!=="succeeded"||String(q.currency).toUpperCase()!=="MYR"||!amount(q.amount))throw Error("ORIGINAL_PAYMENT_MISMATCH");return {refundedAmount:q.refunded_amount};},
 async create(paymentId,key){const p=await call("refund",{method:"POST",headers:{...headers,"Idempotency-Key":key},body:JSON.stringify({payment_id:paymentId,amount:50,send_email:"false"})});if(!id(p.id)||p.payment_id!==paymentId)throw Error("REFUND_UNCONFIRMED");return p.id;},
 async lookup(receiptId){return call("refund/"+encodeURIComponent(receiptId),{method:"GET",headers});}};
}
export function verifiedRefund(p,c,receipt,now,startedAt){
 const at=Date.parse(p?.refunded_at);
 return p?.id===receipt&&p.payment_id===c.paymentId&&p.status==="succeeded"&&String(p.currency).toUpperCase()==="MYR"&&amount(p.amount_refunded)&&amount(p.total_amount)&&Number.isSafeInteger(at)&&at>=c.dueAt&&at>=startedAt-1000&&at<=now?{at,eventKey:digest(["sandbox-refund",receipt,c.paymentId,5000,at])}:null;
}
export async function adminRefundExecute({input,db,clock,resolveStaff,refundProviderFor}){
 const execute=input?.action==="refund-execute",reconcile=input?.action==="refund-reconcile";
 if(!(execute&&exact(input,["action","caseId"])&&hash(input.caseId)||reconcile&&exact(input,["action","caseId","receiptId"])&&hash(input.caseId)&&id(input.receiptId)))return fail("INVALID_INPUT");
 try{
 const actor=await resolveStaff();if(!authorized(actor))return fail("ADMIN_ACCESS_REQUIRED");
 const repo=createSchedulingRepository({db,clock:clock.now}),provider=await refundProviderFor();
 let snap=await repo.read(),s=snap.state,c=refundCases(s).find(x=>x.id===input.caseId),review=reviews(s).find(x=>x.caseId===input.caseId),d=deposits(s).find(x=>x.id===c?.depositId);
 if(!c||!d||review?.decision!=="approved"||d.paymentId!==c.paymentId||review.paymentId!==d.paymentId)return fail("REFUND_NOT_REVIEWABLE");
 const paid=()=>({ok:true,status:"REFUND_SETTLED",caseId:c.id});
 let x=executions(s).find(x=>x.caseId===c.id);
 if(c.paidAt!==null)return x?.receiptId&&(!reconcile||input.receiptId===x.receiptId)?paid():fail("REFUND_NOT_REVIEWABLE");
 if(depositBalance(s,c.childId,c.month).due!==5000)return fail("REFUND_NOT_REVIEWABLE");
 // A new POST requires proof of the original sandbox charge and no prior refund.
 if(!x){
  if(reconcile)return fail("REFUND_EXECUTION_REQUIRED");
  const original=await provider.original(d);
  if(!/^(0)(?:\.0{1,2})?$/.test(String(original.refundedAmount)))return fail("REFUND_RECONCILIATION_REQUIRED");
  if(!same(actor,await resolveStaff()))return fail("ADMIN_ACCESS_REQUIRED");
  x={caseId:c.id,paymentId:c.paymentId,startedAt:clock.now(),receiptId:null};
  const saved=await repo.compareAndSet(snap.version,{...s,refundExecutions:[...executions(s),x]});
  if(saved.status!=="committed")return fail("REFUND_EXECUTION_UNCONFIRMED");
 }
 // Reuse the same provider idempotency key within a conservative 23-hour window.
 let receipt=x.receiptId;
 if(reconcile){if(receipt&&receipt!==input.receiptId)return fail("REFUND_RECEIPT_MISMATCH");receipt=input.receiptId;}
 if(!receipt){
  if(clock.now()-x.startedAt>=23*3600000)return fail("REFUND_RECONCILIATION_REQUIRED");
  if(!same(actor,await resolveStaff()))return fail("ADMIN_ACCESS_REQUIRED");
  receipt=await provider.create(c.paymentId,digest(["a9-refund",c.id,c.paymentId]));
 }
 for(let i=0;i<5;i++){
  snap=await repo.read();s=snap.state;const current=executions(s).find(y=>y.caseId===c.id);
  if(!current||current.paymentId!==x.paymentId||current.startedAt!==x.startedAt||current.receiptId&&current.receiptId!==receipt||executions(s).some(y=>y.caseId!==c.id&&y.receiptId===receipt))return fail("REFUND_RECEIPT_MISMATCH");
  const fresh=refundCases(s).find(y=>y.id===c.id);
  if(!fresh)return fail("REFUND_NOT_REVIEWABLE");
  if(fresh.paidAt!==null)return current.receiptId===receipt?paid():fail("REFUND_RECEIPT_MISMATCH");
  if(!same(actor,await resolveStaff()))return fail("ADMIN_ACCESS_REQUIRED");
  if(current.receiptId===null){
   if(reconcile&&!verifiedRefund(await provider.lookup(receipt),c,receipt,clock.now(),x.startedAt))return fail("REFUND_SETTLEMENT_PENDING");
   const saved=await repo.compareAndSet(snap.version,{...s,refundExecutions:executions(s).map(y=>y.caseId===c.id?{...y,receiptId:receipt}:y)});
   if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("REFUND_EXECUTION_UNCONFIRMED");continue;
  }
  const proof=verifiedRefund(await provider.lookup(receipt),c,receipt,clock.now(),x.startedAt);
  if(!proof)return fail("REFUND_SETTLEMENT_PENDING");
  if(!same(actor,await resolveStaff()))return fail("ADMIN_ACCESS_REQUIRED");
  if(depositBalance(s,c.childId,c.month).due!==5000)return fail("REFUND_NOT_REVIEWABLE");
  const at=clock.now(),ledger=structuredClone(n4(s));appendLedger(ledger,c,c.month,"refund-paid",receipt,at);
  const next={...s,n4:ledger,refunds:[...(s.refunds??[]),{childId:c.childId,parentId:c.parentId,month:c.month,staffId:actor.staffId,receiptId:receipt,eventKey:proof.eventKey,at,note:review.reason}]};
  const saved=await repo.compareAndSet(snap.version,next);if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("REFUND_EXECUTION_UNCONFIRMED");return paid();
 }
 return fail("REFUND_EXECUTION_UNCONFIRMED");
 }catch{return fail("REFUND_EXECUTION_UNCONFIRMED");}
}
