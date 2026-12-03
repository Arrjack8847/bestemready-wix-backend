// A9: verified parent-only deposit collection, fixed RM50 sandbox checkout.
import {randomUUID} from "node:crypto";
import {enrollmentMerchantConfirmed} from "./parent-payment-verification.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {deposits,closedDeposits} from "./booking/deposit-state.js";
import {n4,digest,appendLedger,depositBalance,monthlyNoShows} from "./booking/automation-state.js";
import {POLICY,businessDay} from "./booking/policy.js";
import {readInitialMembership} from "./membership-status.js";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x),amount=x=>["number","string"].includes(typeof x)&&/^50(?:\.0{1,2})?$/.test(String(x));
const url=x=>{try{const u=new URL(x);return typeof x==="string"&&u.protocol==="https:"&&u.hostname==="securecheckout.sandbox.hit-pay.com"&&!u.username&&!u.password&&!u.port&&u.pathname.startsWith("/payment-request/");}catch{return false;}};
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
export function createSandboxDepositRequest({apiKey,request}){
 if(typeof apiKey!=="string"||!apiKey.trim())throw Error("SANDBOX_CONFIG_REQUIRED");
 return async reference=>{
 if(!/^deposit-[a-f0-9-]{36}$/.test(reference))throw Error("INVALID_REFERENCE");
 const r=await request("https://api.sandbox.hit-pay.com/v1/payment-requests",{method:"POST",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest","Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:new URLSearchParams({amount:"50.00",currency:"MYR",purpose:"BE STEM READY sandbox attendance deposit",reference_number:reference,allow_repeated_payments:"false",send_email:"false",send_sms:"false",expires_after:"30 mins"}).toString(),redirect:"error"});
 if(!r.ok)throw Error("DEPOSIT_UNCONFIRMED");const p=await r.json();
 if(!id(p.id)||!url(p.url)||p.reference_number!==reference||!amount(p.amount)||String(p.currency).toUpperCase()!=="MYR"||p.status!=="pending")throw Error("DEPOSIT_UNCONFIRMED");return {providerId:p.id,checkoutUrl:p.url};
 };
}
export function verifyDeposit(d,o){
 const p=o?.provider,q=p?.payments?.[0];
 if(!enrollmentMerchantConfirmed(o)||p.id!==d.providerId||p.reference_number!==d.id||String(p.currency).toUpperCase()!=="MYR"||!amount(p.amount))return null;
 if(p.status!=="completed"||!Array.isArray(p.payments)||p.payments.length!==1||!id(q?.id)||q.status!=="succeeded"||String(q.currency).toUpperCase()!=="MYR"||!amount(q.amount)||!/^(0)(?:\.0{1,2})?$/.test(String(q.refunded_amount)))return null;
 return q.id;
}
export async function dispatchParentDeposit({input,db,crypto,clock,parentId,studentId,accountId,authority,depositProviderFor,lookupFor,recoverySearchFor}){
 if(!["parent-deposit-status","parent-deposit-create","parent-deposit-verify"].includes(input?.action)||Object.keys(input).length!==1)return reply(400,"INVALID_INPUT");
 try{
 const repo=createSchedulingRepository({db,clock:clock.now}),o={childId:studentId,parentId};
 const authorized=async()=>await authority()===parentId;
 const eligible=async()=>{const m=await readInitialMembership({db,crypto,clock,studentId,accountId});return m.status==="active"&&await authorized();};
 if(!await authorized())return reply(401,"NOT_AUTHORIZED");
 const project=s=>{const month=businessDay(clock.now()).slice(0,7),b=depositBalance(s,studentId,month),d=deposits(s).find(x=>x.childId===studentId&&x.parentId===parentId&&x.status!=="settled"),required=monthlyNoShows(s,studentId,month)>=POLICY.noShowsBeforeDeposit&&b.held!==5000;return {month,required,held:b.held,due:b.due,deposit:d};};
 async function present(s){if(!await authorized())return reply(401,"NOT_AUTHORIZED");const p=project(s),d=p.deposit;return reply(200,"DEPOSIT_STATUS",{deposit:{month:p.month,required:p.required,held:p.held,due:p.due,amountMinor:5000,currency:"MYR",status:d?d.status==="pending"&&url(d.checkoutUrl)?"pending":"reconciliation-required":p.held===5000?"held":p.required?"required":"clear",checkoutUrl:d?.status==="pending"&&url(d.checkoutUrl)?d.checkoutUrl:null}});}
 let snap=await repo.read(),s=snap.state,p=project(s),d=p.deposit;
 if(deposits(s).some(x=>x.childId===studentId&&x.parentId!==parentId)||n4(s).ledger.some(x=>x.childId===studentId&&x.parentId!==parentId))return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 const terminal=(record,providerId,observation)=>{
  const q=observation?.provider;
  return enrollmentMerchantConfirmed(observation)&&q.id===providerId&&q.reference_number===record.id&&amount(q.amount)&&String(q.currency).toUpperCase()==="MYR"&&["expired","canceled"].includes(q.status)&&Array.isArray(q.payments)&&q.payments.length===0?{providerId,status:q.status,observedAt:clock.now()}:null;
 };
 async function closeUnpaid(original,proof){
  for(let i=0;i<4;i++){
   const currentSnap=await repo.read(),current=deposits(currentSnap.state).find(x=>x.id===original.id);
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   if(!current){
    const saved=closedDeposits(currentSnap.state).find(x=>x.id===original.id);
    return saved?.childId===studentId&&saved.parentId===parentId&&saved.terminalProof.providerId===proof.providerId&&saved.terminalProof.status===proof.status?present(currentSnap.state):reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   }
   if(current.childId!==studentId||current.parentId!==parentId||current.requestKey!==original.requestKey||current.month!==original.month||!["dispatching","pending"].includes(current.status)||(current.status==="pending"&&current.providerId!==proof.providerId))return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   const next={...currentSnap.state,deposits:deposits(currentSnap.state).filter(x=>x.id!==original.id),closedDeposits:[...closedDeposits(currentSnap.state),{...current,terminalProof:proof}]};
   const saved=await repo.compareAndSet(currentSnap.version,next);
   if(saved.status==="conflict")continue;
   if(saved.status!=="committed")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   return present((await repo.read()).state);
  }
  return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 }
 if(input.action==="parent-deposit-status")return present(s);
 if(input.action==="parent-deposit-create"){
 if(d||!p.required||p.due!==0)return present(s);
 if(!await eligible())return reply(409,"MEMBERSHIP_REQUIRED");
 const prior=closedDeposits(s).filter(x=>x.childId===studentId&&x.parentId===parentId).at(-1);
 if(prior){
  const providerId=prior.terminalProof.providerId,proof=terminal(prior,providerId,await (await lookupFor())(providerId));
  if(!proof||proof.status!==prior.terminalProof.status)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 }
 const provider=await depositProviderFor();
 d={id:"deposit-"+randomUUID(),...o,month:p.month,requestKey:digest(["a9-deposit",studentId,parentId,p.month,randomUUID()]),createdAt:clock.now(),status:"dispatching",amountMinor:5000,currency:"MYR",providerId:null,paymentId:null,eventKey:null,paidAt:null};
 const saved=await repo.compareAndSet(snap.version,{...s,deposits:[...deposits(s),d]});if(saved.status!=="committed")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 if(!await eligible())return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 const bound=await provider(d.id);
 for(let i=0;i<4;i++){snap=await repo.read();s=snap.state;const current=deposits(s).find(x=>x.id===d.id);if(current?.status!=="dispatching")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");if(!await authorized())return reply(401,"NOT_AUTHORIZED");
 const result=await repo.compareAndSet(snap.version,{...s,deposits:deposits(s).map(x=>x.id===d.id?{...x,...bound,status:"pending"}:x)});if(result.status==="conflict")continue;if(result.status!=="committed")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");return present((await repo.read()).state);}
 return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 }
 // Explicit verification can recover an interrupted POST from read-only provider evidence.
 if(d?.status==="dispatching"&&recoverySearchFor){
  const search=await recoverySearchFor(),providerId=await search(d.id);
  if(!id(providerId))return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
  const observation=await (await lookupFor())(providerId),provider=observation?.provider;
  const proof=terminal(d,providerId,observation);if(proof)return await closeUnpaid(d,proof);
  if(!enrollmentMerchantConfirmed(observation)||provider.id!==providerId||provider.reference_number!==d.id||!amount(provider.amount)||String(provider.currency).toUpperCase()!=="MYR"||!url(provider.url)||provider.allow_repeated_payments!==false||(provider.status!=="pending"&&!verifyDeposit({...d,providerId},observation)))return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
  const original=d;
  let recovered=false;
  for(let i=0;i<4;i++){
   snap=await repo.read();s=snap.state;
   const current=deposits(s).find(x=>x.id===original.id);
   if(!current||current.childId!==studentId||current.parentId!==parentId||current.requestKey!==original.requestKey||current.month!==original.month)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   if(current.status==="settled")return current.providerId===providerId?present(s):reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   if(current.status==="pending"){
    if(current.providerId!==providerId||current.checkoutUrl!==provider.url)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
    d=current;recovered=true;break;
   }
   if(current.status!=="dispatching")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   const result=await repo.compareAndSet(snap.version,{...s,deposits:deposits(s).map(x=>x.id===original.id?{...x,providerId,checkoutUrl:provider.url,status:"pending"}:x)});
   if(result.status==="conflict")continue;
   if(result.status!=="committed")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   snap=await repo.read();s=snap.state;
   d=deposits(s).find(x=>x.id===original.id);
   if(d?.providerId!==providerId||d.childId!==studentId||d.parentId!==parentId||d.requestKey!==original.requestKey||d.month!==original.month)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   if(d.status==="settled")return present(s);
   if(d.status!=="pending"||d.checkoutUrl!==provider.url)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
   recovered=true;break;
  }
  if(!recovered)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
  if(provider.status==="pending")return present(s);
 }
 if(!d||d.status!=="pending")return present(s);
 const observation=await (await lookupFor())(d.providerId),proof=terminal(d,d.providerId,observation);
 if(proof)return await closeUnpaid(d,proof);
 const paymentId=verifyDeposit(d,observation);if(!paymentId)return reply(409,"DEPOSIT_PAYMENT_UNVERIFIED");
 for(let i=0;i<4;i++){
 snap=await repo.read();s=snap.state;const current=deposits(s).find(x=>x.id===d.id);
 if(!current||current.providerId!==d.providerId||current.childId!==studentId||current.parentId!==parentId)return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 if(current.status==="settled")return current.paymentId===paymentId?present(s):reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 if(current.status!=="pending"||(depositBalance(s,studentId,d.month).held!==0||depositBalance(s,studentId,d.month).due!==0)||deposits(s).some(x=>x.id!==d.id&&x.paymentId===paymentId))return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 if(!await authorized())return reply(401,"NOT_AUTHORIZED");
 const at=clock.now(),ledger=structuredClone(n4(s));appendLedger(ledger,o,d.month,"paid",digest(["deposit-charge",paymentId]),at);
 const saved=await repo.compareAndSet(snap.version,{...s,n4:ledger,deposits:deposits(s).map(x=>x.id===d.id?{...x,status:"settled",paymentId,eventKey:digest(["sandbox-deposit",d.id,d.providerId,paymentId]),paidAt:at}:x)});
 if(saved.status==="conflict")continue;if(saved.status!=="committed")return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");return present((await repo.read()).state);
 }
 return reply(409,"DEPOSIT_RECONCILIATION_REQUIRED");
 }catch{return reply(503,"DEPOSIT_RECONCILIATION_REQUIRED");}
}
