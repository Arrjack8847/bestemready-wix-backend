// Manual sandbox renewal, one unresolved checkout per enrolled student. Never charges automatically.
import {initialMembershipEnd} from "./initial-membership.js";
import {validateEnrollmentPayment} from "./parent-payment-verification.js";
import {readInitialMembership} from "./membership-status.js";
import {C,readRenewalLedger,encodeRenewal} from "./membership-renewal-ledger.js";
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
export async function dispatchMembershipRenewal({input,initial,parentId,db,crypto,clock,authority,providerFor,lookupFor,recoverySearchFor,allowedUrl}){
 const create=input.action==="parent-renewal-create",verify=input.action==="parent-renewal-verify";
 if(create?(!exact(input,["action","accepted","expectedExpiresAt"])||input.accepted!==true||!Number.isSafeInteger(input.expectedExpiresAt)):!exact(input,["action"]))return reply(400,"INVALID_INPUT");
 if(initial?.status!=="verified"||initial.parentId!==parentId)return reply(409,"MEMBERSHIP_NOT_ENROLLED");
 const studentId="qa-j2-"+crypto.identityDigest("m1-p7-paid-child",initial.reference);
 const grant=await db.get(C,"membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",studentId));
 if(!grant)return reply(409,"MEMBERSHIP_NOT_ENROLLED");
 const m=JSON.parse(grant.stateJson);
 if(m.parentId!==parentId||m.reference!==initial.reference||m.paymentId!==initial.paymentId||m.providerId!==initial.providerId)return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
 const membership=await readInitialMembership({db,crypto,clock,studentId,accountId:m.accountId});
 if(membership.status==="not_enrolled"||await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 const account=await db.get("M1StudentAccounts",m.accountId);
 if(account?.studentId!==studentId||account.accountStatus!=="preview-test")return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
 const read=()=>readRenewalLedger({db,crypto,initial:m});
 let state=await read();
 const info=s=>({expiresAt:s.expiresAt,amountMinor:36000,currency:"MYR"});
 async function present(s,success="RENEWAL_AVAILABLE"){
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  const p=s.record.pending;
  if(!p)return reply(200,success,info(s));
  if(p.terminalProof)return reply(200,"RENEWAL_AVAILABLE",info(s));
  if(p.status==="bound"&&allowedUrl(p.checkoutUrl))return reply(200,"RENEWAL_PENDING",{...info(s),checkoutUrl:p.checkoutUrl});
  return reply(409,"RECONCILIATION_REQUIRED");
 }
 async function save(s,record){
  const next=encodeRenewal(crypto,record);
  return s.row?db.replaceIfVersion(C,s.key,s.row.stateVersion,next):db.insert(C,s.key,next);
 }
 const terminal=(p,providerId,observation)=>{
  const v=validateEnrollmentPayment({...p,providerId},observation),q=observation?.provider;
  return v.status==="PAYMENT_NOT_COMPLETED"&&["expired","canceled"].includes(q?.status)&&Array.isArray(q.payments)&&q.payments.length===0?{providerId,status:q.status,observedAt:clock.now()}:null;
 };
 async function markClosed(p,proof){
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  if(p.terminalProof)return p.terminalProof.providerId===proof.providerId&&p.terminalProof.status===proof.status?present(state):reply(409,"RECONCILIATION_REQUIRED");
  if(await save(state,{...state.record,pending:{...p,terminalProof:proof}})!==true)return reply(409,"RECONCILIATION_REQUIRED");
  const fresh=await read();
  if(fresh.record.pending?.reference!==p.reference||fresh.record.pending.terminalProof?.providerId!==proof.providerId)return reply(409,"RECONCILIATION_REQUIRED");
  return present(fresh);
 }
 if(verify){
  let p=state.record.pending;
  if(!p)return present(state,state.record.history.length?"RENEWAL_VERIFIED":"RENEWAL_AVAILABLE");
  let observation;
  if(p.status==="reserved"&&recoverySearchFor){
   let recovered;
   try{
    const search=await recoverySearchFor(),providerId=await search(p.reference);
    if(!id(providerId))return reply(409,"RECONCILIATION_REQUIRED");
    observation=await (await lookupFor())(providerId);
    const provider=observation?.provider,evidence=validateEnrollmentPayment({...p,providerId},observation);
    const proof=terminal(p,providerId,observation);if(proof)return await markClosed(p,proof);
    if(!allowedUrl(provider?.url)||provider.allow_repeated_payments!==false||(!evidence.ok&&evidence.status!=="PAYMENT_PENDING"))return reply(409,"RECONCILIATION_REQUIRED");
    recovered={...p,status:"bound",providerId,checkoutUrl:provider.url};
   }catch{return reply(409,"RECONCILIATION_REQUIRED");}
   if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
   if(await save(state,{...state.record,pending:recovered})!==true)return reply(409,"RECONCILIATION_REQUIRED");
   state=await read();
   p=state.record.pending;
   if(p?.reference!==recovered.reference||p.status!=="bound"||p.providerId!==recovered.providerId||p.checkoutUrl!==recovered.checkoutUrl)return reply(409,"RECONCILIATION_REQUIRED");
  }
  if(p.status!=="bound"||!allowedUrl(p.checkoutUrl))return reply(409,"RECONCILIATION_REQUIRED");
  if(!observation)try{observation=await (await lookupFor())(p.providerId);}catch{return reply(503,"PAYMENT_LOOKUP_UNAVAILABLE");}
  const evidence=validateEnrollmentPayment(p,observation);
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  const proof=terminal(p,p.providerId,observation);if(proof)return await markClosed(p,proof);
  if(!evidence.ok)return evidence.status==="PAYMENT_PENDING"&&!p.terminalProof?present(state):reply(409,evidence.status);
  const claimKey="p6-"+crypto.identityDigest("m1-p6-payment-binding",evidence.paymentId);
  const claim={scope:"m4-renewal-payment-binding",parentId,studentId,reference:p.reference,providerId:p.providerId,paymentId:evidence.paymentId,amountMinor:36000,currency:"MYR"};
  if(!await db.get(C,claimKey))await db.insert(C,claimKey,encodeRenewal(crypto,claim));
  const confirmed=await db.get(C,claimKey);
  if(!confirmed||confirmed.environment!=="sandbox-qa"||Object.entries(claim).some(([k,v])=>JSON.parse(confirmed.stateJson)[k]!==v))return reply(409,"PAYMENT_REVIEW_REQUIRED");
  const verifiedAt=clock.now(),startsAt=Math.max(state.expiresAt,verifiedAt);
  const event={reference:p.reference,providerId:p.providerId,paymentId:evidence.paymentId,previousExpiresAt:state.expiresAt,verifiedAt,startsAt,expiresAt:initialMembershipEnd(startsAt)};
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  await save(state,{...state.record,pending:null,history:[...state.record.history,event]});
  const fresh=await read();
  if(!fresh.record.history.some(e=>e.reference===p.reference&&e.paymentId===evidence.paymentId))return reply(409,"RECONCILIATION_REQUIRED");
  return present(fresh,"RENEWAL_VERIFIED");
 }
 if(!create||state.record.pending&&!state.record.pending.terminalProof)return present(state);
 if(input.expectedExpiresAt!==state.expiresAt)return reply(409,"RENEWAL_REFRESH_REQUIRED");
 if(state.record.history.length>=120)return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
 const prior=state.record.pending;
 let closed=state.record.closed??[];
 if(prior){
  if(closed.length>=100)return reply(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
  let proof;
  try{const providerId=prior.status==="bound"?prior.providerId:await (await recoverySearchFor())(prior.reference);if(!id(providerId))return reply(409,"RECONCILIATION_REQUIRED");proof=terminal(prior,providerId,await (await lookupFor())(providerId));}catch{return reply(409,"RECONCILIATION_REQUIRED");}
  if(!proof||proof.providerId!==prior.terminalProof.providerId||proof.status!==prior.terminalProof.status)return reply(409,"RECONCILIATION_REQUIRED");
  closed=[...closed,prior];
 }
 const provider=await providerFor();
 const pending={reference:"m4-"+crypto.newVersion(),previousExpiresAt:state.expiresAt,createdAt:clock.now(),status:"reserved"};
 if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 if(await save(state,{...state.record,pending,...(prior?{closed}:{})})!==true)return reply(409,"RENEWAL_REFRESH_REQUIRED");
 const reserved=await read();
 if(reserved.record.pending?.reference!==pending.reference||reserved.record.pending.status!=="reserved"||await authority()!==parentId)return reply(409,"RECONCILIATION_REQUIRED");
 try{
  const result=await provider(pending.reference);
  if(!id(result?.providerId)||!allowedUrl(result.checkoutUrl))throw Error("PROVIDER_UNCONFIRMED");
  if(await save(reserved,{...reserved.record,pending:{...pending,status:"bound",providerId:result.providerId,checkoutUrl:result.checkoutUrl}})!==true)return reply(409,"RECONCILIATION_REQUIRED");
  const fresh=await read();
  if(fresh.record.pending?.providerId!==result.providerId)return reply(409,"RECONCILIATION_REQUIRED");
  return present(fresh);
 }catch{return reply(409,"RECONCILIATION_REQUIRED");}
}
