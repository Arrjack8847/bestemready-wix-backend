// Server-only, short-lived OTP handoff. The browser never receives this object.
import {createHmac,timingSafeEqual} from 'crypto';
import {validBridgeKey,site} from './cloud-probe-protocol.js';
import {validPreviewEmail} from './secure-auth-transport.js';
const fields=['revision','origin','email','challengeId','expiresAt','sealed'];
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const originOK=o=>{try{const u=new URL(o);return u.origin===o&&u.protocol==='https:'&&u.hostname.endsWith('.vercel.app')&&!u.username&&!u.password&&!u.port}catch{return false}};
const mac=(key,t)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(['v2-otp-handoff-v1',site,...fields.map(k=>t[k])])).digest('hex');
const valid=t=>hex(t?.revision,40)&&originOK(t.origin)&&validPreviewEmail(t.email)&&hex(t.challengeId,32)&&Number.isSafeInteger(t.expiresAt)&&hex(t.sealed,68);
export function signOtpHandoff(key,t){if(!validBridgeKey(key)||!valid(t)||Object.keys(t).length!==fields.length)throw Error('OTP_HANDOFF_INVALID');return {...t,signature:mac(key,t)}}
export function verifyOtpHandoff({key,ticket,revision,origin,email,now=Date.now()}){
 return validBridgeKey(key)&&valid(ticket)&&Object.keys(ticket).length===fields.length+1&&fields.every(k=>Object.hasOwn(ticket,k))&&ticket.revision===revision&&ticket.origin===origin&&ticket.email===email&&Number.isSafeInteger(now)&&ticket.expiresAt>now&&ticket.expiresAt<=now+30000&&hex(ticket.signature,64)&&timingSafeEqual(Buffer.from(ticket.signature,'hex'),Buffer.from(mac(key,ticket),'hex'));
}
