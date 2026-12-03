// Isolated server-only inbox. Signature adapter is the existing HitPay signatures implementation.
import {randomUUID} from 'crypto';
import {verifyCheckoutSettlement} from './provider-effects.js';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const fail=code=>({ok:false,code});
export function createPaymentInbox({scope,env,store,signatures,clock=Date.now,lookupSettlement}){
 if(scope!=='isolated-local-test'||env?.VERCEL_ENV!=='preview'||env.VERCEL_TARGET_ENV==='production'||env.HITPAY_API_BASE_URL!=='https://api.sandbox.hit-pay.com'||!token(env.HITPAY_BUSINESS_ID)||typeof env.HITPAY_WEBHOOK_SALT!=='string'||!env.HITPAY_WEBHOOK_SALT.trim()||!['verify','decode','digest'].every(k=>typeof signatures?.[k]==='function'))throw Error('SANDBOX_CONFIGURATION_REQUIRED');
 const businessId=env.HITPAY_BUSINESS_ID;
 async function receive(raw,signature){
  try{
   if(!(raw instanceof Uint8Array)||raw.byteLength<2||raw.byteLength>262144||!signatures.verify(raw,signature,env.HITPAY_WEBHOOK_SALT))return fail('INVALID_SIGNATURE');
   let body;try{body=JSON.parse(signatures.decode(raw));}catch{return fail('INVALID_PAYLOAD');}
   if(body?.business_id!==businessId)return fail('UNMATCHED_MERCHANT');
   // Only accept a signed, explicit request ID and operation reference. Other event schemas require review.
   const operationId=typeof body.reference_number==='string'&&body.reference_number.startsWith('bes-v2-')?body.reference_number.slice(7):null;
   if(!uuid(body.id)||!uuid(operationId))return fail('UNMATCHED_CHECKOUT');
   const eventKey=signatures.digest(raw),now=clock();if(!digest(eventKey)||!time(now))return fail('INVALID_PAYLOAD');
   for(let n=0;n<8;n++){
    const snap=await store.read(),s=snap.state,prior=(s.paymentInbox??[]).filter(e=>e.eventKey===eventKey);
    if(prior.length)return prior.length===1&&prior[0].businessId===businessId&&prior[0].operationId===operationId&&prior[0].checkoutProviderRef===body.id?{ok:true,eventKey,duplicate:true}:fail('CONFLICT');
    const matches=(s.providerEffects??[]).filter(e=>e.kind==='checkout'&&e.state==='accepted'&&e.operationId===operationId&&e.receipt?.providerRef===body.id);
    if(matches.length!==1)return fail('UNMATCHED_CHECKOUT');
    s.paymentInbox??=[];s.paymentInbox.push({eventKey,environment:'sandbox',businessId,operationId,checkoutProviderRef:body.id,receivedAt:now,state:'pending'});
    const saved=await store.compareAndSet(snap.version,s,randomUUID());if(saved.status==='committed')return {ok:true,eventKey,duplicate:false};if(saved.status!=='conflict')return fail('RECONCILIATION_REQUIRED');
   }return fail('CONFLICT');
  }catch{return fail('RECONCILIATION_REQUIRED')}
 }
 // Lookup is a trusted authenticated sandbox adapter, not browser/webhook fields. No external calls by default.
 async function observe(attemptId){
  if(!token(attemptId)||typeof lookupSettlement!=='function')return null;
  try{const snap=await store.read(),s=snap.state,a=s.attempts.filter(x=>x.id===attemptId),effects=(s.providerEffects??[]).filter(x=>x.key==='checkout:'+attemptId&&x.kind==='checkout'&&x.state==='accepted');if(a.length!==1||effects.length!==1)return null;
   const e=effects[0],events=(s.paymentInbox??[]).filter(x=>x.businessId===businessId&&x.environment==='sandbox'&&x.operationId===e.operationId&&x.checkoutProviderRef===e.receipt?.providerRef);
   if(!events.length||events.length>64||new Set(events.map(x=>x.eventKey)).size!==events.length||events.some(x=>!digest(x.eventKey)||!['pending','processed'].includes(x.state)))return null;
   // Prefer unresolved deliveries, but never use delivery order as settlement authority.
   events.sort((a,b)=>Number(a.state==='processed')-Number(b.state==='processed'));
   const o=await lookupSettlement({operationId:e.operationId,checkoutProviderRef:e.receipt.providerRef,businessId,eventKeys:events.map(x=>x.eventKey)});
   if(o?.authenticated!==true||o.businessId!==businessId||!events.some(x=>x.eventKey===o.evidenceRef)||!token(o.providerRef)||!time(o.paidAt)||o.paidAt>clock()||o.state!=='succeeded'||o.refundedMinor!==0)return null;
   const result={...o,attemptId,studentId:a[0].studentId,parentId:a[0].parentId};
   if(!verifyCheckoutSettlement(s,a[0],result)||(await store.read()).version!==snap.version)return null;
   return result;
  }catch{return null;}
 }
 return {receive,observe};
}
// Called within the existing account payment transaction, not a separate database write.
export function verifiedPaymentEvent(state,attempt,o){
 if(!digest(o?.evidenceRef)||o.authenticated!==true||!token(o.businessId)||!verifyCheckoutSettlement(state,attempt,o))return null;
 const rows=(state.paymentInbox??[]).filter(x=>x.eventKey===o.evidenceRef);
 const e=rows[0];return rows.length===1&&e.environment==='sandbox'&&e.businessId===o.businessId&&e.operationId===o.checkoutOperationId&&e.checkoutProviderRef===o.checkoutProviderRef&&(['pending','processed'].includes(e.state))&&time(e.receivedAt)?e:null;
}
