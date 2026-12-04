// P7: bind one confirmed sandbox enrollment to one fictional child. No credentials or membership activation.
const C="SandboxBillingState";
const scope="m1-p7-student-enrollment";
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const validName=x=>typeof x==="string"&&x===x.trim()&&x.length<=48&&(/^[\p{L}\p{M} .'’ -]+$/u.test(x)&&/\p{L}/u.test(x)||/^(Test|Sample|Demo)(?: [A-Za-z0-9 -]{1,40})?$/.test(x));
export async function savePaidStudentDetails({input,payment,db,crypto,clock,authority,registration}){
 const name=typeof input.name==="string"?input.name.trim().replace(/ +/g," "):"",year=input.birthYear;
 if(!validName(name)||!Number.isInteger(year)||year<1900||year>new Date(clock.now()).getUTCFullYear())return reply(400,"INVALID_INPUT");
 if(payment?.status!=="verified"||payment.amountMinor!==36000||payment.currency!=="MYR"||!/^qa-j2-[a-f0-9]{64}$/.test(payment.parentId??"")||typeof payment.paymentId!=="string"||await authority()!==payment.parentId)return reply(401,"NOT_AUTHORIZED");
 if(payment.registrationDigest!==undefined){
  if(!registration||registration.name!==name||typeof registration.birthDate!=="string"||Number(registration.birthDate.slice(0,4))!==year||crypto.identityDigest("m1-reg2-checkout-binding-"+payment.parentId,JSON.stringify([registration.name,registration.birthDate,registration.guardianConsent,registration.amountMinor,registration.currency,registration.membership]))!==payment.registrationDigest)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
 }
 const parentId=payment.parentId,key="p7-"+crypto.identityDigest(scope,payment.reference);
 const childId="qa-j2-"+crypto.identityDigest("m1-p7-paid-child",payment.reference);
 const inputDigest=crypto.identityDigest("m1-p7-child-details-"+parentId,JSON.stringify([name.toLowerCase(),year]));
 const binding={scope,parentId,reference:payment.reference,providerId:payment.providerId,paymentId:payment.paymentId,childId,inputDigest,...(payment.registrationDigest?{registrationDigest:payment.registrationDigest,birthDate:registration.birthDate}:{})};
 const read=async()=>{const r=await db.get(C,key);if(!r)return null;const p=JSON.parse(r.stateJson);if(r.environment!=="sandbox-qa"||typeof r.stateVersion!=="string"||Object.entries(binding).some(([k,v])=>k!=="inputDigest"&&p[k]!==v))throw Error("ENROLLMENT_BINDING_INVALID");return p;};
 // An insert may commit even if its response is lost. Read the same deterministic key
 // once after an uncertain outcome; never issue a second insert in this invocation.
 const insertThenRead=async(collection,id,data,readBack)=>{
  try{await db.insert(collection,id,data);}catch{
   try{return await readBack();}catch{return null;}
  }
  return await readBack();
 };
 // Reserve one child before creation; an identical retry resumes the existing binding.
 let saved=await read();
 if(!saved){
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  saved=await insertThenRead(C,key,{environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(binding)},read);
 }
 if(!saved)return reply(409,"RECONCILIATION_REQUIRED");
 if(saved.inputDigest!==inputDigest)return reply(409,"STUDENT_DETAILS_CONFLICT");
 const matches=r=>r&&r.childId===childId&&ref(r.parentId)===parentId&&r.accountStatus==="preview-test"&&typeof r.stateVersion==="string"&&typeof r.name==="string"&&r.name.toLowerCase()===name.toLowerCase()&&r.birthYear===year;
 let child=await db.get("Children",childId);
 if(!child){
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  child=await insertThenRead("Children",childId,{childId,parentId,name,birthYear:year,accountStatus:"preview-test",createdAt:{$date:new Date(clock.now()).toISOString()},stateVersion:crypto.newVersion()},()=>db.get("Children",childId));
 }
 if(!matches(child))return reply(409,"RECONCILIATION_REQUIRED");
 if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 return reply(200,"STUDENT_DETAILS_SAVED",{student:{id:childId,name:child.name,birthYear:year}});
}


// REG 1.5.1: recover the exact existing paid child using only server-derived identities.
export async function recoverPaidStudentDetails({payment,db,crypto,clock,authority}){
 const parentId=payment?.parentId;
 if(payment?.status!=="verified"||payment.amountMinor!==36000||payment.currency!=="MYR"||!/^qa-j2-[a-f0-9]{64}$/.test(parentId??"")||typeof payment.paymentId!=="string"||await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 const childId="qa-j2-"+crypto.identityDigest("m1-p7-paid-child",payment.reference);
 const claim=await db.get(C,"p6-"+crypto.identityDigest("m1-p6-payment-binding",payment.paymentId));
 const binding=await db.get(C,"p7-"+crypto.identityDigest(scope,payment.reference));
 const valid=(row,expected)=>row?.environment==="sandbox-qa"&&typeof row.stateVersion==="string"&&Object.entries(expected).every(([k,v])=>JSON.parse(row.stateJson)[k]===v);
 if(!valid(claim,{scope:"m1-p6-payment-binding",parentId,reference:payment.reference,providerId:payment.providerId,paymentId:payment.paymentId,amountMinor:36000,currency:"MYR"}))return reply(409,"RECONCILIATION_REQUIRED");
 const child=await db.get("Children",childId);
 if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 if(!binding&&!child)return reply(409,"STUDENT_DETAILS_REQUIRED");
 if(!valid(binding,{scope,parentId,reference:payment.reference,providerId:payment.providerId,paymentId:payment.paymentId,childId})||!child||child.childId!==childId||ref(child.parentId)!==parentId||child.accountStatus!=="preview-test"||typeof child.stateVersion!=="string"||!validName(child.name)||!Number.isInteger(child.birthYear)||child.birthYear<1900||child.birthYear>new Date(clock.now()).getUTCFullYear()||JSON.parse(binding.stateJson).inputDigest!==crypto.identityDigest("m1-p7-child-details-"+parentId,JSON.stringify([child.name.toLowerCase(),child.birthYear])))return reply(409,"RECONCILIATION_REQUIRED");
 if(payment.registrationDigest){
  const b=JSON.parse(binding.stateJson);
  if(b.registrationDigest!==payment.registrationDigest||typeof b.birthDate!=="string"||Number(b.birthDate.slice(0,4))!==child.birthYear||crypto.identityDigest("m1-reg2-checkout-binding-"+parentId,JSON.stringify([child.name,b.birthDate,true,36000,"MYR","robotics-monthly"]))!==payment.registrationDigest)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
 }
 return reply(200,"STUDENT_DETAILS_RECOVERED",{student:{id:childId,name:child.name,birthYear:child.birthYear}});
}
