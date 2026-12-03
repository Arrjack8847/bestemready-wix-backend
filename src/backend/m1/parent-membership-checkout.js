// P5 initial enrollment only; no entitlement, recurring mandate or payment verification.
import {createPreviewSessionAccess} from "./parent-auth/preview-otp.js";
import {NOTICE_VERSION} from "./parent-auth/family-preview.js";
export const CHECKOUT_TERMS="preview-initial-membership-v1";
const C="SandboxBillingState",scope="m1-p5-parent-enrollment-v1";
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const epoch=x=>Date.parse(typeof x==="string"?x:x?.$date);
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
export function sandboxCheckoutUrl(value){try{const u=new URL(value);return typeof value==="string"&&u.protocol==="https:"&&u.hostname==="securecheckout.sandbox.hit-pay.com"&&!u.username&&!u.password&&!u.port&&u.pathname.startsWith("/payment-request/");}catch{return false;}}
export function createSandboxMembershipRequest({apiKey,request}){
 if(typeof apiKey!=="string"||!apiKey.trim())throw Error("SANDBOX_CONFIG_REQUIRED");
 return async reference=>{
  if(!/^p5-[a-f0-9]{32}$/.test(reference))throw Error("INVALID_REFERENCE");
  // Explicit sandbox endpoint, fixed amount, no customer PII or real payment credentials.
  const r=await request("https://api.sandbox.hit-pay.com/v1/payment-requests",{method:"POST",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest","Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({amount:360,currency:"MYR",purpose:"BE STEM READY initial membership sandbox",reference_number:reference,allow_repeated_payments:"false",send_email:"false",send_sms:"false",expires_after:"30 mins",webhook:"https://designerbestemread.wixstudio.com/my-site-1/_functions/hitpaySandbox?rc=test-site"}),redirect:"error"});
  if(!r.ok)throw Error("PROVIDER_UNCONFIRMED");
  const p=await r.json();
  if(!id(p?.id)||!sandboxCheckoutUrl(p.url)||p.reference_number!==reference||String(p.currency).toUpperCase()!=="MYR"||!/^360(?:\.0{1,2})?$/.test(String(p.amount))||p.status!=="pending")throw Error("PROVIDER_UNCONFIRMED");
  return {providerId:p.id,checkoutUrl:p.url};
 };
}
export async function dispatchParentCheckout({input,token="",db,crypto,clock,providerFor}){
 try{
  const statusOnly=input?.action==="parent-checkout-status";
  if(statusOnly?!exact(input,["action"]):input?.action!=="parent-checkout-create"||!exact(input,["action","accepted","termsVersion"])||input.accepted!==true||input.termsVersion!==CHECKOUT_TERMS)return reply(400,"INVALID_INPUT");
  const sessions=createPreviewSessionAccess({store:db,crypto,clock,accountType:"parent-test"});
  async function authority(){
   const a=await sessions.resolveIdentity(token);if(!a)return null;
   const p="qa-j2-"+a.accountId,record=await db.get("Parents",p),consent=await db.get("PrivacyConsents",p+"-consent");
   if(record?.parentId!==p||record.accountStatus!=="preview-test"||record.emailVerified!==true||record.email!==p+"@example.invalid"||ref(consent?.parentId)!==p||consent.noticeVersion!==NOTICE_VERSION||!Number.isFinite(epoch(consent.acceptedAt))||epoch(consent.acceptedAt)>clock.now())return null;
   return (await sessions.resolveIdentity(token))?.accountId===a.accountId?p:null;
  }
  const parentId=await authority();if(!parentId)return reply(401,"NOT_AUTHORIZED");
  const key="p5-"+crypto.identityDigest(scope,parentId);
  const encode=record=>({environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(record)});
  function decode(row){
   if(!row)return null;
   const p=JSON.parse(row.stateJson);
   if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||p.scope!==scope||p.parentId!==parentId||p.amountMinor!==36000||p.currency!=="MYR"||p.termsVersion!==CHECKOUT_TERMS||!/^p5-[a-f0-9]{32}$/.test(p.reference)||!Number.isSafeInteger(p.createdAt)||p.createdAt>clock.now()||!["reserved","bound"].includes(p.status)||(p.status==="bound"&&(!id(p.providerId)||!sandboxCheckoutUrl(p.checkoutUrl))))throw Error("INVALID_CHECKOUT");
   return p;
  }
  async function present(row){const p=decode(row);if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");if(!p)return reply(200,"CHECKOUT_AVAILABLE",{amountMinor:36000,currency:"MYR",termsVersion:CHECKOUT_TERMS});if(p.status==="bound")return reply(200,"PAYMENT_PENDING",{amountMinor:36000,currency:"MYR",checkoutUrl:p.checkoutUrl});return reply(409,"RECONCILIATION_REQUIRED");}
  const old=await db.get(C,key);
  if(old||statusOnly)return await present(old);
  // Resolve configuration before reserving. One pending enrollment per parent. Never automatically retry a POST.
  const provider=await providerFor();
  if(await authority()!==parentId)return reply(401,"NOT_AUTHORIZED");
  const p={scope,parentId,amountMinor:36000,currency:"MYR",termsVersion:CHECKOUT_TERMS,reference:"p5-"+crypto.newVersion(),createdAt:clock.now(),status:"reserved"};
  const reserved=encode(p);
  if(await db.insert(C,key,reserved)!==true)return await present(await db.get(C,key));
  const saved=await db.get(C,key);
  if(saved?.stateVersion!==reserved.stateVersion||decode(saved)?.reference!==p.reference||await authority()!==parentId)return reply(409,"RECONCILIATION_REQUIRED");
  try{
   const result=await provider(p.reference);
   if(!id(result?.providerId)||!sandboxCheckoutUrl(result.checkoutUrl))throw Error("PROVIDER_UNCONFIRMED");
   const next=encode({...p,status:"bound",providerId:result.providerId,checkoutUrl:result.checkoutUrl});
   if(await db.replaceIfVersion(C,key,saved.stateVersion,next)!==true)return reply(409,"RECONCILIATION_REQUIRED");
   const fresh=await db.get(C,key);if(fresh?.stateVersion!==next.stateVersion||decode(fresh)?.providerId!==result.providerId)return reply(409,"RECONCILIATION_REQUIRED");
   return await present(fresh);
  }catch{return reply(409,"RECONCILIATION_REQUIRED");}
 }catch{return reply(503,"AUTH_UNAVAILABLE");}
}
