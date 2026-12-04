// A8: read-only QA payment reconciliation. No provider requests, payment creation or refunds.
import {readMembershipHistory} from "./membership-status.js";
import {readRenewalLedger} from "./membership-renewal-ledger.js";
import {account,clean} from "./admin-students.js";
import {sandboxCheckoutUrl,CHECKOUT_TERMS} from "./parent-membership-checkout.js";
const C="SandboxBillingState",scope="m1-p5-parent-enrollment-v1",child=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x),id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x),stamp=x=>Number.isSafeInteger(x)&&x>0;
// Bound concurrent family work within one page; avoid a burst of ten independent
// history-verification chains. Confirmation reads remain fresh.
const FAMILY_READ_BATCH=3,ARCHIVE_CONFIRM_BATCH=4;
async function mapBatches(items,size,read){
 const result=[];
 for(let i=0;i<items.length;i+=size){
  const batch=await Promise.allSettled(items.slice(i,i+size).map(read));
  const failure=batch.find(x=>x.status==="rejected");
  if(failure)throw failure.reason;
  result.push(...batch.map(x=>x.value));
 }
 return result;
}
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v)),fail=status=>({ok:false,status});
const fixture=(p,k)=>p?.parentId===k&&p.accountStatus==="preview-test"&&p.emailVerified===true&&p.email===k+"@example.invalid";
function decode(row){if(!row||row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||!row.stateVersion||typeof row.stateJson!=="string")throw Error("PAYMENT_RECORD_INVALID");return JSON.parse(row.stateJson);}
const key=(crypto,p)=>"p5-"+crypto.identityDigest(scope,p);
const tx=(p,kind,status,startsAt=null,expiresAt=null)=>({reference:p.reference,kind,status,amountMinor:36000,currency:"MYR",providerId:p.providerId??null,paymentId:p.paymentId??null,recordedAt:p.verifiedAt??p.createdAt,startsAt,expiresAt});
async function initial(db,crypto,parentId,now){
 const row=await db.get(C,key(crypto,parentId));if(!row)return {row:null,p:null};
 const p=decode(row);
 if(p.scope!==scope||p.parentId!==parentId||p.amountMinor!==36000||p.currency!=="MYR"||p.termsVersion!==CHECKOUT_TERMS||!/^p5-[a-f0-9]{32}$/.test(p.reference??"")||!stamp(p.createdAt)||p.createdAt>now||!["reserved","bound","verified"].includes(p.status)||p.status!=="reserved"&&(!id(p.providerId)||!sandboxCheckoutUrl(p.checkoutUrl))||p.status==="verified"&&(!id(p.paymentId)||!stamp(p.verifiedAt)||p.verifiedAt<p.createdAt||p.verifiedAt>now))throw Error("INVALID_CHECKOUT");
 if(p.status==="verified"){
  const binding=decode(await db.get(C,"p6-"+crypto.identityDigest("m1-p6-payment-binding",p.paymentId)));
  const expected={scope:"m1-p6-payment-binding",parentId,reference:p.reference,providerId:p.providerId,paymentId:p.paymentId,amountMinor:36000,currency:"MYR"};
  if(Object.entries(expected).some(([k,v])=>binding[k]!==v))throw Error("INVALID_PAYMENT_BINDING");
 }
 return {row,p};
}
const checkoutStatus=p=>p.status==="reserved"?"reconciliation-required":p.status==="bound"?"checkout-pending":"verified-not-applied";
function closedProof(p,now){
 const t=p?.terminalProof;
 if(!["reserved","bound"].includes(p?.status)||!t)return null;
 if(!id(t.providerId)||(p.status==="bound"&&p.providerId!==t.providerId)||!["expired","canceled"].includes(t.status)||!stamp(t.observedAt)||t.observedAt<p.createdAt||t.observedAt>now)throw Error("INVALID_CLOSED_PROOF");
 return t;
}
function closedTx(p,t,kind="initial"){return tx({...p,providerId:t.providerId,verifiedAt:t.observedAt},kind,"closed-unpaid");}
export async function paymentDetail({db,crypto,clock,parentId,includeArchives=true}){
 const owner=await db.get("Parents",parentId);if(!fixture(owner,parentId))throw Error("INVALID_PARENT");
 const now=clock.now(),{row,p}=await initial(db,crypto,parentId,now);
 const result={parentId,nickname:null,transactions:[]};
 let g=null,gkey=null,ledger=null,a=null;
 if(p){
  const terminal=closedProof(p,now);
  result.transactions.push(terminal?closedTx(p,terminal):tx(p,"initial",checkoutStatus(p)));
  if(p.status==="verified"){
   const studentId="qa-j2-"+crypto.identityDigest("m1-p7-paid-child",p.reference);
   gkey="membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",studentId);g=await db.get(C,gkey);
   if(g){
    const m=decode(g);
    if(m.parentId!==parentId||m.studentId!==studentId||m.reference!==p.reference||m.paymentId!==p.paymentId||m.providerId!==p.providerId||!/^s1-[a-f0-9]{64}$/.test(m.accountId??""))throw Error("INVALID_GRANT_BINDING");
    a=await account(db,m.accountId);if(!a||a.studentId!==studentId)throw Error("INVALID_ACCOUNT");result.nickname=clean(a,now).nickname;
    const history=await readMembershipHistory({db,crypto,clock,studentId,accountId:m.accountId});
    ledger=await readRenewalLedger({db,crypto,initial:m});
    const entries=history.entries;
    if(entries.length!==ledger.record.history.length+1||entries[0].startsAt!==m.activatedAt||entries[0].expiresAt!==m.expiresAt||ledger.expiresAt!==history.membership.expiresAt)throw Error("PAYMENTS_CHANGED");
    result.transactions[0]=tx(p,"initial","applied",m.activatedAt,m.expiresAt);
    for(let i=0;i<ledger.record.history.length;i++){const e=ledger.record.history[i],v=entries[i+1];if(e.verifiedAt!==v.recordedAt||e.startsAt!==v.startsAt||e.expiresAt!==v.expiresAt||e.verifiedAt>now)throw Error("PAYMENTS_CHANGED");result.transactions.push(tx(e,"renewal","applied",e.startsAt,e.expiresAt));}
    if(includeArchives)for(const closed of ledger.record.closed??[]){const proof=closedProof(closed,now);if(!proof)throw Error("INVALID_CLOSED_RENEWAL");result.transactions.push(closedTx(closed,proof,"renewal"));}
    const pending=ledger.record.pending;
    if(pending){if(!stamp(pending.createdAt)||pending.createdAt>now||pending.status==="bound"&&!sandboxCheckoutUrl(pending.checkoutUrl))throw Error("INVALID_PENDING");const proof=closedProof(pending,now);result.transactions.push(proof?closedTx(pending,proof,"renewal"):tx(pending,"renewal",checkoutStatus(pending)));}
   }
  }
 }
 const archives=[];
 if(includeArchives&&p){
  let previous=p.previousClosedReference,after=p.createdAt;
  const seen=new Set([p.reference]);
  while(previous!==undefined){
   if(!/^p5-[a-f0-9]{32}$/.test(previous)||seen.has(previous)||archives.length>=100)throw Error("INVALID_CHECKOUT_HISTORY");
   seen.add(previous);
   const archiveKey="p5-closed-"+crypto.identityDigest("m1-p5-closed-checkout",previous);
   const saved=await db.get(C,archiveKey),v=decode(saved),original=v.original,t=closedProof(original,now);
   if(v.scope!=="m1-p5-closed-checkout-v1"||v.parentId!==parentId||v.reference!==previous||v.amountMinor!==36000||v.currency!=="MYR"||!t||v.status!==t.status||v.providerId!==t.providerId||original.scope!==scope||original.parentId!==parentId||original.reference!==previous||original.amountMinor!==36000||original.currency!=="MYR"||original.termsVersion!==CHECKOUT_TERMS||!stamp(original.createdAt)||t.observedAt>after||original.paymentId!=null||(original.status==="reserved"?original.providerId!=null:original.providerId!==t.providerId||!sandboxCheckoutUrl(original.checkoutUrl)))throw Error("INVALID_CHECKOUT_ARCHIVE");
   archives.push({key:archiveKey,row:saved,transaction:closedTx(original,t)});
   previous=original.previousClosedReference;after=original.createdAt;
  }
  await mapBatches(archives,ARCHIVE_CONFIRM_BATCH,async entry=>{if(JSON.stringify(entry.row)!==JSON.stringify(await db.get(C,entry.key)))throw Error("PAYMENTS_CHANGED");});
 }
 if(JSON.stringify(row)!==JSON.stringify(await db.get(C,key(crypto,parentId)))||gkey&&JSON.stringify(g)!==JSON.stringify(await db.get(C,gkey))||ledger&&JSON.stringify(ledger.row)!==JSON.stringify(await db.get(C,ledger.key))||a&&JSON.stringify(a)!==JSON.stringify(await account(db,a.accountId))||!fixture(await db.get("Parents",parentId),parentId))throw Error("PAYMENTS_CHANGED");
 return {...result,transactions:[...result.transactions.reverse(),...archives.map(x=>x.transaction)].sort((a,b)=>b.recordedAt-a.recordedAt)};
}
export async function adminPayments({input,db,clock,resolveStaff,membershipCryptoFor}){
 const list=input?.action==="payment-families",detail=input?.action==="payment-family-detail";
 if(!(list&&exact(input,["action","page"])&&Number.isInteger(input.page)&&input.page>=1&&input.page<=1000||detail&&exact(input,["action","parentId"])&&child(input.parentId)))return fail("INVALID_INPUT");
 try{
 const a=await resolveStaff();if(!a?.permissions?.includes("finance:read"))return fail("ADMIN_ACCESS_REQUIRED");
 const crypto=await membershipCryptoFor(),now=clock.now();
 let result;
 if(list){const first=await db.listPreviewPaymentParents(input.page);if(!Number.isSafeInteger(first.total)||first.total<0||!Array.isArray(first.items)||first.items.length!==Math.min(10,Math.max(0,first.total-(input.page-1)*10))||new Set(first.items).size!==first.items.length||!first.items.every(child))throw Error("INVALID_DIRECTORY");
 const items=await mapBatches(first.items,FAMILY_READ_BATCH,async parentId=>{try{const d=await paymentDetail({db,crypto,clock,parentId,includeArchives:false});return {parentId,nickname:d.nickname,latest:d.transactions[0]??null,available:true};}catch{return {parentId,nickname:null,latest:null,available:false};}});
 if(JSON.stringify(first)!==JSON.stringify(await db.listPreviewPaymentParents(input.page)))return fail("PAYMENT_DIRECTORY_CHANGED");
 result={ok:true,status:"PAYMENT_FAMILIES",page:input.page,total:first.total,observedAt:now,items};
 }else{const d=await paymentDetail({db,crypto,clock,parentId:input.parentId});result={ok:true,status:"PAYMENT_FAMILY_DETAIL",observedAt:clock.now(),...d};}
 const b=await resolveStaff();if(b?.staffId!==a.staffId||b.version!==a.version||!b.permissions?.includes("finance:read"))return fail("ADMIN_ACCESS_REQUIRED");
 return result;
 }catch{return fail("PAYMENTS_UNAVAILABLE");}
}
