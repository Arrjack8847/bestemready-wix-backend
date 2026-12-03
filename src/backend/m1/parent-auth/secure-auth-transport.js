// Private server-only helpers for J2. No public OTP endpoint in this module.
// Requires durable challenge CAS, abuse limits and verified session persistence.
// Never substitute the Resend API key for the independent authentication secret.
import {createHmac,randomBytes,randomInt,timingSafeEqual} from "crypto";
const normalizedEmail=x=>typeof x==="string"?x.trim().toLowerCase():"";
export function createAuthCrypto(env){
  if(env.VERCEL_ENV!=="preview"||env.VERCEL_TARGET_ENV==="production")throw Error("PREVIEW_ONLY");
  const secret=env.PARENT_AUTH_SECRET;
  if(typeof secret!=="string"||!/^[a-fA-F0-9]{64}$/.test(secret))throw Error("AUTH_SECRET_REQUIRED");
  const key=Buffer.from(secret,"hex");
  if(new Set(key).size<8)throw Error("WEAK_AUTH_SECRET");
  const digest=(purpose,parts)=>createHmac("sha256",key).update(JSON.stringify([purpose,...parts])).digest("hex");
  return {
    identityDigest:(kind,email)=>digest("identity/v1",[kind,normalizedEmail(email)]),
    codeDigest:(identity,challenge,code)=>digest("otp/v1",[identity,challenge,code]),
    sessionDigest:token=>digest("session/v1",[token]),
    sixDigits:()=>String(randomInt(0,1000000)).padStart(6,"0"),
    newVersion:()=>randomBytes(16).toString("hex"),
    sessionToken:()=>randomBytes(32).toString("base64url"),
    constantTimeEqual:(a,b)=>typeof a==="string"&&typeof b==="string"&&/^[a-f0-9]{64}$/.test(a)&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"))
  };
}
export function createTestOtpMailer(env,request=fetch){
  if(env.VERCEL_ENV!=="preview"||env.VERCEL_TARGET_ENV==="production"||!env.RESEND_API_KEY?.trim()||env.RESEND_FROM_EMAIL!=="onboarding@resend.dev")throw Error("TEST_MAILER_NOT_CONFIGURED");
  const recipient=normalizedEmail(env.RESEND_TEST_RECIPIENT);
  if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient)||recipient.length>254)throw Error("TEST_RECIPIENT_REQUIRED");
  return {async sendParentCode(email,code,ttlMs,challengeId){
    // Never send to an address supplied by a client unless it matches the
    // explicitly configured development recipient. Do not mount before rate limits.
    if(normalizedEmail(email)!==recipient||typeof code!=="string"||!/^\d{6}$/.test(code)||ttlMs!==300000||typeof challengeId!=="string"||!/^[a-f0-9]{32}$/.test(challengeId))throw Error("TEST_OTP_NOT_ALLOWED");
    try{
      const r=await request("https://api.resend.com/emails",{
        method:"POST",headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"stem-parent-otp-"+challengeId},
        body:JSON.stringify({from:"BE STEM READY <onboarding@resend.dev>",to:[recipient],subject:"Your STEM Makers Lab test verification code",text:"Your development verification code is "+code+". It expires in five minutes. Do not share it. This is a private test account, not a live family account."}),
        redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)
      });
      if(!r.ok)throw Error("DELIVERY_UNCONFIRMED");
      const body=await r.json();
      if(typeof body?.id!=="string"||!body.id)throw Error("DELIVERY_UNCONFIRMED");
      return true;
    }catch{throw Error("DELIVERY_UNCONFIRMED");}
  }};
}

