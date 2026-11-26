// This file belongs only to Wix development site 09d613aa-3a95-42ff-9ee3-2aa0c706c447.
// Public POST; no real payments, email, member updates or raw payload retention.
import wixData from 'wix-data';
import { fetch } from 'wix-fetch';
import { secrets } from 'wix-secrets-backend.v2';
import { elevate } from 'wix-auth';
const getSecretValue=elevate(secrets.getSecretValue);
import { response } from 'wix-http-functions';
import { receiveSandboxEvent } from 'backend/hitpay-sandbox-webhook-core';
const collection='PaymentWebhookEvents';
const reply=status=>response({status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-J3-Receiver-Revision':'j3-eight-events-v1'},body:JSON.stringify({ok:status===200})});
function header(request,name){
 const values=Object.entries(request.headers||{}).filter(([key])=>key.toLowerCase()===name).map(([,value])=>value);
 return values.length===1&&typeof values[0]==='string'?values[0]:'';
}
async function insertOnce(entry){
 try{
  const saved=await wixData.insert(collection,entry,{suppressAuth:true});
  return saved._id===entry._id&&saved.payloadDigest===entry.payloadDigest;
 }catch{
  const old=await wixData.get(collection,entry._id,{suppressAuth:true,consistentRead:true});
  return old?._id===entry._id&&old.environment==='sandbox'&&old.payloadDigest===entry.payloadDigest&&old.providerEventKey===entry.providerEventKey&&old.providerObjectId===entry.providerObjectId;
 }
}
// Called only after raw HMAC verification for missing-merchant payment-request events.
// This secret must contain the rotated sandbox API key; it is never returned or logged.
async function lookupPaymentRequest(id){
 if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw Error('INVALID_ID');
 const {value:key}=await getSecretValue('HITPAY_SANDBOX_API_KEY');
 if(typeof key!=='string'||!key.trim())throw Error('SANDBOX_KEY_REQUIRED');
 const r=await fetch('https://api.sandbox.hit-pay.com/v1/payment-requests/'+encodeURIComponent(id),{method:'GET',headers:{'X-BUSINESS-API-KEY':key,'X-Requested-With':'XMLHttpRequest',Accept:'application/json'},redirect:'error',timeout:10000});
 if(!r.ok)throw Error('PROVIDER_LOOKUP_UNAVAILABLE');
 const p=await r.json();
 return {id:p.id,business_id:p.business_id,location:p.location?{business_id:p.location.business_id}:undefined};
}
export async function handleSandboxWebhook(request){
 try{
  const signature=header(request,'hitpay-signature');
  if(!/^[a-f0-9]{64}$/i.test(signature))return reply(401);
  if(!/^application\/json(?:\s*;|$)/i.test(header(request,'content-type')))return reply(400);
  const length=header(request,'content-length');
  if(length&&(!/^\d+$/.test(length)||Number(length)>262144))return reply(413);
  const {value:salt}=await getSecretValue('HITPAY_SANDBOX_WEBHOOK_SALT');
  const raw=await request.body.buffer();
  return reply(await receiveSandboxEvent({raw,signature,objectHint:header(request,'hitpay-event-object'),typeHint:header(request,'hitpay-event-type'),salt,insertOnce,lookupPaymentRequest}));
 }catch{return reply(503)}
}
