// Isolated parent registration transport. Existing accounts and provider effects remain authoritative.
import {randomUUID} from 'crypto';
import {createRegistrationFence,registrationStore} from './registration-fence.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=code=>({ok:false,code});
const cookie=r=>{const rows=(r.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-bsr-v2-parent-proof='));const t=rows.length===1?rows[0].split('=')[1]:null;return typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t)&&rows[0]==='__Host-bsr-v2-parent-proof='+t?t:null;};
const match=(p,a)=>p&&a&&p.attemptId===a.id&&p.parentId===a.parentId&&p.studentId===a.studentId&&p.consentVersion===a.consentVersion;
const same=(a,b)=>a&&b&&['attemptId','parentId','studentId','consentVersion','expiresAt'].every(k=>a[k]===b[k]);
const codes=new Set(['FORBIDDEN','CONFLICT','POLICY_PENDING','PROVIDER_UNVERIFIED','RECONCILIATION_REQUIRED','UNAUTHENTICATED','INVALID_INPUT']);
const error=r=>fail(codes.has(r?.code??r?.error)?r.code??r.error:'RECONCILIATION_REQUIRED');
export function createRegistrationService({scope,store,clock=Date.now,resolveProofSnapshot,accounts,effects,approveAction,isAllowedCheckoutUrl,requireFencedAuthorities=false}){
 if(scope!=='isolated-local-test')throw Error('LOCAL_SCOPE_REQUIRED');
 if(requireFencedAuthorities&&(accounts?.supportsRegistrationFence?.(store)!==true||effects?.supportsRegistrationFence?.(store)!==true))throw Error('FENCED_AUTHORITIES_REQUIRED');
 function inspect(actor,id,snap){
  const now=clock(),s=snap.state,p=resolveProofSnapshot(actor,s,now);if(!Number.isSafeInteger(now)||!p||p.verified!==true||p.attemptId!==id||!['parentId','studentId','consentVersion'].every(k=>token(p[k]))||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<=now||!token(snap.version))return null;
  const attempts=s.attempts.filter(a=>a.id===id);if(attempts.length>1||(attempts.length===1&&!match(p,attempts[0])))return null;
  const a=attempts[0],rows=(s.providerEffects??[]).filter(e=>e.key==='checkout:'+id),payments=s.payments.filter(q=>q.attemptId===id);
  if(rows.length>1||payments.length>1||rows.some(e=>e.kind!=='checkout'||!['accepted','reserved'].includes(e.state)))return null;
  const e=rows[0],payment=payments[0];let state=a?.status??'not-started';if(!['not-started','awaiting-payment','paid','complete'].includes(state))return null;
  if(!a&&(e||payment))return null;
  if(a&&(!Number.isSafeInteger(a.amountMinor)||a.amountMinor<=0||a.currency!=='MYR'))return null;
  if(state==='paid'||state==='complete'){
   if(!payment||!e||e.state!=='accepted'||payment.studentId!==p.studentId||payment.amountMinor!==a.amountMinor||payment.currency!=='MYR'||!token(payment.id)||!token(payment.periodId))return null;
   const inbox=(s.paymentInbox??[]).filter(q=>q.eventKey===payment.evidenceRef&&q.paymentId===payment.id&&q.environment==='sandbox'&&q.state==='processed'&&q.operationId===e.operationId&&q.checkoutProviderRef===e.receipt?.providerRef);
   const period=s.periods.filter(q=>q.id===payment.periodId&&q.studentId===p.studentId&&q.status==='paid'&&q.paidPriceMinor===a.amountMinor&&q.currency==='MYR');
   if(inbox.length!==1||period.length!==1||(state==='complete'&&s.students.filter(q=>q.id===p.studentId&&q.parentId===p.parentId).length!==1))return null;
  }else if(payment)return null;
  const value={attemptId:id,status:state,consentVersion:p.consentVersion,amountMinor:a?.amountMinor??null,currency:'MYR',checkoutState:e?.state??'none'};
  return {p,a,e,value};
 }
 async function command(request,actor,action,input){
  const keys=action==='status'?['attemptId']:action==='complete'?['attemptId','expectedVersion','fullName','dob','nickname','pin']:['attemptId','expectedVersion'];
  if(!['status','begin','checkout/open','checkout/recover','checkout/reconcile','complete'].includes(action)||!exact(input,keys)||!token(input.attemptId)||(action!=='status'&&!token(input.expectedVersion)))return fail('INVALID_INPUT');
  if(action==='complete'&&(typeof input.fullName!=='string'||!input.fullName.trim()||input.fullName.length>160||typeof input.nickname!=='string'||!input.nickname.trim()||input.nickname.length>80||typeof input.dob!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(input.dob)||typeof input.pin!=='string'||!/^\d{6}$/.test(input.pin)))return fail('INVALID_INPUT');
  try{
   const initial=await store.read(),prior=inspect(actor,input.attemptId,initial);if(!prior)return fail('FORBIDDEN');
   const approved=(x,s,op)=>typeof approveAction==='function'&&approveAction({action:op,proof:structuredClone(x.p),attempt:structuredClone(x.a??null),state:structuredClone(s.state),now:clock()})===true;
   if(action==='status'){
    const live=await store.read(),fresh=inspect(actor,input.attemptId,live);if(live.version!==initial.version||!fresh||!same(prior.p,fresh.p))return fail('CONFLICT');
    return {ok:true,version:live.version,value:{...fresh.value,checkoutAllowed:fresh.value.status==='awaiting-payment'&&fresh.value.checkoutState==='none'&&approved(fresh,live,'checkout/open')}};
   }
   if(initial.version!==input.expectedVersion)return fail('CONFLICT');if(!approved(prior,initial,action))return fail('POLICY_PENDING');
   const id=input.attemptId;let result;
   const fence=createRegistrationFence({store,expectedVersion:input.expectedVersion,action,attemptId:id,actor,authorize:(state,version)=>{const fresh=inspect(actor,id,{state,version});return !!fresh&&same(prior.p,fresh.p)&&approved(fresh,{state,version},action);}});
   if(action==='begin'){result=await accounts.begin(actor,id,fence);}
   else if(action==='checkout/open'){if(prior.value.status!=='awaiting-payment'||prior.e)return fail('RECONCILIATION_REQUIRED');result=await effects.openCheckout(request,id,fence);}
   else if(action==='checkout/recover'){if(prior.value.status!=='awaiting-payment'||!prior.e)return fail('CONFLICT');result=await effects.reconcileCheckout(request,id,fence);}
   else if(action==='checkout/reconcile'){if(prior.value.status!=='awaiting-payment'||prior.e?.state!=='accepted')return fail('CONFLICT');result=await accounts.reconcile(id,fence);}
   else {if(prior.value.status!=='paid'||prior.a?.kind==='renewal')return fail('CONFLICT');const {expectedVersion,...details}=input;result=await accounts.complete(actor,details,fence);}
   if(result?.ok!==true)return error(result);
   const live=await (requireFencedAuthorities?registrationStore(store,fence,action,id,actor):store).read(),fresh=inspect(actor,id,live);if(!fresh||!same(prior.p,fresh.p)||!approved(fresh,live,action))return fail('RECONCILIATION_REQUIRED');
   if(action==='begin'&&fresh.value.status!=='awaiting-payment'||action==='checkout/reconcile'&&fresh.value.status!=='paid'||action==='complete'&&fresh.value.status!=='complete')return fail('RECONCILIATION_REQUIRED');
   const value={...fresh.value,checkoutAllowed:false};
   if(action==='checkout/open'||action==='checkout/recover'){
    const url=result.value?.checkoutUrl;if(fresh.value.status!=='awaiting-payment'||fresh.e?.state!=='accepted'||fresh.e.receipt?.checkoutUrl!==url||typeof url!=='string'||url.length>2048||typeof isAllowedCheckoutUrl!=='function'||isAllowedCheckoutUrl(url)!==true)return fail('RECONCILIATION_REQUIRED');value.checkoutUrl=url;
   }
   return {ok:true,version:live.version,value};
  }catch{return fail('RECONCILIATION_REQUIRED');}
 }
 return {command};
}
export function createRegistrationHttp({scope,origin,service,clock=Date.now,newId=randomUUID}){
 if(scope!=='isolated-local-test'||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('LOCAL_SCOPE_REQUIRED');
 return async request=>{
  const reply=(status,data)=>new Response(JSON.stringify({...data,requestId:newId(),serverNow:clock()}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  try{const u=new URL(request.url),prefix='/api/v2/parent/registration/';if(u.origin!==origin||u.search||!u.pathname.startsWith(prefix)||request.method!=='POST'||request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')!=='same-origin'||request.headers.get('x-stem-parent-auth')!=='1')return reply(403,fail('FORBIDDEN'));
   const actor=cookie(request);if(!actor)return reply(401,fail('UNAUTHENTICATED'));if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!request.body)return reply(400,fail('INVALID_INPUT'));
   const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0,input;try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>1024){await reader.cancel();return reply(400,fail('INVALID_INPUT'));}raw+=decoder.decode(r.value,{stream:true});}input=JSON.parse(raw+decoder.decode());}catch{return reply(400,fail('INVALID_INPUT'));}finally{reader.releaseLock();}
   const result=await service.command(request,actor,u.pathname.slice(prefix.length),input);return result.ok?reply(200,{...result,source:'fixture'}):reply(({FORBIDDEN:403,UNAUTHENTICATED:401,INVALID_INPUT:400,CONFLICT:409})[result.code]??503,result);
  }catch{return reply(503,fail('RECONCILIATION_REQUIRED'));}
 };
}
