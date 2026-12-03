import {createHmac,timingSafeEqual} from 'crypto';
import {nativeQaProfile,legacyQaProfile,qaKeysDistinct,namespaceAnchorId} from './wix-qa-namespace.js';
// Server-only QA capability. A caller must supply an independently verified runtime attestor.
const SITE='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
const BRANCH='integration/v2-cloud-backend';
const capabilities=new WeakMap();
export async function openWixQaRuntime({attestRuntime,getSecretValue,request,clock=Date.now,profile=legacyQaProfile}={}){
 if(typeof attestRuntime!=='function'||typeof getSecretValue!=='function'||typeof request!=='function'||typeof clock!=='function')throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 const proof=await attestRuntime();
 if(proof?.siteId!==SITE||proof?.branch!==BRANCH||proof?.scope!=='isolated-wix-preview'||proof?.production!==false)throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 if(profile!==legacyQaProfile&&profile!==nativeQaProfile)throw Error('WIX_QA_NAMESPACE_REQUIRED');
 const apiKey=(await getSecretValue(profile.dataSecret))?.value;
 const shardKey=(await getSecretValue(profile.shardSecret))?.value;
 if(typeof apiKey!=='string'||!/^[!-~]+$/.test(apiKey)||typeof shardKey!=='string'||!/^[a-f0-9]{64}$/.test(shardKey))throw Error('WIX_QA_SECRETS_REQUIRED');
 if(profile===nativeQaProfile){
  const parent=(await getSecretValue(profile.parentSecret))?.value,student=(await getSecretValue(profile.studentSecret))?.value;
  const bridge=(await getSecretValue('V2_REVIEW_BRIDGE_KEY'))?.value;
  if(!qaKeysDistinct([shardKey,parent,student,bridge]))throw Error('NATIVE_QA_KEYS_REQUIRED');
  // Fixed, create-only namespace anchor must be initialized in an explicitly reviewed
  // bootstrap session. No implicit creation, migration, or acceptance of a different key set.
  const expected=namespaceBinding({shardKey,parent,student});
  const r=await request('https://www.wixapis.com/wix-data/v2/items/'+namespaceAnchorId+'?dataCollectionId='+profile.collection+'&consistentRead=true',{method:'GET',headers:{Authorization:apiKey,'wix-site-id':SITE,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(r.status!==200)throw Error('NATIVE_QA_NAMESPACE_NOT_INITIALIZED');
  const item=(await r.json())?.dataItem,d=item?.data;
  if(item?.id!==namespaceAnchorId||item.dataCollectionId!==profile.collection||d?.schemaVersion!==1||d?.namespace!==profile.id||typeof d?.keyBinding!=='string'||!/^[a-f0-9]{64}$/.test(d.keyBinding)||!timingSafeEqual(Buffer.from(d.keyBinding,'hex'),Buffer.from(expected,'hex')))throw Error('NATIVE_QA_NAMESPACE_KEY_MISMATCH');
 }
 const cap=Object.freeze({});
 capabilities.set(cap,Object.freeze({apiKey,shardKey,request,clock,profile}));
 return cap;
}
export function requireQaRuntime(cap){
 const cfg=capabilities.get(cap);
 if(!cfg)throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 return cfg;
}
// No live authority capability or HTTP endpoint is issued by this module.
export function requireLiveAuthority(){throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}

// Server-side bootstrap helper returns a non-secret keyed namespace binding, never any key.
export function namespaceBinding({shardKey,parent,student}){
 if(!qaKeysDistinct([shardKey,parent,student]))throw Error('NATIVE_QA_KEYS_REQUIRED');
 const commitment=(key,domain)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify([nativeQaProfile.id,domain])).digest('hex');
 return createHmac('sha256',Buffer.from(shardKey,'hex')).update(JSON.stringify([nativeQaProfile.id,commitment(parent,'parent'),commitment(student,'student')])).digest('hex');
}
