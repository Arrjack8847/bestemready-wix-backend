// Isolated V2 provider-effect coordinator; same aggregate, no network or route.
import {createHash,randomUUID} from 'crypto';
import {checkoutConsentMatches} from './checkout-consent.js';
import {registrationStore} from './registration-fence.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fail=code=>({ok:false,code});
const pending=()=>fail('RECONCILIATION_REQUIRED');
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function createProviderEffects({scope,store,clock=Date.now,resolveParent,checkout,notifications}){
 if(scope!=='isolated-local-test')throw Error('LOCAL_SCOPE_REQUIRED');
 function locate(s,key){const matches=(s.providerEffects??[]).filter(r=>r.key===key);if(matches.length>1)throw Error('AMBIGUOUS_EFFECT');return matches[0];}
 async function reserve(kind,key,binding,eligible,authority=store){
  for(let n=0;n<8;n++){
   const snap=await authority.read(),s=snap.state;if(!eligible(s))return {error:fail('FORBIDDEN')};
   const prior=locate(s,key);if(prior)return prior.kind===kind&&prior.binding===binding?{prior}:{error:pending()};
   const at=clock();if(!stamp(at))return {error:fail('UNAVAILABLE')};
   const row={key,kind,binding,operationId:randomUUID(),state:'reserved',at};
   s.providerEffects??=[];s.providerEffects.push(row);
   const saved=await authority.compareAndSet(snap.version,s,randomUUID(),eligible);
   if(saved.status==='committed')return {row};if(saved.status!=='conflict')return {error:pending()};
  }return {error:fail('CONFLICT')};
 }
 async function bind(row,receipt,eligible,authority=store){
  for(let n=0;n<8;n++){
   const snap=await authority.read(),s=snap.state,r=locate(s,row.key);
   if(!eligible(s)||!r||r.kind!==row.kind||r.operationId!==row.operationId||r.binding!==row.binding)return pending();
   if(r.state==='accepted')return JSON.stringify(r.receipt)===JSON.stringify(receipt)?{ok:true,receipt}:pending();
   if(r.state!=='reserved'||(s.providerEffects??[]).some(x=>x.key!==r.key&&x.kind===r.kind&&x.receipt?.providerRef===receipt.providerRef))return pending();
   Object.assign(r,{state:'accepted',receipt});const saved=await authority.compareAndSet(snap.version,s,randomUUID(),eligible);
   if(saved.status==='committed')return {ok:true,receipt};if(saved.status!=='conflict')return pending();
  }return pending();
 }
 function checkoutReceipt(raw,row,attemptId){
  if(!exact(raw,['operationId','attemptId','environment','kind','amountMinor','currency','providerRef','checkoutUrl'])||raw.operationId!==row.operationId||raw.attemptId!==attemptId||raw.environment!=='sandbox'||raw.kind!=='manual-membership'||raw.amountMinor!==36000||raw.currency!=='MYR'||!token(raw.providerRef)||typeof raw.checkoutUrl!=='string'||raw.checkoutUrl.length>2048||!checkout.isAllowedCheckoutUrl(raw.checkoutUrl))return null;
  return {providerRef:raw.providerRef,checkoutUrl:raw.checkoutUrl};
 }
 async function checkoutOperation(request,attemptId,reconcile,fence){
  const authority=fence?registrationStore(store,fence,reconcile?'checkout/recover':'checkout/open',attemptId):store;
  if(!token(attemptId)||typeof resolveParent!=='function'||typeof checkout?.isAllowedCheckoutUrl!=='function')return fail('PROVIDER_UNVERIFIED');
  const initial=await authority.read(),p=resolveParent(request,initial.state,clock());
  const selected=initial.state.attempts.filter(x=>x.id===attemptId);
  if(selected.length!==1||!checkoutConsentMatches(p,selected[0]))return fail('FORBIDDEN');
  const eligible=s=>{const fresh=resolveParent(request,s,clock()),a=s.attempts.filter(x=>x.id===attemptId);return a.length===1&&checkoutConsentMatches(fresh,a[0])&&fresh.parentId===p.parentId&&fresh.version===p.version&&fresh.attemptId===p.attemptId&&fresh.studentId===p.studentId&&fresh.consentVersion===p.consentVersion&&a[0].status==='awaiting-payment'&&a[0].amountMinor===36000&&a[0].currency==='MYR';};
  if(!eligible(initial.state))return fail('FORBIDDEN');
  const a=initial.state.attempts.find(x=>x.id===attemptId),key='checkout:'+attemptId,binding=hash([a.id,a.parentId,a.studentId,a.consentVersion,36000,'MYR']);
  const match=s=>eligible(s)&&s.attempts.some(x=>x.id===attemptId&&hash([x.id,x.parentId,x.studentId,x.consentVersion,36000,'MYR'])===binding);
  const prior=locate(initial.state,key);
  if(reconcile&&!prior)return pending();
  if(prior&&(prior.kind!=='checkout'||prior.binding!==binding))return pending();
  if(prior?.state==='accepted'){const live=await authority.read();return live.version===initial.version&&match(live.state)&&checkout.isAllowedCheckoutUrl(prior.receipt?.checkoutUrl)?{ok:true,value:{checkoutUrl:prior.receipt.checkoutUrl}}:pending();}
  if(!reconcile&&prior)return pending();
  if(typeof (reconcile?checkout.lookup:checkout.create)!=='function')return fail('PROVIDER_UNVERIFIED');
  const reserved=reconcile?{row:prior}:await reserve('checkout',key,binding,match,authority);
  if(reserved.error)return reserved.error;if(reserved.prior)return pending();
  const row=reserved.row;if(!match((await authority.read()).state))return pending();
  const raw=await (reconcile?checkout.lookup:checkout.create)({operationId:row.operationId,attemptId,amountMinor:36000,currency:'MYR',environment:'sandbox',kind:'manual-membership'});
  const receipt=checkoutReceipt(raw,row,attemptId);if(!receipt)return pending();
  const result=await bind(row,receipt,match,authority);return result.ok?{ok:true,value:{checkoutUrl:receipt.checkoutUrl}}:result;
 }
 async function notify(key,reconcile){
  if(typeof key!=='string'||key.length>256||!key||typeof notifications?.resolve!=='function')return fail('PROVIDER_UNVERIFIED');
  const initial=await store.read(),rows=initial.state.outbox.filter(x=>x.key===key);if(rows.length!==1)return fail('UNAVAILABLE');
  const target=notifications.resolve(structuredClone(rows[0]),structuredClone(initial.state),clock());if(!target||target.then||!token(target.bindingVersion))return fail('POLICY_PENDING');
  const binding=hash([rows[0],target.bindingVersion]),effectKey='notice:'+key,match=s=>{const hits=s.outbox.filter(x=>x.key===key),now=clock();if(hits.length!==1||!stamp(now))return false;const fresh=notifications.resolve(structuredClone(hits[0]),structuredClone(s),now);return !!fresh&&!fresh.then&&hash([hits[0],fresh.bindingVersion])===binding&&JSON.stringify(fresh)===JSON.stringify(target)&&(reconcile||typeof notifications.isDue!=='function'||notifications.isDue(structuredClone(hits[0]),structuredClone(s),now)===true);};
  const prior=locate(initial.state,effectKey);if(prior&&(prior.binding!==binding||prior.kind!=='notice'))return pending();
  if(prior?.state==='accepted')return {ok:true,value:{status:'accepted-by-provider'}};
  if((reconcile&&!prior)||(!reconcile&&prior))return pending();
  if(typeof (reconcile?notifications.lookup:notifications.send)!=='function')return fail('POLICY_PENDING');
  const reserved=reconcile?{row:prior}:await reserve('notice',effectKey,binding,match);
  if(reserved.error)return reserved.error;if(reserved.prior)return pending();
  const row=reserved.row;if(!match((await store.read()).state))return pending();
  const raw=await (reconcile?notifications.lookup:notifications.send)({operationId:row.operationId,target});
  if(!exact(raw,['operationId','providerRef','status'])||raw.operationId!==row.operationId||!token(raw.providerRef)||raw.status!=='accepted')return pending();
  const result=await bind(row,{providerRef:raw.providerRef},match);return result.ok?{ok:true,value:{status:'accepted-by-provider'}}:result;
 }
 const safe=fn=>async(...args)=>{try{return await fn(...args)}catch{return pending()}};
 return {supportsRegistrationFence(candidate){return candidate===store;},openCheckout:safe((request,id,fence)=>checkoutOperation(request,id,false,fence)),reconcileCheckout:safe((request,id,fence)=>checkoutOperation(request,id,true,fence)),deliverNotice:safe(key=>notify(key,false)),reconcileNotice:safe(key=>notify(key,true))};
}
// Optional canonical reconciliation fence. A hosted checkout is not payment proof.
// The existing account service must independently validate authenticated settlement.
export function verifyCheckoutSettlement(state,attempt,observation){
 if(!attempt||!observation||!token(attempt.id)||!token(observation.checkoutOperationId)||!token(observation.checkoutProviderRef)||observation.attemptId!==attempt.id||observation.studentId!==attempt.studentId||observation.parentId!==attempt.parentId||observation.amountMinor!==36000||observation.currency!=='MYR'||observation.environment!=='sandbox'||observation.kind!=='manual-membership')return false;
 const rows=(state.providerEffects??[]).filter(x=>x.key==='checkout:'+attempt.id);
 if(rows.length!==1)return false;
 const row=rows[0],binding=hash([attempt.id,attempt.parentId,attempt.studentId,attempt.consentVersion,36000,'MYR']);
 return row.kind==='checkout'&&row.state==='accepted'&&row.binding===binding&&row.operationId===observation.checkoutOperationId&&row.receipt?.providerRef===observation.checkoutProviderRef;
}
