// P6: authenticated sandbox GET only. No caller-supplied payment evidence or enrollment activation.
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const amount=x=>typeof x==="string"||typeof x==="number"?/^360(?:\.0{1,2})?$/.test(String(x)):false;
const zero=x=>typeof x==="string"||typeof x==="number"?/^0(?:\.0{1,2})?$/.test(String(x)):false;
const myr=x=>typeof x==="string"&&x.toUpperCase()==="MYR";
export function createSandboxPaymentLookup({apiKey,merchant,request}){
 if(typeof apiKey!=="string"||!apiKey.trim()||!id(merchant))throw Error("SANDBOX_CONFIG_REQUIRED");
 return async providerId=>{
  if(!id(providerId))throw Error("INVALID_PROVIDER_ID");
  const r=await request("https://api.sandbox.hit-pay.com/v1/payment-requests/"+encodeURIComponent(providerId),{method:"GET",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest",Accept:"application/json"},redirect:"error"});
  if(!r.ok)throw Error("PAYMENT_LOOKUP_UNAVAILABLE");
  return {merchant,provider:await r.json()};
 };
}
export function validateEnrollmentPayment(reservation,observation){
 const fail=status=>({ok:false,status});
 const p=observation?.provider,merchant=observation?.merchant;
 if(!id(merchant)||!p||p.id!==reservation.providerId||p.reference_number!==reservation.reference||!myr(p.currency)||!amount(p.amount))return fail("PAYMENT_REVIEW_REQUIRED");
 const owners=[p.business_id,p.location?.business_id].filter(x=>x!=null);
 if(!owners.length||owners.some(x=>x!==merchant))return fail("PAYMENT_REVIEW_REQUIRED");
 if(p.status==="pending")return fail("PAYMENT_PENDING");
 if(["expired","failed","canceled","inactive"].includes(p.status))return fail("PAYMENT_NOT_COMPLETED");
 if(p.status!=="completed"||!Array.isArray(p.payments)||p.payments.length!==1)return fail("PAYMENT_REVIEW_REQUIRED");
 const payment=p.payments[0];
 if(!id(payment?.id)||payment.status!=="succeeded"||!myr(payment.currency)||!amount(payment.amount)||!zero(payment.refunded_amount))return fail("PAYMENT_REVIEW_REQUIRED");
 return {ok:true,paymentId:payment.id};
}
