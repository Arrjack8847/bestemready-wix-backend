// Server-to-server response contract. The cookie value is a separate HTTP header,
// never part of the JSON envelope. P2.4 must verify before forwarding either.
import {createHash,createHmac,timingSafeEqual} from 'crypto';
import {site,validBridgeKey} from './cloud-probe-protocol.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
import {studentBusinessOperation,validStudentBusinessResult} from './native-student-business-schema.js';
import {adminBusinessOperation,validAdminResult} from './native-admin-business-schema.js';
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const keys=['site','revision','origin','nonce','method','operation','requestId','requestSignature','serverNow','status','result','cookieDigest'];
const failureStatus=Object.freeze({LIVE_AUTHORITY_NOT_ACCEPTED:503,EMAIL_QUOTA_CUTOVER_NOT_ACCEPTED:503,INVALID_INPUT:400,FORBIDDEN:403,UNAUTHENTICATED:401,RATE_LIMIT:429,POLICY_PENDING:503,PROVIDER_UNVERIFIED:503,RECONCILIATION_REQUIRED:503,CONFLICT:409,MEMBERSHIP_REQUIRED:403,GRANT_EXPIRED:403,LEVEL_LOCKED:403,CONTENT_UNAVAILABLE:503,UNAVAILABLE:503});
const cookieName='__Host-bsr-v2-parent-proof',studentName='__Host-bsr-v2-student';
const flags='; Path=/; Secure; HttpOnly; SameSite=Strict';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function parentProofCookie(value){if(!token(value))throw Error('INVALID_SESSION_COOKIE');return cookieName+'='+value+'; Max-Age=300'+flags;}
export const clearParentProofCookie=()=>cookieName+'=; Max-Age=0'+flags;
export function studentSessionCookie(value,age){if(!token(value)||!Number.isSafeInteger(age)||age<1||age>3600)throw Error('INVALID_SESSION_COOKIE');return studentName+'='+value+'; Max-Age='+age+flags;}
export const clearStudentSessionCookie=()=>studentName+'=; Max-Age=0'+flags;
function studentCookieValid(value){
 if(typeof value!=='string')return false;
 const m=/^__Host-bsr-v2-student=([A-Za-z0-9_-]{43}); Max-Age=([1-9]\d{0,3}); Path=\/; Secure; HttpOnly; SameSite=Strict$/.exec(value);
 return !!m&&Number(m[2])<=3600;
}
const cookieHash=value=>value===null?null:createHash('sha256').update(value).digest('hex');
function validResult(envelope,status,result,setCookie,now){
 if(result?.ok===false)return exact(result,['ok','code'])&&Object.hasOwn(failureStatus,result.code)&&status===failureStatus[result.code]&&setCookie===null;
 if(status!==200||!exact(result,['ok','value','version','source'])||result.ok!==true||result.source!=='native-wix'||typeof result.version!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(result.version)||result.version==='absent' )return false;
 if(adminBusinessOperation(envelope))return validAdminResult(envelope,result,setCookie);
 if(studentBusinessOperation(envelope.method,envelope.operation))return setCookie===null&&validStudentBusinessResult(envelope,result,now);
 if(!exact(result.value,['status'])||envelope.method!=='POST')return false;
 switch(envelope.operation){
  case 'auth/sign-in':return result.value.status==='signed-in'&&studentCookieValid(setCookie);
  case 'auth/sign-out':return result.value.status==='signed-out'&&setCookie===clearStudentSessionCookie();
  case 'parent/otp/request':return result.value.status==='CODE_SENT'&&setCookie===null;
  case 'parent/otp/verify':return result.value.status==='VERIFIED'&&typeof setCookie==='string'&&/^__Host-bsr-v2-parent-proof=[A-Za-z0-9_-]{43}; Max-Age=300; Path=\/; Secure; HttpOnly; SameSite=Strict$/.test(setCookie);
  case 'parent/status':return ['VERIFIED','NOT_VERIFIED'].includes(result.value.status)&&setCookie===null;
  case 'parent/logout':return result.value.status==='SIGNED_OUT'&&setCookie===clearParentProofCookie();
  default:return false;
 }
}
const mac=(key,value)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(['v2-native-business-response-v1',keys.map(k=>value[k])])).digest('hex');
export function signNativeBusinessResponse({key,envelope,status,result,setCookie=null,now=Date.now()}={}){
 if(!verifyNativeBusinessInvocation({key,envelope,revision:envelope?.revision,origin:envelope?.origin,now})||!validResult(envelope,status,result,setCookie,now))throw Error('INVALID_BUSINESS_RESPONSE');
 const value={site,revision:envelope.revision,origin:envelope.origin,nonce:envelope.nonce,method:envelope.method,operation:envelope.operation,requestId:envelope.requestId,requestSignature:envelope.signature,serverNow:now,status,result,cookieDigest:cookieHash(setCookie)};
 return {...value,signature:mac(key,value)};
}
export function verifyNativeBusinessResponse({key,envelope,response,status,setCookie=null,now=Date.now()}={}){
 try{
  if(!validBridgeKey(key)||!verifyNativeBusinessInvocation({key,envelope,revision:envelope?.revision,origin:envelope?.origin,now})||!exact(response,[...keys,'signature'])||response.site!==site||response.requestSignature!==envelope.signature||!Number.isSafeInteger(response.serverNow)||Math.abs(response.serverNow-envelope.at)>30000||Math.abs(now-response.serverNow)>30000||response.status!==status||!hex(response.signature,64)||['revision','origin','nonce','method','operation','requestId'].some(k=>response[k]!==envelope[k])||!validResult(envelope,status,response.result,setCookie,response.serverNow)||response.cookieDigest!==cookieHash(setCookie))return false;
  return timingSafeEqual(Buffer.from(response.signature,'hex'),Buffer.from(mac(key,response),'hex'));
 }catch{return false;}
}
