// Internal native student-session adapter. The signed request and genuine runtime
// must be admitted by the fixed Wix entrypoint before this module is called.
import {studentSessionCookie,clearStudentSessionCookie} from './native-business-response.js';
const name='__Host-bsr-v2-student=';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const version=v=>typeof v==='string'&&v!=='absent'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=(status,code)=>({status,result:{ok:false,code},setCookie:null});
export const studentSessionOperation=op=>op==='auth/sign-in'||op==='auth/sign-out';
export function nativeStudentInput(envelope){
 if(envelope?.method!=='POST'||!studentSessionOperation(envelope.operation))return null;
 const raw=envelope.sessionCookie;
 if(raw!==null&&!(typeof raw==='string'&&raw.startsWith(name)&&token(raw.slice(name.length))))return null;
 const actor=raw===null?null:raw.slice(name.length),body=envelope.payload?.body;
 if(envelope.operation==='auth/sign-out')return exact(body,[])?{actor}:null;
 if(!exact(body,['nickname','pin'])||typeof body.nickname!=='string'||body.nickname.length>160||typeof body.pin!=='string'||!/^\d{6}$/.test(body.pin))return null;
 const nickname=body.nickname.normalize('NFKC').trim().toLowerCase();
 if(!nickname||nickname.length>80||/[\u0000-\u001f\u007f]/.test(nickname))return null;
 return {actor,nickname,pin:body.pin};
}
export async function dispatchNativeStudentSession({envelope,accounts,clock=Date.now}={}){
 const input=nativeStudentInput(envelope);
 if(!input)return fail(400,'INVALID_INPUT');
 const principal=p=>p?.role==='student'&&version(p.id)&&version(p.version);
 const success=(status,version,setCookie)=>({status:200,result:{ok:true,value:{status},version,source:'native-wix'},setCookie});
 const failure=r=>r?.error==='UNAUTHENTICATED'?fail(401,'UNAUTHENTICATED'):r?.error==='CONFLICT'?fail(409,'CONFLICT'):fail(503,'RECONCILIATION_REQUIRED');
 try{
  if(envelope.operation==='auth/sign-out'){
   if(!input.actor)return fail(401,'UNAUTHENTICATED');
   const p=await accounts.resolve(input.actor);
   if(!principal(p))return fail(401,'UNAUTHENTICATED');
   const r=await accounts.signOut(input.actor);
   if(!r?.ok||await accounts.resolve(input.actor))return fail(503,'RECONCILIATION_REQUIRED');
   return success('signed-out',p.version,clearStudentSessionCookie());
  }
  const r=await accounts.signIn({nickname:input.nickname,pin:input.pin});
  if(!r?.ok)return failure(r);
  if(!token(r.token))return fail(503,'RECONCILIATION_REQUIRED');
  try{
   const p=await accounts.resolve(r.token);
   if(!principal(p))throw Error('UNCONFIRMED_SESSION');
   if(input.actor&&input.actor!==r.token){
    const revoked=await accounts.signOut(input.actor);
    if((!revoked?.ok&&revoked?.error!=='UNAUTHENTICATED')||await accounts.resolve(input.actor))throw Error('OLD_SESSION_UNCONFIRMED');
   }
   const fresh=await accounts.resolve(r.token),age=Math.floor((r.expiresAt-clock())/1000);
   if(!principal(fresh)||fresh.id!==p.id||fresh.version!==p.version||!Number.isSafeInteger(age)||age<1||age>3600)throw Error('UNCONFIRMED_SESSION');
   return success('signed-in',fresh.version,studentSessionCookie(r.token,age));
  }catch{try{await accounts.signOut(r.token)}catch{}return fail(503,'RECONCILIATION_REQUIRED')}
 }catch{return fail(503,'RECONCILIATION_REQUIRED')}
}
