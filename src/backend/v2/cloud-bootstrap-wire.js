// Separate purpose from diagnostics and business route admission.
import {createHmac,randomBytes,timingSafeEqual} from 'crypto';
import {validBridgeKey,site} from './cloud-probe-protocol.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
const namespace=nativeQaProfile.id;
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const originOK=o=>{try{const u=new URL(o);return u.origin===o&&u.protocol==='https:'&&u.hostname.endsWith('.vercel.app')&&!u.port&&!u.username&&!u.password}catch{return false}};
const exact=(x,fields)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const mac=(key,purpose,v)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify([purpose,site,namespace,v])).digest('hex');
const equal=(a,b)=>hex(a,64)&&hex(b,64)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const fields=['revision','origin','at','nonce'];
const values=e=>fields.map(k=>e[k]);
const valid=e=>hex(e?.revision,40)&&originOK(e.origin)&&Number.isSafeInteger(e.at)&&e.at>0&&hex(e.nonce,64);
export function createBootstrapChallenge({key,revision,origin,now=Date.now(),nonce=randomBytes(32).toString('hex')}){
 const e={revision,origin,at:now,nonce};if(!validBridgeKey(key)||!valid(e))throw Error('BOOTSTRAP_CONFIGURATION_REQUIRED');
 return {...e,signature:mac(key,'v2-native-anchor-create-v1',values(e))};
}
export function verifyBootstrapChallenge({key,envelope,revision,origin,now=Date.now()}){
 return validBridgeKey(key)&&exact(envelope,[...fields,'signature'])&&valid(envelope)&&envelope.revision===revision&&envelope.origin===origin&&Math.abs(now-envelope.at)<=30000&&equal(envelope.signature,mac(key,'v2-native-anchor-create-v1',values(envelope)));
}
export function signBootstrapReceipt({key,envelope,state}){
 if(!['created','existing'].includes(state))throw Error('BOOTSTRAP_RECEIPT_REQUIRED');
 const result={site,namespace,revision:envelope.revision,origin:envelope.origin,nonce:envelope.nonce,state,authority:'LIVE_AUTHORITY_NOT_ACCEPTED'};
 return {...result,signature:mac(key,'v2-native-anchor-receipt-v1',[...values(envelope),state,result.authority])};
}
export function verifyBootstrapReceipt({key,envelope,result}){
 return validBridgeKey(key)&&exact(result,['site','namespace','revision','origin','nonce','state','authority','signature'])&&result.site===site&&result.namespace===namespace&&result.revision===envelope.revision&&result.origin===envelope.origin&&result.nonce===envelope.nonce&&['created','existing'].includes(result.state)&&result.authority==='LIVE_AUTHORITY_NOT_ACCEPTED'&&equal(result.signature,mac(key,'v2-native-anchor-receipt-v1',[...values(envelope),result.state,result.authority]));
}
