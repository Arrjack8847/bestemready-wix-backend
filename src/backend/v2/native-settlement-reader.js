// Server-only, read-only HitPay sandbox reconciliation. Does not consume legacy webhook rows or credit accounts.
import {requireQaRuntime} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {nativeCheckoutReference,verifyNativeSettlementIsolation} from './native-settlement-isolation.js';
import {verifyCheckoutSettlement} from './provider-effects.js';
const site='09d613aa-3a95-42ff-9ee3-2aa0c706c447',wixRoot='https://www.wixapis.com/wix-data/v2/items/query',provider='https://api.sandbox.hit-pay.com/v1/';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const amount=x=>x===360||x==='360'||x==='360.00';
const zero=x=>x===0||x==='0'||x==='0.00';
const currency=x=>typeof x==='string'&&x.toUpperCase()==='MYR';
const epoch=x=>{const s=typeof x==='string'?x:x?.$date;return typeof s==='string'&&/\dT\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)?Date.parse(s):NaN};
const merchantMatches=(row,merchant)=>{const owners=[row?.business_id,row?.location?.business_id].filter(x=>x!=null);return owners.length>0&&owners.every(x=>x===merchant)};
const genuineReaders=new WeakMap();
export function requireNativeSettlementReader(runtime,reader){if(genuineReaders.get(reader)!==runtime)throw Error('NATIVE_SETTLEMENT_READER_REQUIRED');return reader;}
export function createNativeSettlementReader({runtime,store,getSecretValue}={}){
 const {profile,apiKey,request,clock}=requireQaRuntime(runtime);
 if(profile!==nativeQaProfile||typeof store?.read!=='function'||typeof getSecretValue!=='function')throw Error('NATIVE_SETTLEMENT_READER_REQUIRED');
 async function readJson(url,headers,body){
  const r=await request(url,{method:body===undefined?'GET':'POST',headers:{...headers,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!r.ok||r.redirected)throw Error('SETTLEMENT_READ_UNCONFIRMED');return r.json();
 }
 const reader=Object.freeze({async observe(attemptId){
  try{
   if(!token(attemptId))return null;
   const snap=await store.read(),s=snap.state,attempts=s.attempts.filter(a=>a.id===attemptId),effects=(s.providerEffects??[]).filter(x=>x.key==='checkout:'+attemptId&&x.kind==='checkout'&&x.state==='accepted');
   if(attempts.length!==1||effects.length!==1)return null;
   const a=attempts[0],e=effects[0],id=e.receipt?.providerRef;
   if(!uuid(id)||!uuid(e.operationId)||!Number.isSafeInteger(e.at)||e.at<=0)return null;
   const merchant=(await getSecretValue('HITPAY_BUSINESS_ID'))?.value,key=(await getSecretValue('HITPAY_SANDBOX_API_KEY'))?.value;
   if(!token(merchant)||typeof key!=='string'||!/^[!-~]+$/.test(key))return null;
   // Existing signed webhook journal is only read by the exact accepted checkout ID. No consumption or update.
   const journal=await readJson(wixRoot,{Authorization:apiKey,'wix-site-id':site},{dataCollectionId:'PaymentWebhookEvents',query:{filter:{environment:'sandbox',providerObjectId:id,eventType:'payment_request.completed'},paging:{limit:12}},consistentRead:true,returnTotalCount:true});
   const rows=journal.dataItems;
   if(!Array.isArray(rows)||rows.length<1||rows.length>12||journal.pagingMetadata?.total!==rows.length)return null;
   const evidence=rows.map(row=>{const d=row.data;const at=epoch(d?.signatureVerifiedAt);if(row.dataCollectionId!=='PaymentWebhookEvents'||!hex(row.id)||d?.providerEventKey!==row.id||d.payloadDigest!==row.id||d.environment!=='sandbox'||d.providerObjectId!==id||d.eventType!=='payment_request.completed'||!Number.isSafeInteger(at)||at<e.at||at>clock())throw Error('UNVERIFIED_WEBHOOK_RECEIPT');return {eventKey:row.id,receivedAt:at}});
   if(new Set(evidence.map(x=>x.eventKey)).size!==evidence.length)return null;
   const headers={'X-BUSINESS-API-KEY':key,'X-Requested-With':'XMLHttpRequest'};
   const checkout=await readJson(provider+'payment-requests/'+id,headers);
   // Require explicit merchant association. Missing merchant or ambiguous amounts cannot be inferred.
   if(checkout.id!==id||checkout.reference_number!==nativeCheckoutReference(e.operationId)||checkout.status!=='completed'||!merchantMatches(checkout,merchant)||!amount(checkout.amount)||!currency(checkout.currency)||checkout.allow_repeated_payments!==false||!Array.isArray(checkout.payments))return null;
   const successful=checkout.payments.filter(p=>p.status==='succeeded');
   if(successful.length!==1||checkout.payments.some(p=>!['succeeded','failed','canceled'].includes(p.status)))return null;
   const payment=successful[0];if(!uuid(payment.id)||!amount(payment.amount)||!currency(payment.currency)||!zero(payment.refunded_amount))return null;
   const charge=await readJson(provider+'charges/'+payment.id,headers),paidAt=epoch(charge.closed_at);
   if(charge.id!==payment.id||!merchantMatches(charge,merchant)||charge.status!=='succeeded'||!amount(charge.amount)||!currency(charge.currency)||!zero(charge.refunded_amount)||!Number.isSafeInteger(paidAt)||paidAt<e.at||paidAt>clock())return null;
   const receipt=evidence.sort((x,y)=>x.receivedAt-y.receivedAt||x.eventKey.localeCompare(y.eventKey)).find(x=>x.receivedAt>=paidAt);
   if(!receipt)return null;
   const observation={authenticated:true,environment:'sandbox',kind:'manual-membership',state:'succeeded',currency:'MYR',amountMinor:36000,refundedMinor:0,paidAt,evidenceRef:receipt.eventKey,businessId:merchant,providerRef:payment.id,checkoutProviderRef:id,checkoutOperationId:e.operationId,attemptId,studentId:a.studentId,parentId:a.parentId,referenceNumber:checkout.reference_number};
   const candidate={...receipt,environment:'sandbox',businessId:merchant,operationId:e.operationId,checkoutProviderRef:id,state:'pending'};
   if(!verifyCheckoutSettlement(s,a,observation)||!verifyNativeSettlementIsolation({namespace:profile.id,merchantId:merchant,attempt:a,checkout:e,evidence:candidate,observation})||(await store.read()).version!==snap.version)return null;
   return {observation,evidence:candidate};
  }catch{return null}
 }});genuineReaders.set(reader,runtime);return reader;
}
