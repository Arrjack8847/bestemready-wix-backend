// Server-only diagnostic wire contract, shared verbatim with the protected review proxy.
import {createHmac,timingSafeEqual,randomBytes} from 'crypto';
export const site='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
export const route='v2RuntimeProbe';
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
export function validBridgeKey(key){return hex(key,64)&&new Set(Buffer.from(key,'hex')).size>=16;}
const mac=(key,domain,value)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify([domain,site,route,value])).digest('hex');
const same=(a,b)=>hex(a,64)&&hex(b,64)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
// Phase 2 permits only the exact loopback review origin in addition to historical protected preview origins. The configured secret must still match exactly.
export const LOCAL_REVIEW_ORIGIN='http://localhost:8000';
export const originOK=o=>{if(o===LOCAL_REVIEW_ORIGIN)return true;try{const u=new URL(o);return u.protocol==='https:'&&u.origin===o&&u.hostname.endsWith('.vercel.app')&&!u.port&&!u.username&&!u.password;}catch{return false}};
export function createProbe({key,revision,origin,now=Date.now(),nonce=randomBytes(32).toString('hex')}){
 if(!validBridgeKey(key)||!hex(revision,40)||!originOK(origin)||!hex(nonce,64)||!Number.isSafeInteger(now)||now<=0)throw Error('BRIDGE_CONFIGURATION_REQUIRED');
 const input=[revision,origin,now,nonce];
 return {revision,origin,at:now,nonce,signature:mac(key,'probe-request-v1',input)};
}
export function verifyProbe({key,probe,revision,origin,now=Date.now()}){
 if(!validBridgeKey(key)||!probe||Object.keys(probe).length!==5||!hex(revision,40)||probe.revision!==revision||!originOK(origin)||probe.origin!==origin||!Number.isSafeInteger(probe.at)||!Number.isSafeInteger(now)||Math.abs(now-probe.at)>30000||!hex(probe.nonce,64))return false;
 return same(probe.signature,mac(key,'probe-request-v1',[revision,origin,probe.at,probe.nonce]));
}
const flags=['wixData','shard','parentAuth','studentAuth','resend','hitpay','merchant'];
const validStatus=s=>s&&Object.keys(s).length===flags.length&&flags.every(k=>typeof s[k]==='boolean');
export function signProbeResult({key,probe,status}){
 if(!validBridgeKey(key)||!validStatus(status))throw Error('INVALID_PROBE_RESULT');
 const value={site,revision:probe.revision,origin:probe.origin,nonce:probe.nonce,authority:'LIVE_AUTHORITY_NOT_ACCEPTED',status:Object.fromEntries(flags.map(k=>[k,status[k]]))};
 return {...value,signature:mac(key,'probe-response-v1',value)};
}
export function verifyProbeResult({key,probe,result}){
 if(!validBridgeKey(key)||!result||Object.keys(result).length!==7||result.site!==site||result.revision!==probe.revision||result.origin!==probe.origin||result.nonce!==probe.nonce||result.authority!=='LIVE_AUTHORITY_NOT_ACCEPTED'||!validStatus(result.status))return false;
 const value={site,revision:result.revision,origin:result.origin,nonce:result.nonce,authority:result.authority,status:Object.fromEntries(flags.map(k=>[k,result.status[k]]))};
 return same(result.signature,mac(key,'probe-response-v1',value));
}
