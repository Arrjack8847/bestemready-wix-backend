// Server-only signed route-admission protocol. It deliberately carries no user payload or session.
import {createHmac,randomBytes,timingSafeEqual} from 'crypto';
import {validBridgeKey,site} from './cloud-probe-protocol.js';
const GET=new Set(['student/dashboard','student/notification-preferences','booking/slots','learning/grant','learning/history','learning/resume','learning/quiz-review','learning/course-access','commands/status','admin/module/bookings','admin/module/sessions','admin/module/assessments']);
const POST=new Set(['auth/sign-in','auth/sign-out','student/notification-preferences','booking/create','booking/cancel','booking/waitlist/join','booking/waitlist/accept','learning/start','learning/checkpoint','quiz/begin','quiz/submit','final-build/begin','final-build/submit','admin/command','admin/final-build/decide','parent/context','parent/status','parent/otp/request','parent/otp/verify','parent/logout','parent/consent','parent/family/status','parent/recovery/status','parent/recovery/complete','parent/registration/status','parent/registration/begin','parent/registration/checkout/open','parent/registration/checkout/recover','parent/registration/checkout/reconcile','parent/registration/complete']);
export const allowedRoute=(method,operation)=>typeof operation==='string'&&(method==='GET'?GET.has(operation):method==='POST'?POST.has(operation):false);
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const originOK=o=>{try{const u=new URL(o);return u.origin===o&&u.protocol==='https:'&&u.hostname.endsWith('.vercel.app')&&!u.port&&!u.username&&!u.password}catch{return false}};
const exact=(x,k)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(n=>Object.hasOwn(x,n));
const mac=(key,domain,fields)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify([domain,site,fields])).digest('hex');
const eq=(a,b)=>hex(a,64)&&hex(b,64)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const fields=['revision','origin','at','nonce','method','operation'];
const values=x=>fields.map(k=>x[k]);
function valid(x){return hex(x?.revision,40)&&originOK(x.origin)&&Number.isSafeInteger(x.at)&&x.at>0&&hex(x.nonce,64)&&allowedRoute(x.method,x.operation)}
export function createRouteAdmission({key,revision,origin,method,operation,now=Date.now(),nonce=randomBytes(32).toString('hex')}){
 const envelope={revision,origin,at:now,nonce,method,operation};
 if(!validBridgeKey(key)||!valid(envelope))throw Error('ROUTE_ADMISSION_REQUIRED');
 return {...envelope,signature:mac(key,'v2-route-request-v1',values(envelope))};
}
export function verifyRouteAdmission({key,envelope,revision,origin,now=Date.now()}){
 return validBridgeKey(key)&&exact(envelope,[...fields,'signature'])&&valid(envelope)&&envelope.revision===revision&&envelope.origin===origin&&Number.isSafeInteger(now)&&Math.abs(now-envelope.at)<=30000&&eq(envelope.signature,mac(key,'v2-route-request-v1',values(envelope)));
}
export function signRouteHold({key,envelope}){
 const result={site,revision:envelope.revision,origin:envelope.origin,nonce:envelope.nonce,method:envelope.method,operation:envelope.operation,ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'};
 return {...result,signature:mac(key,'v2-route-response-v1',[...values(envelope),result.code])};
}
export function verifyRouteHold({key,envelope,result}){
 if(!validBridgeKey(key)||!exact(result,['site','revision','origin','nonce','method','operation','ok','code','signature'])||result.site!==site||result.ok!==false||result.code!=='LIVE_AUTHORITY_NOT_ACCEPTED'||['revision','origin','nonce','method','operation'].some(k=>result[k]!==envelope[k]))return false;
 return eq(result.signature,mac(key,'v2-route-response-v1',[...values(envelope),result.code]));
}
