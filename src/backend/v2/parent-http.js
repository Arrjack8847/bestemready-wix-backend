// Isolated V2 parent HTTP composition. The master owns route admission and approved recipient selection.
import {randomUUID} from 'crypto';
const name='__Host-bsr-v2-parent-proof';
const flags='; Path=/; Secure; HttpOnly; SameSite=Strict';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const secret=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const email=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x===x.trim().toLowerCase();
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const get=r=>{const a=(r.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));return a.length===1&&secret(a[0].slice(name.length+1))?a[0].slice(name.length+1):null;};
const cookie=(v,age)=>name+'='+v+'; Max-Age='+age+flags;
const fail=code=>({ok:false,code});
const failures=new Set(['UNAUTHENTICATED','FORBIDDEN','INVALID_INPUT','CONFLICT','POLICY_PENDING','PROVIDER_UNVERIFIED','RECONCILIATION_REQUIRED']);
async function body(request){
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!request.body)throw Error('INVALID_INPUT');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let n=0,raw='';
 try{for(;;){const r=await reader.read();if(r.done)break;n+=r.value.byteLength;if(n>1024){await reader.cancel();throw Error('INVALID_INPUT');}raw+=decoder.decode(r.value,{stream:true});}return JSON.parse(raw+decoder.decode());}finally{reader.releaseLock();}
}
export function createParentV2Http({scope,origin,clock=Date.now,store,sessionAccess,consent,accounts,resolveOtp,authorizeRecoveryView,resolveParentContext,newId=randomUUID}){
 if(scope!=='isolated-local-test'||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('LOCAL_SCOPE_REQUIRED');
 return async function handle(request){
  const reply=(status,data,setCookie)=>{const h=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});if(setCookie)h.set('Set-Cookie',setCookie);return new Response(JSON.stringify({...data,requestId:newId(),serverNow:clock()}),{status,headers:h});};
  const reject=code=>reply(({UNAUTHENTICATED:401,FORBIDDEN:403,INVALID_INPUT:400,CONFLICT:409,RATE_LIMIT:429})[code]??503,fail(code));
  const success=(value,version,setCookie)=>reply(200,{ok:true,value,version,source:'fixture'},setCookie);
  try{
   const u=new URL(request.url),prefix='/api/v2/parent/';
   if(u.origin!==origin||u.search||!u.pathname.startsWith(prefix)||request.method!=='POST'||request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')!=='same-origin'||request.headers.get('x-stem-parent-auth')!=='1')return reject('FORBIDDEN');
   const action=u.pathname.slice(prefix.length);if(!['otp/request','otp/verify','status','logout','context','consent','family/status','recovery/status','recovery/complete'].includes(action))return reply(404,fail('UNAVAILABLE'));
   let input;try{input=await body(request);}catch{return reject('INVALID_INPUT');}
   const actor=get(request);
   const readIdentity=async t=>{const p=t&&await sessionAccess.resolveIdentity(t);return p?.accountType==='student-email-proof-v2'&&/^[a-f0-9]{64}$/.test(p.accountId)?p:null;};
   const finish=async(value,setCookie)=>{const snap=await store.read();return token(snap.version)?success(value,snap.version,setCookie):reject('UNAVAILABLE');};
   if(action==='otp/request'||action==='otp/verify'){
    const verify=action==='otp/verify';if(!exact(input,verify?['email','code']:['email'])||!email(input.email)||(verify&&!(typeof input.code==='string'&&/^\d{6}$/.test(input.code))))return reject('INVALID_INPUT');
    // Trusted selector must use approved recipient, budget and existing preview OTP factory; no mailer default.
    const otp=typeof resolveOtp==='function'?await resolveOtp(request,input.email,action):null;if(!otp)return reject('POLICY_PENDING');
    if(!verify){const r=await otp.requestCode();return r?.ok===true&&r.status==='CODE_SENT'?await finish({status:'CODE_SENT'}):reject(['LOCKED','COOLDOWN','HOURLY_LIMIT'].includes(r?.status)?'RATE_LIMIT':'PROVIDER_UNVERIFIED');}
    const r=await otp.verifyCode(input.code);if(r?.ok!==true)return reject(r?.status==='LOCKED'?'RATE_LIMIT':'INVALID_INPUT');
    if(!secret(r.token))return reject('RECONCILIATION_REQUIRED');
    try{if(!await readIdentity(r.token))throw Error('UNCONFIRMED');if(actor&&actor!==r.token){await sessionAccess.logout(actor);if(await readIdentity(actor))throw Error('OLD_SESSION_LIVE');}return await finish({status:'VERIFIED'},cookie(r.token,300));}catch{try{await sessionAccess.logout(r.token);}catch{}return reject('RECONCILIATION_REQUIRED');}
   }
   if(action==='status'||action==='logout'){
    if(!exact(input,[]))return reject('INVALID_INPUT');
    if(action==='logout'){if(actor){await sessionAccess.logout(actor);if(await readIdentity(actor))return reject('RECONCILIATION_REQUIRED');}return await finish({status:'SIGNED_OUT'},cookie('',0));}
    return await finish({status:await readIdentity(actor)?'VERIFIED':'NOT_VERIFIED'});
   }
   const identity=await readIdentity(actor);if(!identity)return reject('UNAUTHENTICATED');
   if(action==='context'){
    if(!exact(input,[])||typeof resolveParentContext!=='function')return reject('POLICY_PENDING');
    const snap=await store.read(),context=await resolveParentContext({actor,identity,state:snap.state,now:clock()});
    const recorded=consent.resolveProofSnapshot(actor,snap.state,clock());
    if(!exact(context,['attemptId','consentVersion','consentNotice','recoveryProofId','consentRecorded'])||!token(context.attemptId)||!token(context.consentVersion)||typeof context.consentNotice!=='string'||!context.consentNotice.trim()||context.consentNotice.length>4000||typeof context.consentRecorded!=='boolean'||context.consentRecorded!==!!recorded||(recorded&&(recorded.attemptId!==context.attemptId||recorded.consentVersion!==context.consentVersion))||!(context.recoveryProofId===null||recorded&&token(context.recoveryProofId)))return reject('POLICY_PENDING');
    const fresh=await readIdentity(actor),latest=await store.read();
    if(!fresh||fresh.accountId!==identity.accountId||latest.version!==snap.version)return reject('CONFLICT');
    return success(context,snap.version);
   }
   if(action==='consent'){
    if(!exact(input,['attemptId','consentVersion','accepted'])||!token(input.attemptId)||!token(input.consentVersion)||input.accepted!==true)return reject('INVALID_INPUT');
    const r=await consent.recordConsent(actor,input);if(r?.ok!==true)return reject(failures.has(r?.code)?r.code:'RECONCILIATION_REQUIRED');
    const snap=await store.read(),proof=consent.resolveProofSnapshot(actor,snap.state,clock());if(!proof||proof.attemptId!==input.attemptId||proof.consentVersion!==input.consentVersion||!token(snap.version))return reject('RECONCILIATION_REQUIRED');
    return success({status:'CONSENT_RECORDED',attemptId:proof.attemptId,consentVersion:proof.consentVersion},snap.version);
   }
   if(action==='family/status'){
    if(!exact(input,[]))return reject('INVALID_INPUT');
    const roster=await accounts.listAuthorizedStudents(actor);
    if(roster?.ok!==true||!Array.isArray(roster.students))return reject(roster?.error==='FORBIDDEN'?'FORBIDDEN':'POLICY_PENDING');
    const snap=await store.read(),fresh=await readIdentity(actor);
    const proof=consent.resolveProofSnapshot(actor,snap.state,clock());
    if(!fresh||fresh.accountId!==identity.accountId||!proof||proof.verified!==true)return reject('RECONCILIATION_REQUIRED');
    return success({status:'FAMILY_READY',students:roster.students},snap.version);
   }
   if(action==='recovery/complete'){
    if(!exact(input,['proofId','pin'])||!token(input.proofId)||typeof input.pin!=='string'||!/^\d{6}$/.test(input.pin))return reject('INVALID_INPUT');
    const r=await accounts.recover(actor,input);return r?.ok===true?await finish({status:'RECOVERY_COMMITTED'}):reject(failures.has(r?.error)?r.error:'RECONCILIATION_REQUIRED');
   }
   if(!exact(input,['proofId'])||!token(input.proofId))return reject('INVALID_INPUT');
   if(typeof authorizeRecoveryView!=='function')return reject('POLICY_PENDING');
   const snap=await store.read(),now=clock(),view=authorizeRecoveryView(actor,snap.state,now,input.proofId);
   if(!exact(view,['proofId','state','expiresAt'])||view.proofId!==input.proofId||!['ready','pending','consumed','expired','review'].includes(view.state)||!Number.isSafeInteger(view.expiresAt)||view.expiresAt<=0||(view.state==='ready'&&view.expiresAt<=now))return reject('FORBIDDEN');
   const live=await store.read(),fresh=await readIdentity(actor),at=clock();if(!fresh||fresh.accountId!==identity.accountId||live.version!==snap.version||JSON.stringify(authorizeRecoveryView(actor,live.state,at,input.proofId))!==JSON.stringify(view)||(view.state==='ready'&&view.expiresAt<=at))return reject('CONFLICT');
   return success(view,live.version);
  }catch{return reject('RECONCILIATION_REQUIRED');}
 };
}
