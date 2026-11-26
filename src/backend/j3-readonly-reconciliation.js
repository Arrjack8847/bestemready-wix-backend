// Temporary dev-only, read-only fixed-charge probe; no raw customer data or secret values returned.
import crypto from 'crypto';
import wixData from 'wix-data';
import { fetch } from 'wix-fetch';
import { secrets } from 'wix-secrets-backend.v2';
import { elevate } from 'wix-auth';
import { response } from 'wix-http-functions';
const getSecretValue=elevate(secrets.getSecretValue);
const expected='9f71c92b64841a6606a11281863ea3be994c5b8f20c11d7fc504d86be2f8d21f';
const id='a350e0e3-1b26-4ad0-b964-0fe3f277f1f4',merchant='a34ebd5e-6bd2-4c62-a13d-b19f58f68fd7';
const reply=(status,body)=>response({status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'},body:JSON.stringify(body)});
export async function reconcileFixedCharge(request){
 const token=request.query?.token;
 if(Date.now()>1795679190000||typeof token!=='string'||!/^[a-f0-9]{48}$/.test(token)||!crypto.timingSafeEqual(crypto.createHash('sha256').update(token).digest(),Buffer.from(expected,'hex')))return reply(404,{ok:false});
 const evidence=await getFixedChargeEvidence();
 return reply(evidence.ok?200:503,evidence);
}
export async function getFixedChargeEvidence(){ try{
  const lock=await wixData.get('SandboxCheckoutTrials','j3-rotated-wallet-acceptance-20261126-v1',{suppressAuth:true,consistentRead:true});
  if(lock?.status!=='reserved_mock_charge_no_retry'||!lock.providerSubscriptionId)return {ok:false,providerStatus:409};
  const {value:key}=await getSecretValue('HITPAY_SANDBOX_API_KEY');
  if(typeof key!=='string'||!key.trim())return {ok:false,providerStatus:503};
  const r=await fetch('https://api.sandbox.hit-pay.com/v1/charges/'+id,{method:'GET',headers:{'X-BUSINESS-API-KEY':key,'X-Requested-With':'XMLHttpRequest',Accept:'application/json'},redirect:'error',timeout:10000});
  if(!r.ok)return {ok:false,providerStatus:r.status};
  const d=await r.json(),p=d.payment_method??{};
  const safe=x=>typeof x==='string'&&/^[a-zA-Z0-9_ .’'-]{1,40}$/.test(x)?x:null;
  const fields={code:safe(p.code),name:safe(p.name),type:safe(p.type),method:safe(p.method),methodLogo:safe(p.method_logo?.method),displayLogo:safe(p.display_logo?.method),displayName:safe(p.display_logo?.displayName),methodDisplayName:safe(p.method_logo?.displayName),scalar:safe(p)};
  const verified=d.id===id&&d.target_id===lock.providerSubscriptionId&&d.target_type==='business_recurring_plan'&&d.status==='succeeded'&&Number(d.amount)===360&&String(d.currency).toUpperCase()==='MYR'&&Number(d.refunded_amount)===0&&(!d.business_id||d.business_id===merchant);
  return {ok:true,providerStatus:200,verified,fields,webhookStatus:typeof d.webhook_status==='boolean'?d.webhook_status:null,webhookLogCount:Array.isArray(d.webhook_logs)?d.webhook_logs.length:null};
 }catch{return {ok:false,providerStatus:503}}
}
