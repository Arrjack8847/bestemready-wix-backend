// PAY5.3: development-only receipt email. No arbitrary destination or raw email persistence.
import {validPreviewEmail} from "./parent-auth/secure-auth-transport.js";
import {reserveIntegratedEmail} from "./parent-auth/preview-email-budget.js";
const C="SandboxBillingState";
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export async function sendInitialReceiptEmail({db,crypto,clock,parentId,record,authority,configFor,request}){
 if(record?.status!=="verified"||record.parentId!==parentId||!id(record.paymentId)||!/^p5-[a-f0-9]{32}$/.test(record.reference))return "NOT_VERIFIED";
 const receipt=record.receipt;
 if(receipt?.schema!=="bsr-initial-receipt-v1"||receipt.environment!=="sandbox"||receipt.status!=="paid"||receipt.receiptNumber!=="BSR-SBX-"+record.reference.slice(3).toUpperCase()||receipt.reference!==record.reference||receipt.providerId!==record.providerId||receipt.paymentId!==record.paymentId||receipt.amountMinor!==36000||receipt.currency!=="MYR"||receipt.verifiedAt!==record.verifiedAt||!Number.isSafeInteger(receipt.verifiedAt))return "RECEIPT_REQUIRED";
 if(await authority()!==parentId)return "NOT_AUTHORIZED";
 const key="receipt-email-"+record.reference,existing=await db.get(C,key);
 // A reservation is never resent automatically, even after Resend's idempotency window.
 if(existing)return "ALREADY_RESERVED";
 const cfg=await configFor(),recipient=typeof cfg.recipient==="string"?cfg.recipient.trim().toLowerCase():"",sender=cfg.sender;
 if(cfg.enabled!=="1"||!validPreviewEmail(recipient)||!validPreviewEmail(sender)||sender==="onboarding@resend.dev"||typeof cfg.apiKey!=="string"||!cfg.apiKey.trim())return "NOT_CONFIGURED";
 if(!crypto.constantTimeEqual(crypto.identityDigest("parent-preview-session",recipient),parentId.slice(6)))return "RECIPIENT_NOT_AUTHORIZED";
 if(await reserveIntegratedEmail({store:db,crypto,clock,email:recipient}))return "EMAIL_BUDGET_LIMIT";
 if(await authority()!==parentId)return "NOT_AUTHORIZED";
 const base={scope:"bsr-initial-receipt-email-v1",receiptNumber:receipt.receiptNumber,parentId,reference:record.reference,paymentId:record.paymentId,attemptedAt:clock.now(),status:"reserved"};
 const encode=value=>({environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify(value)});
 const reserved=encode(base);
 if(await db.insert(C,key,reserved)!==true)return "ALREADY_RESERVED";
 const saved=await db.get(C,key);
 if(saved?.stateVersion!==reserved.stateVersion||saved.stateJson!==reserved.stateJson||await authority()!==parentId)return "DISPATCH_UNCONFIRMED";
 const text=["BE STEM READY — SANDBOX PAYMENT RECEIPT","Receipt: "+receipt.receiptNumber,"Initial Robotics membership","Amount: MYR 360.00","Status: Paid (sandbox simulation)","Transaction reference: "+record.reference,"Payment method: "+(typeof receipt.paymentMethod==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(receipt.paymentMethod)?receipt.paymentMethod:"Not reported"),"Verified at (UTC): "+new Date(receipt.verifiedAt).toISOString(),"No real money was charged. This is not a tax invoice.","Thank you for joining BE STEM READY."].join("\n");
 let accepted;
 try{
 const response=await request("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+cfg.apiKey,"Content-Type":"application/json","Idempotency-Key":"bsr-receipt/"+record.reference},body:JSON.stringify({from:"BE STEM READY <"+sender+">",to:[recipient],subject:"BE STEM READY — RM360 sandbox payment receipt",text}),redirect:"error"});
 if(!response.ok)return "DELIVERY_UNCONFIRMED";
 const result=await response.json();
 if(!id(result?.id))return "DELIVERY_UNCONFIRMED";
 accepted=result.id;
 }catch{return "DELIVERY_UNCONFIRMED";}
 const next=encode({...base,status:"provider-accepted",providerMessageId:accepted,acceptedAt:clock.now()});
 if(await db.replaceIfVersion(C,key,reserved.stateVersion,next)!==true)return "DELIVERY_UNCONFIRMED";
 const confirmed=await db.get(C,key);
 return confirmed?.stateVersion===next.stateVersion&&confirmed.stateJson===next.stateJson?"PROVIDER_ACCEPTED":"DELIVERY_UNCONFIRMED";
}
