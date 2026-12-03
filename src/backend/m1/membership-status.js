// M2: read-only initial membership projection. Expiry is derived from the authoritative server clock.
import {readRenewalLedger} from "./membership-renewal-ledger.js";
import {initialMembershipEnd} from "./initial-membership.js";
const C="SandboxBillingState",scope="m1-initial-membership-v1";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const child=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x);
const dayMs=86400000;
export async function readInitialMembership({db,crypto,clock,studentId,accountId}){
 if(!child(studentId)||!/^s1-[a-f0-9]{64}$/.test(accountId??""))throw Error("INVALID_MEMBERSHIP_IDENTITY");
 const key="membership-m1-"+crypto.identityDigest(scope,studentId);
 const read=async key=>{
  const row=await db.get(C,key);
  if(!row)return null;
  if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||!row.stateVersion)throw Error("INVALID_MEMBERSHIP_RECORD");
  return {version:row.stateVersion,record:JSON.parse(row.stateJson)};
 };
 const saved=await read(key);
 const observe=()=>{
  const now=clock.now();
  if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_CLOCK");
  return now;
 };
 if(!saved)return {status:"not_enrolled",course:"robot",environment:"sandbox",activatedAt:null,expiresAt:null,remainingDays:0,observedAt:observe()};
 const m=saved.record;
 if(m.scope!==scope||m.environment!=="sandbox"||m.studentId!==studentId||m.accountId!==accountId||!child(m.parentId)||m.course!=="robot"||m.amountMinor!==36000||m.currency!=="MYR"||m.status!=="active"||!id(m.paymentId)||!id(m.providerId)||!/^p5-[a-f0-9]{32}$/.test(m.reference??"")||!Number.isSafeInteger(m.activatedAt)||m.activatedAt<=0||m.expiresAt!==initialMembershipEnd(m.activatedAt))throw Error("INVALID_MEMBERSHIP_RECORD");
 const binding=await read("p6-"+crypto.identityDigest("m1-p6-payment-binding",m.paymentId));
 const expected={scope:"m1-p6-payment-binding",parentId:m.parentId,reference:m.reference,providerId:m.providerId,paymentId:m.paymentId,amountMinor:36000,currency:"MYR"};
 if(!binding||Object.entries(expected).some(([k,v])=>binding.record[k]!==v))throw Error("MEMBERSHIP_PAYMENT_BINDING_INVALID");
 const fresh=await read(key);
 if(!fresh||fresh.version!==saved.version||JSON.stringify(fresh.record)!==JSON.stringify(m))throw Error("MEMBERSHIP_CHANGED");
 const ledger=await readRenewalLedger({db,crypto,initial:m});
 const expiresAt=ledger.expiresAt;
 const now=observe();
 if(m.activatedAt>now)throw Error("MEMBERSHIP_START_IN_FUTURE");
 return {status:now<expiresAt?"active":"expired",course:"robot",environment:"sandbox",activatedAt:m.activatedAt,expiresAt,remainingDays:Math.max(0,Math.ceil((expiresAt-now)/dayMs)),observedAt:now};
}
