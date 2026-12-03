// Exact separate administrator route, cookie and projection contracts.
import {mapAdminAction} from './admin-centre.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const parent='__Host-bsr-v2-parent-proof=',admin='__Host-bsr-v2-admin=';
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=1000;
const modules=['bookings','sessions','assessments'];
export const adminDomainCommand=op=>['admin/command','admin/final-build/decide'].includes(op);
const sessions=['admin/auth/sign-in','admin/auth/sign-out','admin/auth/status'];
export const adminBusinessOperation=(e)=>e?.method==='POST'?(sessions.includes(e.operation)||adminDomainCommand(e.operation)):e?.method==='GET'&&(modules.some(m=>e.operation==='admin/module/'+m)||e.operation==='commands/status'&&adminDomainCommand(e.payload?.query?.operation));
export function nativeAdminInput(e){
 if(!adminBusinessOperation(e))return null;
 const prefix=e.operation==='admin/auth/sign-in'?parent:admin;
 if(typeof e.sessionCookie!=='string'||!e.sessionCookie.startsWith(prefix)||! /^[A-Za-z0-9_-]{43}$/.test(e.sessionCookie.slice(prefix.length)))return null;
 const actor=e.sessionCookie.slice(prefix.length);
 if(e.method==='GET'){
  const q=e.payload?.query;
  if(e.operation==='commands/status')return exact(q,['operation','requestId'])&&adminDomainCommand(q.operation)&&token(q.requestId)?{actor,query:q}:null;
  return exact(q,[])?{actor}:null;
 }
 const body=e.payload?.body;
 if(sessions.includes(e.operation))return exact(body,[])?{actor}:null;
 if(!exact(body,['requestId','expectedVersion','input'])||body.requestId!==e.requestId||!token(body.expectedVersion))return null;
 if(e.operation==='admin/command'){
  const mapped=mapAdminAction(body);return mapped?.ok===true?{actor,mapped}:null;
 }
 const i=body.input;
 return exact(i,['attemptId','decision','reason'])&&token(i.attemptId)&&['pass','fail'].includes(i.decision)&&typeof i.reason==='string'&&i.reason.trim()&&i.reason.length<=500?{actor,mapped:{operation:e.operation,command:body}}:null;
}
const flags='; Path=/; Secure; HttpOnly; SameSite=Strict';
export function adminSessionCookie(value,age){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value)||!Number.isSafeInteger(age)||age<1||age>900)throw Error('INVALID_ADMIN_COOKIE');
 return admin+value+'; Max-Age='+age+flags;
}
export const clearAdminSessionCookie=()=>admin+'; Max-Age=0'+flags;
function cookieValid(value){
 const m=typeof value==='string'&&/^__Host-bsr-v2-admin=([A-Za-z0-9_-]{43}); Max-Age=([1-9]\d{0,2}); Path=\/; Secure; HttpOnly; SameSite=Strict$/.exec(value);
 return !!m&&Number(m[2])<=900;
}
export function validAdminResult(e,result,setCookie){
 if(!adminBusinessOperation(e)||!token(result.version))return false;
 const v=result.value;
 if(sessions.includes(e.operation)){
  if(!exact(v,['status']))return false;
  if(e.operation==='admin/auth/sign-in')return v.status==='signed-in'&&cookieValid(setCookie);
  if(e.operation==='admin/auth/sign-out')return v.status==='signed-out'&&setCookie===clearAdminSessionCookie();
  return v.status==='signed-in'&&setCookie===null;
 }
 if(setCookie!==null)return false;
 if(adminDomainCommand(e.operation)||e.operation==='commands/status')return exact(v,['status','version','auditRef'])&&v.status==='committed'&&v.version===result.version&&token(v.auditRef);
 const module=e.operation.slice('admin/module/'.length),actions=module==='bookings'?['checkIn']:module==='sessions'?['extend','shorten','terminate']:['pass','fail'];
 return exact(v,['actorLabel','readable','rows','cursor'])&&text(v.actorLabel)&&Array.isArray(v.readable)&&v.readable.length===1&&v.readable[0]===module&&v.cursor===null&&Array.isArray(v.rows)&&v.rows.length<=100&&new Set(v.rows.map(x=>x.id)).size===v.rows.length&&v.rows.every(x=>exact(x,['id','version','title','detail','status','allowedActions'])&&token(x.id)&&token(x.version)&&text(x.title)&&text(x.detail)&&text(x.status)&&Array.isArray(x.allowedActions)&&new Set(x.allowedActions).size===x.allowedActions.length&&x.allowedActions.every(a=>actions.includes(a)));
}
