// P6: authenticated sandbox GET only. No caller-supplied payment evidence or enrollment activation.
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const amount=x=>typeof x==="string"||typeof x==="number"?/^360(?:\.0{1,2})?$/.test(String(x)):false;
const zero=x=>typeof x==="string"||typeof x==="number"?/^0(?:\.0{1,2})?$/.test(String(x)):false;
const myr=x=>typeof x==="string"&&x.toUpperCase()==="MYR";
// Only a complete empty charge page with explicit end-of-pagination can
// corroborate omitted payment history. Never overwrite provider evidence.
export function terminalUnpaidHistory(o){
 const p=o?.provider,t=o?.unpaidHistoryProof;
 if(!enrollmentMerchantConfirmed(o)||!["expired","canceled"].includes(p?.status))return false;
 if(Array.isArray(p.payments))return p.payments.length===0;
 return p.payments==null&&t?.source==="authenticated-empty-charge-list"&&t.merchant===o.merchant&&t.providerId===p.id&&t.reference===p.reference_number&&t.status===p.status;
}
export function createSandboxPaymentLookup({apiKey,merchant,request}){
 if(typeof apiKey!=="string"||!apiKey.trim()||!id(merchant))throw Error("SANDBOX_CONFIG_REQUIRED");
 return async providerId=>{
  if(!id(providerId))throw Error("INVALID_PROVIDER_ID");
  const r=await request("https://api.sandbox.hit-pay.com/v1/payment-requests/"+encodeURIComponent(providerId),{method:"GET",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest",Accept:"application/json"},redirect:"error"});
  if(!r.ok)throw Error("PAYMENT_LOOKUP_UNAVAILABLE");
  const provider=await r.json();
  const corroborate=async observation=>{
   if(provider?.id!==providerId||!enrollmentMerchantConfirmed(observation)||!["expired","canceled"].includes(provider.status)||provider.payments!=null)return observation;
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(providerId)||typeof provider.reference_number!=="string")return observation;
   try{
    const query=new URLSearchParams({payment_request_id:providerId,per_page:"25"});
    const response=await request("https://api.sandbox.hit-pay.com/v1/charges?"+query.toString(),{method:"GET",headers:{"X-BUSINESS-API-KEY":apiKey,"X-Requested-With":"XMLHttpRequest",Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"},redirect:"error"});
    if(!response.ok)return observation;
    const page=await response.json();
    if(!Array.isArray(page?.data)||page.data.length!==0||page.links?.next!==null||page.meta?.next_cursor!==null||page.meta?.prev_cursor!==null||page.links?.prev!==null||page.meta?.per_page!==25|| (page.meta.total!==undefined&&page.meta.total!==0))return observation;
    return {...observation,unpaidHistoryProof:{source:"authenticated-empty-charge-list",merchant,providerId,reference:provider.reference_number,status:provider.status}};
   }catch{return observation;}
  };
  const owners=[provider?.business_id,provider?.location?.business_id].filter(x=>x!=null);
  if(owners.length||provider?.id!==providerId||typeof provider.reference_number!=="string"||!(/^(?:(?:p5|m4)-[a-f0-9]{32}|deposit-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(provider.reference_number)))return corroborate({merchant,provider});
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
  return corroborate({merchant,provider,merchantProof:{merchant,providerId,reference:provider.reference_number,source:"authenticated-business-list"}});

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