// Bounded, explicit development allowlist. No arbitrary customer email delivery.
export function previewRecipients(env){
 const primary=normalizedEmail(env.RESEND_TEST_RECIPIENT);
 const valid=x=>typeof x==="string"&&x.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(x);
 if(!valid(primary))throw Error("TEST_RECIPIENT_REQUIRED");
 const extra=(env.PARENT_PREVIEW_RECIPIENTS??"").split(",").map(normalizedEmail).filter(Boolean);
 const recipients=[...new Set([primary,...extra])];
 if(recipients.length>5||!recipients.every(valid))throw Error("INVALID_PREVIEW_ALLOWLIST");
 if(recipients.length>1&&(!valid(env.PARENT_PREVIEW_VERIFIED_SENDER)||env.PARENT_PREVIEW_VERIFIED_SENDER==="onboarding@resend.dev"))throw Error("VERIFIED_SENDER_REQUIRED");
 return recipients;
}
// Open-recipient mode is opt-in on the protected development branch only.
export function validPreviewEmail(value){
 if(typeof value!=="string"||value.length>254||value!==normalizedEmail(value))return false;
 const parts=value.split("@");if(parts.length!==2)return false;
 const [local,domain]=parts;
 return local.length>0&&local.length<=64&&/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/.test(local)&&!local.startsWith(".")&&!local.endsWith(".")&&!local.includes("..")&&domain.includes(".")&&domain.split(".").every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}
export function openPreviewRecipients(env){
 return env.VERCEL_ENV==="preview"&&env.VERCEL_TARGET_ENV!=="production"&&env.PARENT_PREVIEW_OPEN_EMAIL==="1";
}
export function createPortalOtpMailer(env,recipient,request=fetch){
 if(env.VERCEL_ENV!=="preview"||env.VERCEL_TARGET_ENV==="production"||!env.RESEND_API_KEY?.trim())throw Error("PREVIEW_RECIPIENT_NOT_ALLOWED");
 const open=openPreviewRecipients(env);
 if(open){
  if(!validPreviewEmail(recipient))throw Error("INVALID_EMAIL");
  if(!validPreviewEmail(env.PARENT_PREVIEW_VERIFIED_SENDER)||env.PARENT_PREVIEW_VERIFIED_SENDER==="onboarding@resend.dev")throw Error("VERIFIED_SENDER_REQUIRED");
 }else{
  const approved=previewRecipients(env);
  if(!approved.includes(recipient))throw Error("PREVIEW_RECIPIENT_NOT_ALLOWED");
  if(approved.length===1&&!env.PARENT_PREVIEW_VERIFIED_SENDER)return createTestOtpMailer(env,request);
 }
 const sender=env.PARENT_PREVIEW_VERIFIED_SENDER;
 if(!sender||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(sender))throw Error("VERIFIED_SENDER_REQUIRED");
 return {async sendParentCode(email,code,ttlMs,challengeId){
  if(email!==recipient||!/^\d{6}$/.test(code)||ttlMs!==300000||!/^[a-f0-9]{32}$/.test(challengeId))throw Error("TEST_OTP_NOT_ALLOWED");
  const response=await request("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"stem-parent-otp-"+challengeId},body:JSON.stringify({from:"BE STEM READY <"+sender+">",to:[recipient],subject:"Your STEM Makers Lab test verification code",text:"Your development verification code is "+code+". It expires in five minutes. Do not share it. Private test only."}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!response.ok){
   let body=null;try{body=await response.json();}catch{}
   // Classify only; never log raw provider messages, recipient, key, or OTP.
   const name=typeof body?.name==="string"?body.name:"";
   const message=typeof body?.message==="string"?body.message.toLowerCase():"";
   const category=/api key|authorization|bearer/.test(message)?"API_KEY_INVALID_OR_REJECTED":/domain|from address|sender/.test(message)?"SENDER_OR_DOMAIN":/idempotency/.test(message)?"IDEMPOTENCY":/user.agent/.test(message)?"USER_AGENT":/json|body|parse/.test(message)?"REQUEST_BODY":/recipient|email address/.test(message)?"RECIPIENT":name==="validation_error"?"VALIDATION_ERROR":body?"OTHER_PROVIDER_ERROR":"NON_JSON_RESPONSE";
   console.warn("M1_OTP_PROVIDER_REJECTED",{httpStatus:Number.isInteger(response.status)?response.status:0,category});
   throw Error("DELIVERY_UNCONFIRMED");
  }
  const result=await response.json();
  if(typeof result?.id!=="string"||!result.id){console.warn("M1_OTP_PROVIDER_RECEIPT_INVALID");throw Error("DELIVERY_UNCONFIRMED");}
  console.info("M1_OTP_PROVIDER_ACCEPTED");
 }};
}
