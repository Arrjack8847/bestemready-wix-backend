// REG 2.2: private, durable pre-payment registration. No provider or account creation.
import {validateCombinedRegistration} from "./combined-registration-validation.js";
import {createPreviewSessionAccess} from "./parent-auth/preview-otp.js";
import {dispatchParentConsent} from "./parent-consent.js";
import {NOTICE_VERSION} from "./parent-auth/family-preview.js";
const C="SandboxBillingState",scope="m1-reg2-pending-registration-v1";
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
export async function dispatchPendingRegistration({input,token="",db,crypto,clock}){
 const save=input?.action==="parent-registration-save",resume=input?.action==="parent-registration-resume",read=input?.action==="parent-registration-status"||resume;
 if(!save&&!read)return reply(400,"INVALID_INPUT");
 if(!exact(input,save?["action","name","birthDate","guardianConsent","noticeVersion","termsVersion"]:["action"]))return reply(400,"INVALID_INPUT");
 const {action,...fields}=input;
 const validated=save?validateCombinedRegistration(fields,clock.now()):null;
 if(save&&!validated.ok)return reply(400,validated.status);
 try{
  const sessions=createPreviewSessionAccess({store:db,crypto,clock,accountType:"parent-test"});
  const identity=await sessions.resolveIdentity(token);
  if(!identity)return reply(401,"NOT_AUTHORIZED");
  const parentId="qa-j2-"+identity.accountId;
  const key="reg2-"+crypto.identityDigest(scope,parentId);
  async function sameSession(){return (await sessions.resolveIdentity(token))?.accountId===identity.accountId;}
  async function authorized(){
   if(!await sameSession())return false;
   const p=await db.get("Parents",parentId),c=await db.get("PrivacyConsents",parentId+"-consent");
   const acceptedAt=Date.parse(typeof c?.acceptedAt==="string"?c.acceptedAt:c?.acceptedAt?.$date);
   return p?.parentId===parentId&&p.email===parentId+"@example.invalid"&&p.emailVerified===true&&p.accountStatus==="preview-test"&&ref(c?.parentId)===parentId&&c.noticeVersion===NOTICE_VERSION&&Number.isFinite(acceptedAt)&&acceptedAt<=clock.now()&&await sameSession();
  }
  // Validate persisted shape and the exact parent before returning any personal details.
  function decode(row){
   if(!row)return null;
   const value=JSON.parse(row.stateJson),r=value?.registration;
   if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||!row.stateVersion||!exact(value,["scope","parentId","status","registration"])||value.scope!==scope||value.parentId!==parentId||value.status!=="pending-payment"||!exact(r,["name","birthDate","guardianConsent","noticeVersion","termsVersion","consentedAt","amountMinor","currency","membership","environment"])||!Number.isSafeInteger(r.consentedAt)||r.consentedAt>clock.now())throw Error("INVALID_DRAFT");
   const check=validateCombinedRegistration({name:r.name,birthDate:r.birthDate,guardianConsent:r.guardianConsent,noticeVersion:r.noticeVersion,termsVersion:r.termsVersion},r.consentedAt);
   if(!check.ok||Object.entries(check.registration).some(([k,v])=>r[k]!==v))throw Error("INVALID_DRAFT");
   return value;
  }
  const load=async()=>decode(await db.get(C,key));
  const view=value=>({name:value.registration.name,birthDate:value.registration.birthDate,guardianConsent:true,amountMinor:36000,currency:"MYR",membership:"robotics-monthly"});
  if(resume){
   // Determine mode from the authoritative checkout, not merely draft existence.
   // This also handles orphan drafts from earlier rejected legacy checkout attempts.
   const paymentRow=await db.get(C,"p5-"+crypto.identityDigest("m1-p5-parent-enrollment-v1",parentId));
   const draft=await load();
   if(!await sameSession())return reply(401,"NOT_AUTHORIZED");
   if(!await authorized()){
    if(paymentRow||draft)return reply(403,"CONSENT_REQUIRED");
    return reply(200,"REGISTRATION_RESUME",{mode:"new",registration:null});
   }
   let mode=draft?"combined":"new";
   if(paymentRow){
    const payment=JSON.parse(paymentRow.stateJson);
    if(paymentRow.environment!=="sandbox-qa"||typeof paymentRow.stateVersion!=="string"||payment.scope!=="m1-p5-parent-enrollment-v1"||payment.parentId!==parentId||payment.amountMinor!==36000||payment.currency!=="MYR"||!/^p5-[a-f0-9]{32}$/.test(payment.reference)||!["reserved","bound","verified"].includes(payment.status))return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
    if(payment.registrationDigest!==undefined){
     const v=draft&&view(draft);
     if(!v||crypto.identityDigest("m1-reg2-checkout-binding-"+parentId,JSON.stringify([v.name,v.birthDate,v.guardianConsent,v.amountMinor,v.currency,v.membership]))!==payment.registrationDigest)return reply(409,"REGISTRATION_RECONCILIATION_REQUIRED");
     mode="combined";
    }else{
     // Only a separately reverified unpaid terminal checkout may be replaced.
     mode="legacy";
    }
   }
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   return reply(200,"REGISTRATION_RESUME",{mode,registration:mode==="combined"&&draft?view(draft):null});
  }
  if(read){
   if(!await authorized())return reply(403,"CONSENT_REQUIRED");
   const value=await load();
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   return reply(200,"REGISTRATION_STATUS",{registration:value?view(value):null});
  }
  // One guardian checkbox on the new page records existing consent, with no additional screen.
  if(!await authorized()){
   const consent=await dispatchParentConsent({input:{action:"parent-consent",accepted:true,noticeVersion:validated.registration.noticeVersion},token,db,crypto,clock});
   if(!consent.body.ok)return consent;
  }
  if(!await authorized())return reply(401,"NOT_AUTHORIZED");
  const r=validated.registration;
  const value={scope,parentId,status:"pending-payment",registration:r};
  let saved=await load();
  if(!saved){
   const row={environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(value)};
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   // A lost insert response is reconciled by a strong read, never another insert in this invocation.
   try{await db.insert(C,key,row);}catch{}
   saved=await load();
  }
  if(!saved)return reply(503,"REGISTRATION_STORAGE_UNCONFIRMED");
  if(!await authorized())return reply(401,"NOT_AUTHORIZED");
  if(["name","birthDate","guardianConsent","noticeVersion","termsVersion","amountMinor","currency","membership","environment"].some(k=>saved.registration[k]!==r[k]))return reply(409,"REGISTRATION_DETAILS_CONFLICT");
  return reply(200,"REGISTRATION_SAVED",{registration:view(saved)});
 }catch{return reply(503,"REGISTRATION_STORAGE_UNCONFIRMED");}
}
