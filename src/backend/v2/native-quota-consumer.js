// Native one-use quota permit consumer. No mail send or business route is mounted.
import {createHmac,timingSafeEqual,randomUUID} from 'crypto';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {createWixRestTransport} from './wix-rest-transport.js';
import {validPreviewEmail} from './secure-auth-transport.js';
import {validBridgeKey,site} from './cloud-probe-protocol.js';
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const mac=(key,p)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify(['v2-shared-email-quota-v1',site,p.revision,p.origin,p.challengeId,p.recipient,p.expiresAt])).digest('hex');
export function createNativeQuotaConsumer({runtime,revision,origin,getSecretValue,resolvePersistedChallenge}={}){
 const {profile,shardKey,clock}=requireQaRuntime(runtime);
 if(profile!==nativeQaProfile||!hex(revision,40)||typeof origin!=='string'||typeof getSecretValue!=='function'||typeof resolvePersistedChallenge!=='function')throw Error('NATIVE_QUOTA_CONSUMER_REQUIRED');
 const digest=(domain,x)=>createHmac('sha256',Buffer.from(shardKey,'hex')).update(JSON.stringify([domain,x])).digest('hex');
 return Object.freeze({async consume(p){
  try{
   const key=(await getSecretValue('V2_REVIEW_BRIDGE_KEY'))?.value;
   const now=clock();
   if(!validBridgeKey(key)||!p||Object.keys(p).length!==6||p.revision!==revision||p.origin!==origin||!hex(p.challengeId,32)||!validPreviewEmail(p.recipient)||!Number.isSafeInteger(p.expiresAt)||now>=p.expiresAt||p.expiresAt>now+30000||!hex(p.signature,64)||!timingSafeEqual(Buffer.from(p.signature,'hex'),Buffer.from(mac(key,p),'hex')))return false;
   const valid=async()=>{const c=await resolvePersistedChallenge({email:p.recipient,challengeId:p.challengeId});return c?.verified===true&&c.email===p.recipient&&c.challengeId===p.challengeId&&Number.isSafeInteger(c.expiresAt)&&c.expiresAt>=p.expiresAt&&clock()<p.expiresAt};
   if(!await valid())return false;
   // Key by challenge only, not signature or quota reservation: distinct permits cannot send twice.
   const tenantDigest=digest('native-otp-permit-challenge-v1',p.challengeId),recordId=profile.prefix+tenantDigest,collection=profile.collection;
   const transport=createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest});
   const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify({kind:'native-otp-permit-consumed-v1',binding:digest('native-otp-permit-binding-v1',[p.challengeId,p.recipient,p.revision,p.origin])})};
   const r=await transport.initializeShard({collection,recordId,initial,deadline:Math.min(clock()+5000,p.expiresAt)});
   // Existing, lost ACK, or changed challenge never grants another send. No delete or retry.
   return r.status==='created'&&r.row.stateVersion===initial.stateVersion&&r.row.stateJson===initial.stateJson&&await valid();
  }catch{return false}
 }});
}
