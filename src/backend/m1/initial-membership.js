// Membership M1: durable initial sandbox grant only. Called after P6 live settlement checks and P8 account readback.
const C="SandboxBillingState",scope="m1-initial-membership-v1";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const child=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x);
const fail=(http,status)=>({ok:false,http,status});
// Calendar month in Malaysia (UTC+08:00); clamp month-end to the last valid day.
export function initialMembershipEnd(start){
 if(!Number.isSafeInteger(start)||start<=0)throw Error("INVALID_START");
 const offset=28800000,d=new Date(start+offset);
 if(!Number.isFinite(d.getTime()))throw Error("INVALID_START");
 const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
 const end=new Date(d);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 d.setUTCDate(Math.min(day,end.getUTCDate()));
 const result=d.getTime()-offset;
 if(!Number.isSafeInteger(result)||result<=start)throw Error("INVALID_END");return result;
}
export async function activateInitialMembership({db,crypto,clock,authority,payment,childId,accountId}){
 if(payment?.status!=="verified"||payment.amountMinor!==36000||payment.currency!=="MYR"||!child(payment.parentId)||!child(childId)||!/^s1-[a-f0-9]{64}$/.test(accountId??"")||!id(payment.paymentId)||!id(payment.providerId)||!/^p5-[a-f0-9]{32}$/.test(payment.reference??"")||!Number.isSafeInteger(payment.verifiedAt)||payment.verifiedAt<=0||payment.verifiedAt>clock.now())return fail(409,"PAYMENT_VERIFICATION_REQUIRED");
 const parentId=payment.parentId;
 if(await authority()!==parentId)return fail(401,"NOT_AUTHORIZED");
 const key="membership-m1-"+crypto.identityDigest(scope,childId);
 const identity={scope,environment:"sandbox",studentId:childId,parentId,accountId,paymentId:payment.paymentId,providerId:payment.providerId,reference:payment.reference,course:"robot",amountMinor:36000,currency:"MYR"};
 // Verify durable payment, child and account bindings rather than trust caller-selected IDs.
 const checks=[
 ["p6-"+crypto.identityDigest("m1-p6-payment-binding",payment.paymentId),{scope:"m1-p6-payment-binding",parentId,reference:payment.reference,providerId:payment.providerId,paymentId:payment.paymentId,amountMinor:36000,currency:"MYR"}],
 ["p7-"+crypto.identityDigest("m1-p7-student-enrollment",payment.reference),{scope:"m1-p7-student-enrollment",parentId,reference:payment.reference,providerId:payment.providerId,paymentId:payment.paymentId,childId}],
 ["p8-"+crypto.identityDigest("m1-p8-student-nickname",childId),{scope:"m1-p8-student-nickname",parentId,reference:payment.reference,paymentId:payment.paymentId,childId,accountId}]
 ];
 const [bindings,account,initialGrant]=await Promise.all([Promise.all(checks.map(([k])=>db.get(C,k))),db.get("M1StudentAccounts",accountId),db.get(C,key)]);
 for(let i=0;i<checks.length;i++){
  const r=bindings[i],expected=checks[i][1];
  if(!r||r.environment!=="sandbox-qa"||typeof r.stateVersion!=="string")return fail(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
  const b=JSON.parse(r.stateJson);if(Object.entries(expected).some(([k,v])=>b[k]!==v))return fail(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
 }
 if(account?.studentId!==childId||account.accountStatus!=="preview-test")return fail(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
 function decode(row){
  if(!row||row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string")return null;
  const record=JSON.parse(row.stateJson);
  if(Object.entries(identity).some(([k,v])=>record[k]!==v)||record.status!=="active"||!Number.isSafeInteger(record.activatedAt)||record.activatedAt<payment.verifiedAt||record.activatedAt>clock.now()||record.expiresAt!==initialMembershipEnd(record.activatedAt))return null;
  return record;
 }
 let saved=initialGrant;
 if(!saved){
  if(await authority()!==parentId)return fail(401,"NOT_AUTHORIZED");
  const activatedAt=clock.now(),record={...identity,status:"active",activatedAt,expiresAt:initialMembershipEnd(activatedAt)};
  // A committed grant may have lost its response; reconcile the same key before reporting failure.
  try{await db.insert(C,key,{environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(record)});}catch{}
  saved=await db.get(C,key);
 }
 const record=decode(saved);
 if(!record)return fail(409,"MEMBERSHIP_RECONCILIATION_REQUIRED");
 if(await authority()!==parentId)return fail(401,"NOT_AUTHORIZED");
 return {ok:true,record};
}
