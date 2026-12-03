// Transport contract for P2.3. This module does not grant runtime authority or
// dispatch an operation. Wix must authorize the session and resource itself.
import {createHmac, randomBytes, timingSafeEqual} from 'crypto';
import {allowedRoute} from './cloud-business-wire.js';
import {validBridgeKey, site} from './cloud-probe-protocol.js';

const fields=['revision','origin','at','nonce','method','operation','requestId','payload','sessionCookie'];
const hex=(value,size)=>typeof value==='string'&&value.length===size&&/^[a-f0-9]+$/.test(value);
const exact=(value,names)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));
const token=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const originValid=value=>{
 try {const url=new URL(value);return url.origin===value&&url.protocol==='https:'&&url.hostname.endsWith('.vercel.app')&&!url.port&&!url.username&&!url.password;}
 catch {return false;}
};
const cookieValid=value=>value===null||typeof value==='string'&&value.length<=512&&/^(?:__Host-bsr-v2-student|__Host-bsr-v2-parent-proof)=[A-Za-z0-9_-]{43}$/.test(value);
function safeJson(value,depth=0){
 if(depth>12)return false;
 if(value===null||typeof value==='string'||typeof value==='boolean')return true;
 if(typeof value==='number')return Number.isFinite(value);
 if(Array.isArray(value))return value.length<=256&&value.every(item=>safeJson(item,depth+1));
 if(value===null||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length>256)return false;
 return Object.entries(value).every(([key,item])=>!['__proto__','constructor','prototype'].includes(key)&&safeJson(item,depth+1));
}
function payloadValid(value,method){
 if(!exact(value,method==='GET'?['query']:['body']))return false;
 const data=value.query??value.body;
 if(!safeJson(data)||Array.isArray(data)||data===null)return false;
 if(method==='GET'&&Object.values(data).some(item=>typeof item!=='string'||item.length>512))return false;
 try {return Buffer.byteLength(JSON.stringify(value),'utf8')<=16384;} catch {return false;}
}
function valid(value){
 return hex(value?.revision,40)&&originValid(value.origin)&&Number.isSafeInteger(value.at)&&value.at>0&&hex(value.nonce,64)&&allowedRoute(value.method,value.operation)&&token(value.requestId)&&payloadValid(value.payload,value.method)&&cookieValid(value.sessionCookie);
}
const mac=(key,envelope)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(['v2-native-business-invocation-v1',site,fields.map(name=>envelope[name])])).digest('hex');
export function createNativeBusinessInvocation({key,revision,origin,method,operation,requestId,payload,sessionCookie=null,now=Date.now(),nonce=randomBytes(32).toString('hex')}={}){
 const envelope={revision,origin,at:now,nonce,method,operation,requestId,payload,sessionCookie};
 if(!validBridgeKey(key)||!valid(envelope))throw Error('BUSINESS_INVOCATION_REQUIRED');
 return {...envelope,signature:mac(key,envelope)};
}
export function verifyNativeBusinessInvocation({key,envelope,revision,origin,now=Date.now()}={}){
 if(!validBridgeKey(key)||!exact(envelope,[...fields,'signature'])||!valid(envelope)||!hex(envelope.signature,64)||envelope.revision!==revision||envelope.origin!==origin||!Number.isSafeInteger(now)||Math.abs(now-envelope.at)>30000)return false;
 return timingSafeEqual(Buffer.from(envelope.signature,'hex'),Buffer.from(mac(key,envelope),'hex'));
}
