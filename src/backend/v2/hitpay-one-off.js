import {nativeCheckoutReference} from './native-settlement-isolation.js';
import {requireQaRuntime} from './wix-qa-runtime.js';
// V2 manual-membership sandbox transport. Explicit transport injection; no live route or default fetch.
const root='https://api.sandbox.hit-pay.com/v1/payment-requests';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const amount=x=>x===360||x==='360'||x==='360.00';
const allowedUrl=(url,id)=>{try{const u=new URL(url);return u.origin==='https://securecheckout.sandbox.hit-pay.com'&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/payment-request\/@[A-Za-z0-9_-]+\/[0-9a-f-]{36}\/checkout$/i.test(u.pathname)&&(!id||u.pathname.split('/')[3]===id);}catch{return false}};
export function createOneOffSandboxTransport({scope,env,request,returnUrl,paymentMethod,resolveRequestId}){
 if(scope!=='isolated-local-test'||env?.VERCEL_ENV!=='preview'||env.VERCEL_TARGET_ENV==='production'||env.HITPAY_API_BASE_URL!=='https://api.sandbox.hit-pay.com'||typeof env.HITPAY_SANDBOX_API_KEY!=='string'||!env.HITPAY_SANDBOX_API_KEY.trim()||typeof request!=='function'||paymentMethod!=='card')throw Error('SANDBOX_CONFIGURATION_REQUIRED');
 const destination=new URL(returnUrl);if(destination.protocol!=='https:'||destination.username||destination.password||destination.search||destination.hash||typeof env.VERCEL_URL!=='string'||destination.origin!=='https://'+env.VERCEL_URL)throw Error('PREVIEW_RETURN_REQUIRED');
 return createSandboxCore({request,destination,apiKey:env.HITPAY_SANDBOX_API_KEY,paymentMethod,resolveRequestId});
}
function createSandboxCore({request,destination,apiKey,paymentMethod,resolveRequestId,referenceFor=operationId=>'bes-v2-'+operationId}){
 const headers={'X-BUSINESS-API-KEY':apiKey,'X-Requested-With':'XMLHttpRequest','Accept':'application/json'};
 const valid=x=>x&&uuid(x.operationId)&&token(x.attemptId)&&x.amountMinor===36000&&x.currency==='MYR'&&x.environment==='sandbox'&&x.kind==='manual-membership';
 const reference=x=>referenceFor(x.operationId);
 async function call(url,method,body){const r=await request(url,{method,headers:{...headers,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(body?{body}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok||r.redirected)throw Error('PROVIDER_UNCONFIRMED');return r.json();}
 function receipt(x,row,id){if(!row||!uuid(row.id)||(id&&row.id!==id)||row.reference_number!==reference(x)||!amount(row.amount)||typeof row.currency!=='string'||row.currency.toUpperCase()!=='MYR'||row.allow_repeated_payments!==false||row.status!=='pending'||!allowedUrl(row.url,row.id))throw Error('PROVIDER_UNCONFIRMED');return {...x,providerRef:row.id,checkoutUrl:row.url};}
 async function create(x){if(!valid(x))throw Error('INVALID_PAYMENT_REQUEST');const body=new URLSearchParams({amount:'360.00',currency:'MYR',reference_number:reference(x),redirect_url:destination.href,allow_repeated_payments:'false',send_email:'false',send_sms:'false','payment_methods[]':paymentMethod});return receipt(x,await call(root,'POST',body));}
 // Only an independently authenticated, exact operation-to-provider mapping may resolve an ambiguous POST.
 // Missing mapping is never permission to create again, query an arbitrary ID or scan provider data.
 async function lookup(x){if(!valid(x)||typeof resolveRequestId!=='function')throw Error('RECONCILIATION_REQUIRED');const id=await resolveRequestId({operationId:x.operationId,attemptId:x.attemptId,reference:reference(x)});if(!uuid(id))throw Error('RECONCILIATION_REQUIRED');return receipt(x,await call(root+'/'+id,'GET'),id);}
 return {create,lookup,isAllowedCheckoutUrl:allowedUrl};
}

// Only the attested QA runtime may construct this transport. No real-payment host is available.
export function createNativeOneOffSandboxTransport({runtime,apiKey,returnUrl,approvedOrigin,paymentMethod='card',resolveRequestId}){
 const {request,profile}=requireQaRuntime(runtime);
 if(typeof apiKey!=='string'||!/^[!-~]+$/.test(apiKey)||paymentMethod!=='card')throw Error('SANDBOX_CONFIGURATION_REQUIRED');
 const destination=new URL(returnUrl),origin=new URL(approvedOrigin);
 if(origin.origin!==approvedOrigin||origin.protocol!=='https:'||origin.username||origin.password||destination.origin!==approvedOrigin||destination.username||destination.password||destination.search||destination.hash)throw Error('PREVIEW_RETURN_REQUIRED');
 return createSandboxCore({request,destination,apiKey,paymentMethod,resolveRequestId,...(profile.id==='legacy-fixture'?{}:{referenceFor:nativeCheckoutReference})});
}
