// Temporary, exact admin-only QA record. Read-only HitPay calls and marked synthetic receiver replay.
import crypto from 'crypto';
import wixData from 'wix-data';
import {fetch} from 'wix-fetch';
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
const secret=elevate(secrets.getSecretValue), origin='https://api.sandbox.hit-pay.com', endpoint='https://designerbestemread.wixstudio.com/my-site-1/_functions/hitpaySandbox', merchant='a34ebd5e-6bd2-4c62-a13d-b19f58f68fd7', charge='a350e0e3-1b26-4ad0-b964-0fe3f277f1f4';
const qaId='j3-qa-duplicate-20261126-v1';
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length>0&&b.length>0&&crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());
const status=v=>Number.isInteger(Number(v))&&Number(v)>=100&&Number(v)<=599?Number(v):null;
function logSummary(v){
 const out={keys:Object.keys(v??{}).filter(k=>/^[a-zA-Z_][a-zA-Z_0-9]{0,40}$/.test(k)).slice(0,30)};
 for(const k of ['status','status_code','http_status','response_status','response_code','http_code','response_status_code']){
  const x=status(v?.[k]);if(x!==null)out[k]=x;
 }
 for(const k of ['response','result','request','webhook','data']){
  const p=v?.[k];if(p&&typeof p==='object'&&!Array.isArray(p)){
   out[k+'_keys']=Object.keys(p).filter(n=>/^[a-zA-Z_][a-zA-Z_0-9]{0,40}$/.test(n)).slice(0,25);
   for(const n of ['status','status_code','http_status','response_status','response_code','http_code']){const x=status(p[n]);if(x!==null)out[k+'_'+n]=x;}
  }
 }
 for(const k of ['url','endpoint','webhook_url','request_url'])if(typeof v?.[k]==='string')out[k+'_match']=v[k]===endpoint;
 for(const k of ['success','successful','delivered'])if(typeof v?.[k]==='boolean')out[k]=v[k];
 for(const k of ['error','message','response','response_body','body','status']){
  const x=v?.[k];if(typeof x==='string'){out[k+'_unauthorized']=/unauthorized|invalid.signature|signature.mismatch|\b401\b/i.test(x);out[k+'_forbidden']=/forbidden|\b403\b/i.test(x);out[k+'_timeout']=/timed?\s*out|timeout/i.test(x);out[k+'_not_found']=/not found|\b404\b/i.test(x);}
 }
 return out;
}
async function diagnostic(){
 const {value:key}=await secret('HITPAY_SANDBOX_API_KEY'),{value:salt}=await secret('HITPAY_SANDBOX_WEBHOOK_SALT');
 if(!key||!salt)throw Error('VAULT_MISSING');
 async function read(path){const r=await fetch(origin+path,{method:'GET',headers:{'X-BUSINESS-API-KEY':key,'X-Requested-With':'XMLHttpRequest',Accept:'application/json'},redirect:'error',timeout:10000});if(!r.ok)throw Error('GET_FAILED');return r.json();}
 const d=await read('/v1/charges/'+charge);
 if(d.id!==charge||d.status!=='succeeded'||Number(d.amount)!==360||String(d.currency).toUpperCase()!=='MYR'||d.payment_method?.code!=='touch_n_go')throw Error('CHARGE_MISMATCH');
 const list=await read('/v1/webhook-events'),matches=Array.isArray(list)?list.filter(w=>w.url===endpoint&&w.business_id===merchant):[];
 if(matches.length!==1||!/^[a-f0-9-]{36}$/i.test(matches[0].id))throw Error('ENDPOINT_MISMATCH');
 const w=await read('/v1/webhook-events/'+matches[0].id);
 const salts=[w.salt,w.webhook_salt,w.signing_secret].filter(x=>typeof x==='string'&&x.length);
 const provider={chargeVerified:true,webhookStatus:d.webhook_status,logs:Array.isArray(d.webhook_logs)?d.webhook_logs.slice(0,12).map(logSummary):[],saltAvailable:salts.length>0,saltMatches:salts.length?salts.every(s=>eq(s,salt)):null,endpointMatches:w.url===endpoint,chargeCreated:w.event_types?.includes('charge.created')===true};
 const raw=JSON.stringify({id:qaId,business_id:merchant,qa:true,amount:'0.00',currency:'MYR'}),digest=crypto.createHash('sha256').update(raw).digest('hex'),sig=crypto.createHmac('sha256',salt).update(raw).digest('hex');
 const call=async signature=>{const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','hitpay-signature':signature,'hitpay-event-object':'charge','hitpay-event-type':'created'},body:raw,redirect:'error',timeout:10000});return r.status;};
 const bad=await call('0'.repeat(64));
 const before=await wixData.query('PaymentWebhookEvents').eq('providerObjectId',qaId).find({suppressAuth:true,consistentRead:true});
 if(before.totalCount!==0)return {provider,duplicate:{preexisting:true,bad}};
 const first=await call(sig);
 const row=await wixData.get('PaymentWebhookEvents',digest,{suppressAuth:true,consistentRead:true});
 const repeats=await Promise.all([call(sig),call(sig),call(sig)]);
 const after=await wixData.query('PaymentWebhookEvents').eq('providerObjectId',qaId).find({suppressAuth:true,consistentRead:true});
 const final=after.items[0];
 const verified=bad===401&&first===200&&repeats.every(s=>s===200)&&after.totalCount===1&&row._id===digest&&final?._id===digest&&final.stateVersion===row.stateVersion&&final.processingStatus===row.processingStatus&&String(final.receivedAt)===String(row.receivedAt);
 return {provider,duplicate:{bad,first,repeats,count:after.totalCount,unchanged:final?.stateVersion===row.stateVersion,verified,qaDigest:digest}};
}
export async function SandboxCheckoutTrials_beforeInsert(item){
 if(item?._id!=='j3-webhook-diagnostic-qa-20261126-v1'||item.providerReference!==item._id||item.status!=='readonly_probe_requested')return item;
 try{const result=await diagnostic();return {...item,status:'readonly_probe_completed',checkoutUrl:JSON.stringify(result)};}catch{return {...item,status:'readonly_probe_unconfirmed'};}
}
