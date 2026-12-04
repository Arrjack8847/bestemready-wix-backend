import {initialMembershipEnd} from "./initial-membership.js";
export const RENEWAL_SCOPE="m4-renewal-ledger-v1",C="SandboxBillingState";
const PAYMENT_READ_BATCH=4;
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export const renewalKey=(crypto,studentId)=>"membership-m4-"+crypto.identityDigest(RENEWAL_SCOPE,studentId);
export const renewalIdentity=m=>({scope:RENEWAL_SCOPE,environment:"sandbox",parentId:m.parentId,studentId:m.studentId,accountId:m.accountId,initialReference:m.reference});
export const encodeRenewal=(crypto,record)=>({environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(record)});
export async function readRenewalLedger({db,crypto,initial}){
 const identity=renewalIdentity(initial),key=renewalKey(crypto,initial.studentId),row=await db.get(C,key);
 if(!row)return {key,row:null,record:{...identity,history:[],pending:null},expiresAt:initial.expiresAt};
 const r=JSON.parse(row.stateJson);
 if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||Object.entries(identity).some(([k,v])=>r[k]!==v)||!Array.isArray(r.history)||r.history.length>120)throw Error("INVALID_RENEWAL_LEDGER");
 let expiresAt=initial.expiresAt,last=initial.activatedAt;const payments=new Set([initial.paymentId]),references=new Set([initial.reference]),claims=[];
 for(const e of r.history){
  if(!/^m4-[a-f0-9]{32}$/.test(e.reference??"")||references.has(e.reference)||!id(e.providerId)||!id(e.paymentId)||payments.has(e.paymentId)||e.previousExpiresAt!==expiresAt||!Number.isSafeInteger(e.verifiedAt)||e.verifiedAt<last||e.startsAt!==Math.max(expiresAt,e.verifiedAt)||e.expiresAt!==initialMembershipEnd(e.startsAt))throw Error("INVALID_RENEWAL_HISTORY");
  const expected={scope:"m4-renewal-payment-binding",parentId:initial.parentId,studentId:initial.studentId,reference:e.reference,providerId:e.providerId,paymentId:e.paymentId,amountMinor:36000,currency:"MYR"};
  claims.push({key:"p6-"+crypto.identityDigest("m1-p6-payment-binding",e.paymentId),expected});
  payments.add(e.paymentId);references.add(e.reference);expiresAt=e.expiresAt;last=e.verifiedAt;
 }
 const closed=r.closed??[];
 const terminalProof=p=>{const t=p?.terminalProof;return !!t&&id(t.providerId)&&["expired","canceled"].includes(t.status)&&Number.isSafeInteger(t.observedAt)&&t.observedAt>=p.createdAt&&(p.status!=="bound"||p.providerId===t.providerId);};
 const validAttempt=p=>p&&/^m4-[a-f0-9]{32}$/.test(p.reference??"")&&Number.isSafeInteger(p.createdAt)&&p.createdAt>=initial.activatedAt&&Number.isSafeInteger(p.previousExpiresAt)&&["reserved","bound"].includes(p.status)&&(p.status!=="bound"||id(p.providerId)&&typeof p.checkoutUrl==="string");
 if(!Array.isArray(closed)||closed.length>100)throw Error("INVALID_CLOSED_RENEWALS");
 for(const p of closed){if(!validAttempt(p)||references.has(p.reference)||!terminalProof(p)||p.paymentId!=null)throw Error("INVALID_CLOSED_RENEWAL");references.add(p.reference);}
 const p=r.pending;
 if(p!==null&&(!p||!/^m4-[a-f0-9]{32}$/.test(p.reference??"")||references.has(p.reference)||p.previousExpiresAt!==expiresAt||!Number.isSafeInteger(p.createdAt)||p.createdAt<last||!["reserved","bound"].includes(p.status)||(p.status==="bound"&&(!id(p.providerId)||typeof p.checkoutUrl!=="string"))))throw Error("INVALID_RENEWAL_PENDING");
 if(p?.terminalProof&&!terminalProof(p))throw Error("INVALID_RENEWAL_TERMINAL_PROOF");
 // Validate the entire chronological history first, then verify every payment
 // binding in bounded parallel batches. Never cache a payment decision.
 for(let i=0;i<claims.length;i+=PAYMENT_READ_BATCH){
  await Promise.all(claims.slice(i,i+PAYMENT_READ_BATCH).map(async({key,expected})=>{
   const claim=await db.get(C,key);
   if(!claim||claim.environment!=="sandbox-qa")throw Error("INVALID_RENEWAL_PAYMENT");
   const record=JSON.parse(claim.stateJson);
   if(!record||Object.entries(expected).some(([k,v])=>record[k]!==v))throw Error("INVALID_RENEWAL_PAYMENT");
  }));
 }
 const fresh=await db.get(C,key);if(!fresh||fresh.stateVersion!==row.stateVersion||fresh.stateJson!==row.stateJson)throw Error("RENEWAL_CHANGED");
 return {key,row,record:r,expiresAt};
}
