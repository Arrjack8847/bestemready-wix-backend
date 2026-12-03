import {createPreviewOtp,createPreviewSessionAccess} from "./parent-auth/preview-otp.js";
import {createFamilyPreview,NOTICE_VERSION} from "./parent-auth/family-preview.js";
import {validateParentEmailSubmission} from "./parent-email-submission.js";
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const validToken=t=>typeof t==="string"&&/^[A-Za-z0-9_-]{43}$/.test(t);
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
export async function dispatchParentConsent({input,token="",db,crypto,clock}){
 try{
  const sessions=createPreviewSessionAccess({store:db,crypto,clock,accountType:"parent-test"});
  if(input?.action==="parent-otp-verify"){
   if(token||!exact(input,["action","email","code"])||!/^\d{6}$/.test(typeof input.code==="string"?input.code:"")||!validateParentEmailSubmission({action:"parent-email-submit",email:input.email}).body.ok)return reply(400,"INVALID_INPUT");
   const svc=createPreviewOtp({store:db,crypto,clock,recipient:input.email.trim().toLowerCase(),accountType:"parent-test",mailer:{sendParentCode:async()=>{throw Error("VERIFY_ONLY");}}});
   const result=await svc.verifyCode(input.code);
   if(!result.ok)return reply(result.status==="LOCKED"?429:400,result.status);
   if(!validToken(result.token)||!await sessions.resolveIdentity(result.token))return reply(503,"AUTH_UNAVAILABLE");
   return reply(200,"PARENT_EMAIL_VERIFIED",{parentToken:result.token,noticeVersion:NOTICE_VERSION});
  }
  if(input?.action==="parent-onboarding-logout"&&exact(input,["action"])){
   if(!validToken(token))return reply(401,"NOT_AUTHORIZED");
   await sessions.logout(token);return reply(200,"SIGNED_OUT");
  }
  if(input?.action!=="parent-consent"||!exact(input,["action","accepted","noticeVersion"])||input.accepted!==true||input.noticeVersion!==NOTICE_VERSION)return reply(400,"CONSENT_REQUIRED");
  if(!validToken(token))return reply(401,"NOT_AUTHORIZED");
  const before=await sessions.resolveIdentity(token);
  if(!before)return reply(401,"NOT_AUTHORIZED");
  const family=createFamilyPreview({db,crypto,clock,resolveSession:t=>sessions.resolveIdentity(t)});
  const result=await family.handle(token,"family-consent",{accepted:true,noticeVersion:NOTICE_VERSION});
  if(!result.ok)return reply(result.status==="NOT_AUTHORIZED"?401:400,result.status);
  const after=await sessions.resolveIdentity(token);
  if(!after||after.accountId!==before.accountId)return reply(401,"NOT_AUTHORIZED");
  return reply(200,"CONSENT_RECORDED",{noticeVersion:NOTICE_VERSION});
 }catch{return reply(503,"AUTH_UNAVAILABLE");}
}
