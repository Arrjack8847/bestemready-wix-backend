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
  const provider=await r.json();
  const owners=[provider?.business_id,provider?.location?.business_id].filter(x=>x!=null);
  if(owners.length||provider?.id!==providerId||typeof provider.reference_number!=="string"||!(/^(?:(?:p5|m4)-[a-f0-9]{32}|deposit-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(provider.reference_number)))return {merchant,provider};
  // HitPay's detail response may omit the business ID. Corroborate ownership
  // through the business-key-scoped list and the account's locations.
  const headers={"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest",Accept:"application/json"};
  const get=async path=>{const x=await request("https://api.sandbox.hit-pay.com"+path,{method:"GET",headers,redirect:"error"});if(!x.ok)throw Error("PAYMENT_LOOKUP_UNAVAILABLE");return x.json();};
  const locations=await get("/v1/locations?perPage=1");
  if(!Array.isArray(locations?.data)||locations.data.length!==1||locations.data[0]?.business_id!==merchant)return {merchant,provider};
  const list=await get("/v1/payment-requests?"+new URLSearchParams({search:provider.reference_number,per_page:"100",current_page:"1"}).toString());
  const rows=Array.isArray(list)?list:list?.data;
  if(!Array.isArray(rows)||rows.length>=100||rows.some(x=>!x||!id(x.id))||list.next_page_url||list.links?.next||Number(list.last_page??list.meta?.last_page??1)>1||Number(list.total??list.meta?.total??rows.length)>rows.length)return {merchant,provider};
  const exact=rows.filter(x=>x.reference_number===provider.reference_number);
  if(exact.length!==1||exact[0].id!==providerId||[exact[0].business_id,exact[0].location?.business_id].filter(x=>x!=null).some(x=>x!==merchant))return {merchant,provider};
  return {merchant,provider,merchantProof:{merchant,providerId,reference:provider.reference_number,source:"authenticated-business-list"}};

 };
}
export function enrollmentMerchantConfirmed(observation){
 const p=observation?.provider,m=observation?.merchant;
 if(!p||!id(m))return false;
 const owners=[p.business_id,p.location?.business_id].filter(x=>x!=null);
 if(owners.length)return owners.every(x=>x===m);
 const proof=observation.merchantProof;
 return proof?.source==="authenticated-business-list"&&proof.merchant===m&&proof.providerId===p.id&&proof.reference===p.reference_number;
}
export function validateEnrollmentPayment(reservation,observation){
 const fail=status=>({ok:false,status});
 const p=observation?.provider,merchant=observation?.merchant;
 if(!id(merchant)||!p||p.id!==reservation.providerId||p.reference_number!==reservation.reference||!myr(p.currency)||!amount(p.amount))return fail("PAYMENT_REVIEW_REQUIRED");
 if(!enrollmentMerchantConfirmed(observation))return fail("PAYMENT_REVIEW_REQUIRED");
 if(p.status==="pending")return fail("PAYMENT_PENDING");
 if(["expired","failed","canceled","inactive"].includes(p.status))return fail("PAYMENT_NOT_COMPLETED");
 if(p.status!=="completed"||!Array.isArray(p.payments)||p.payments.length!==1)return fail("PAYMENT_REVIEW_REQUIRED");
 const payment=p.payments[0];
 if(!id(payment?.id)||payment.status!=="succeeded"||!myr(payment.currency)||!amount(payment.amount)||!zero(payment.refunded_amount))return fail("PAYMENT_REVIEW_REQUIRED");
 return {ok:true,paymentId:payment.id};
}
