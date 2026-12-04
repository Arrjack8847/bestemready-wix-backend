// P8 uses the exact P7 child identity, not a second independently generated student.
import {recoverPaidStudentDetails} from "./paid-student-details.js";
import {activateInitialMembership} from "./initial-membership.js";
import {nicknameRecordId,normalizeNickname} from "./student-registration.js";
import {createStudentRateLimit} from "./student-auth/rate-limit.js";
const C="SandboxBillingState",A="M1StudentAccounts",scope="m1-p8-student-nickname";
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
export async function enrollPaidNickname({input,payment,db,crypto,clock,authority,studentCryptoFor}){
 const nickname=typeof input.nickname==="string"?input.nickname.trim():"",nicknameKey=normalizeNickname(nickname),pin=input.pin;
 if(!/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(nickname)||typeof pin!=="string"||!/^\d{6}$/.test(pin)||pin!==input.confirmPin)return reply(400,"INVALID_INPUT");
 if(/^(\d)\1{5}$/.test(pin)||"0123456789012345".includes(pin)||"9876543210987654".includes(pin))return reply(400,"WEAK_PIN");
 const recovered=await recoverPaidStudentDetails({payment,db,crypto,clock,authority});
 if(recovered.http!==200)return reply(recovered.http,recovered.body.status);
 const parentId=payment.parentId,childId=recovered.body.student.id;
 const studentCrypto=await studentCryptoFor(),rate=createStudentRateLimit({db,crypto:studentCrypto,clock});
 if(!await rate.reserve("global","m1-s1-registration-v1",30,3600000)||!await rate.reserve("payer","m1-p8-enroll:"+parentId,5,900000))return reply(429,"REGISTRATION_LIMIT");
 const accountId=nicknameRecordId(nicknameKey),key="p8-"+crypto.identityDigest(scope,childId);
 const binding={scope,parentId,reference:payment.reference,paymentId:payment.paymentId,childId,accountId,nicknameKey};
 async function read(){const row=await db.get(C,key);if(!row)return null;const b=JSON.parse(row.stateJson);if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||Object.entries(binding).some(([k,v])=>!["accountId","nicknameKey"].includes(k)&&b[k]!==v)||typeof b.nicknameKey!=="string"||nicknameRecordId(b.nicknameKey)!==b.accountId)throw Error("INVALID_ENROLLMENT");return b;}
 // A write may commit even if the response is lost. Re-read its deterministic key,
 // never replay a mutation blindly or overwrite a stored credential.
 async function insertAndRead(collection,id,record,readBack){
  try{await db.insert(collection,id,record);}catch{}
  return await readBack();
 }
 let [bound,old]=await Promise.all([read(),db.get(A,accountId)]);
 if(bound&&bound.accountId!==accountId)return reply(409,"STUDENT_ALREADY_ENROLLED");
 if(old&&old.studentId!==childId)return reply(409,"NICKNAME_TAKEN");
 if(!bound){
  if(old)return reply(409,"RECONCILIATION_REQUIRED");
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  bound=await insertAndRead(C,key,{environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(binding)},read);
 }
 if(!bound)return reply(409,"ACCOUNT_CREATION_UNCONFIRMED");
 if(bound.accountId!==accountId||bound.nicknameKey!==nicknameKey)return reply(409,"STUDENT_ALREADY_ENROLLED");
 if(!old){
  const registeredAt=clock.now(),row={studentId:childId,nickname,nicknameKey,pinHash:await studentCrypto.hashPin(childId,pin),registeredAt,accountStatus:"preview-test",stateVersion:studentCrypto.newVersion()};
  if(!Number.isSafeInteger(registeredAt)||registeredAt<=0||!(/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(row.pinHash)))throw Error("INVALID_RECORD");
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  old=await insertAndRead(A,accountId,row,()=>db.get(A,accountId));
 }
 if(!old)return reply(409,"ACCOUNT_CREATION_UNCONFIRMED");
 if(old.studentId!==childId)return reply(409,"NICKNAME_TAKEN");
 if(old.nicknameKey!==nicknameKey||normalizeNickname(old.nickname)!==nicknameKey||old.accountStatus!=="preview-test"||!(/^[a-f0-9]{32}$/.test(old.stateVersion??"")))return reply(409,"RECONCILIATION_REQUIRED");
 if(!Number.isSafeInteger(old.registeredAt)||old.registeredAt<=0||old.registeredAt>clock.now()||!(/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(old.pinHash??"")))return reply(409,"RECONCILIATION_REQUIRED");
 if(!await studentCrypto.verifyPin(childId,pin,old.pinHash))return reply(409,"STUDENT_ALREADY_ENROLLED");
 if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 const membership=await activateInitialMembership({db,crypto,clock,authority,payment,childId,accountId});
 if(!membership.ok)return reply(membership.http,membership.status);
 return reply(200,"STUDENT_ENROLLED",{student:{id:childId,nickname:old.nickname}});
}

 // REG 1.5.4: advisory availability check, scoped to the verified paid child.
export async function checkPaidNickname({input,payment,db,crypto,clock,authority,studentCryptoFor}){
 const nickname=typeof input.nickname==="string"?input.nickname.trim():"";
 if(!/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(nickname))return reply(400,"INVALID_INPUT");
 const recovered=await recoverPaidStudentDetails({payment,db,crypto,clock,authority});
 if(recovered.http!==200)return reply(recovered.http,recovered.body.status);
 const parentId=payment.parentId,childId=recovered.body.student.id,nicknameKey=normalizeNickname(nickname),accountId=nicknameRecordId(nicknameKey);
 const studentCrypto=await studentCryptoFor(),rate=createStudentRateLimit({db,crypto:studentCrypto,clock});
 if(!await rate.reserve("global","m1-p8-nickname-check-v1",120,3600000)||!await rate.reserve("payer","m1-p8-nickname-check:"+parentId,12,900000))return reply(429,"NICKNAME_CHECK_LIMIT");
 const row=await db.get(C,"p8-"+crypto.identityDigest(scope,childId));
 let binding=null;
 if(row){
  binding=JSON.parse(row.stateJson);
  const expected={scope,parentId,reference:payment.reference,paymentId:payment.paymentId,childId};
  if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||Object.entries(expected).some(([k,v])=>binding[k]!==v)||!(/^[a-z][a-z0-9_-]{2,23}$/.test(binding.nicknameKey??""))||nicknameRecordId(binding.nicknameKey)!==binding.accountId)return reply(409,"RECONCILIATION_REQUIRED");
 }
 const account=await db.get(A,accountId);
 if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
 if(binding&&binding.accountId!==accountId)return reply(409,"STUDENT_ALREADY_ENROLLED");
 if(account&&account.studentId!==childId)return reply(409,"NICKNAME_TAKEN");
 if(account&&(!binding||account.nicknameKey!==nicknameKey||normalizeNickname(account.nickname)!==nicknameKey||account.accountStatus!=="preview-test"))return reply(409,"RECONCILIATION_REQUIRED");
 return reply(200,binding?"NICKNAME_RESUMABLE":"NICKNAME_AVAILABLE");
}
