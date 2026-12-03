import {createHmac,timingSafeEqual} from 'crypto';
import {nativeQaProfile,legacyQaProfile,qaKeysDistinct,namespaceAnchorId} from './wix-qa-namespace.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
import {LOCAL_REVIEW_ORIGIN} from './cloud-probe-protocol.js';
import {validAdminAssignments} from './native-admin-authority.js';
// Server-only QA capability. A caller must supply an independently verified runtime attestor.
const SITE='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
const BRANCH='integration/v2-cloud-backend';
const capabilities=new WeakMap();
export async function openWixQaRuntime({attestRuntime,getSecretValue,request,clock=Date.now,profile=legacyQaProfile}={}){
 if(typeof attestRuntime!=='function'||typeof getSecretValue!=='function'||typeof request!=='function'||typeof clock!=='function')throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 const proof=await attestRuntime();
 if(proof?.siteId!==SITE||proof?.branch!==BRANCH||proof?.scope!=='isolated-wix-preview'||proof?.production!==false)throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 if(profile!==legacyQaProfile&&profile!==nativeQaProfile)throw Error('WIX_QA_NAMESPACE_REQUIRED');
 let nativeKeyBinding;
 const apiKey=(await getSecretValue(profile.dataSecret))?.value;
 const shardKey=(await getSecretValue(profile.shardSecret))?.value;
 if(typeof apiKey!=='string'||!/^[!-~]+$/.test(apiKey)||typeof shardKey!=='string'||!/^[a-f0-9]{64}$/.test(shardKey))throw Error('WIX_QA_SECRETS_REQUIRED');
 if(profile===nativeQaProfile){
  const parent=(await getSecretValue(profile.parentSecret))?.value,student=(await getSecretValue(profile.studentSecret))?.value;
  const bridge=(await getSecretValue('V2_REVIEW_BRIDGE_KEY'))?.value;
  if(!qaKeysDistinct([shardKey,parent,student,bridge]))throw Error('NATIVE_QA_KEYS_REQUIRED');
  // Fixed, create-only namespace anchor must be initialized in an explicitly reviewed
  // bootstrap session. No implicit creation, migration, or acceptance of a different key set.
  const expected=namespaceBinding({shardKey,parent,student});nativeKeyBinding=expected;
  const r=await request('https://www.wixapis.com/wix-data/v2/items/'+namespaceAnchorId+'?dataCollectionId='+profile.collection+'&consistentRead=true',{method:'GET',headers:{Authorization:apiKey,'wix-site-id':SITE,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(r.status!==200)throw Error('NATIVE_QA_NAMESPACE_NOT_INITIALIZED');
  const item=(await r.json())?.dataItem,d=item?.data;
  if(item?.id!==namespaceAnchorId||item.dataCollectionId!==profile.collection||d?.schemaVersion!==1||d?.namespace!==profile.id||typeof d?.keyBinding!=='string'||!/^[a-f0-9]{64}$/.test(d.keyBinding)||!timingSafeEqual(Buffer.from(d.keyBinding,'hex'),Buffer.from(expected,'hex')))throw Error('NATIVE_QA_NAMESPACE_KEY_MISMATCH');
 }
 const cap=Object.freeze({});
 capabilities.set(cap,Object.freeze({apiKey,shardKey,request,clock,profile,nativeKeyBinding}));
 return cap;
}
export function requireQaRuntime(cap){
 const cfg=capabilities.get(cap);
 if(!cfg)throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 return cfg;
}
// Independent acceptance is deliberately read-only here. Only an explicitly
// approved release acceptance record, written outside the business runtime
// by the reviewed acceptance procedure, can enable the exact review release.
// Neither bootstrap nor a bridge signature can create this record.
export const businessApprovalId='qa-v2-native-business-approval-v1';
const liveAuthorities=new WeakMap();
const healthUrl='https://designerbestemread.wixstudio.com/my-site-1/_functions/v2CloudHealth';
const deny=()=>{throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')};
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)&&v!=='0'.repeat(64);
const approvedKeys=['kind','site','namespace','revision','origin','scope','approvedAt','expiresAt','evidenceDigest'];
const approvedPolicy=p=>p&&Object.getPrototypeOf(p)===Object.prototype&&Object.keys(p).every(k=>['timerPolicy','admins'].includes(k))&&(!Object.hasOwn(p,'timerPolicy')||['authorization','student-start'].includes(p.timerPolicy))&&(!Object.hasOwn(p,'admins')||validAdminAssignments(p.admins));
const freezePolicy=p=>Object.freeze({...p,...(p?.admins?{admins:Object.freeze(p.admins.map(a=>Object.freeze({...a,permissions:Object.freeze([...a.permissions])})))}:{})});
function approvedRecord(row,{revision,origin,now,keyBinding}){
 if(row?.schemaVersion!==1||row.namespace!==nativeQaProfile.id||row.keyBinding!==keyBinding||typeof row.stateVersion!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(row.stateVersion)||row.stateVersion==='absent'||typeof row.stateJson!=='string'||row.stateJson.length>2048)return null;
 const a=JSON.parse(row.stateJson);
 if(!exact(a,Object.hasOwn(a??{},'policy')?[...approvedKeys,'policy']:approvedKeys)||(Object.hasOwn(a??{},'policy')&&!approvedPolicy(a.policy))||a.kind!=='independently-accepted-business-review-v1'||a.site!==SITE||a.namespace!==nativeQaProfile.id||a.revision!==revision||a.origin!==origin||a.scope!=='isolated-wix-review'||!Number.isSafeInteger(a.approvedAt)||a.approvedAt<=0||a.approvedAt>now||!Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now||!hash(a.evidenceDigest))return null;
 return a;
}
// Fixed Velo server entrypoint supplies the real local read and configured
// bridge context. This is not an HTTP API or an acceptance-record writer.
export async function bindLiveBusinessAuthority({runtime,envelope,revision,origin,key,readNativeItem,keyBinding}={}){
 try{
  liveAuthorities.delete(runtime);
  const {profile,clock,apiKey,request,nativeKeyBinding}=requireQaRuntime(runtime);
  if(profile!==nativeQaProfile||origin!==LOCAL_REVIEW_ORIGIN||typeof readNativeItem!=='function'||!hash(keyBinding)||keyBinding!==nativeKeyBinding||!verifyNativeBusinessInvocation({key,envelope,revision,origin,now:clock()}))deny();
  const local=await readNativeItem(profile.collection,businessApprovalId);
  if(local?._id!==businessApprovalId)deny();
  const approval=approvedRecord(local,{revision,origin,now:clock(),keyBinding});
  if(!approval)deny();
  const remote=await request('https://www.wixapis.com/wix-data/v2/items/'+businessApprovalId+'?dataCollectionId='+profile.collection+'&consistentRead=true',{method:'GET',headers:{Authorization:apiKey,'wix-site-id':SITE,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(remote.status!==200||remote.redirected)deny();
  const item=(await remote.json())?.dataItem;
  if(item?.id!==businessApprovalId||item.dataCollectionId!==profile.collection||!approvedRecord(item.data,{revision,origin,now:clock(),keyBinding})||['schemaVersion','namespace','keyBinding','stateVersion','stateJson'].some(k=>item.data[k]!==local[k]))deny();
  // Read the fixed development site's actual published release independently
  // of the incoming invocation. Preview compilation alone cannot satisfy this.
  const response=await request(healthUrl,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(response.status!==200||response.redirected||!/no-store/i.test(response.headers?.get('cache-control')??''))deny();
  const health=await response.json();
  if(!exact(health,['site','revision','authority'])||health.site!==SITE||health.revision!==revision||health.authority!=='LIVE_AUTHORITY_NOT_ACCEPTED')deny();
  const now=clock(),expiresAt=Math.min(approval.expiresAt,envelope.at+30000,now+30000);
  if(expiresAt<=now||!verifyNativeBusinessInvocation({key,envelope,revision,origin,now}))deny();
  const value=Object.freeze({site:SITE,revision,origin,protectedReview:true,expiresAt,evidenceDigest:approval.evidenceDigest,requestSignature:envelope.signature,acceptanceExpiresAt:approval.expiresAt,policy:freezePolicy(approval.policy)});
  liveAuthorities.set(runtime,{value,clock});
  return value;
 }catch{deny()}
}
export function requireLiveAuthority(runtime){
 const record=liveAuthorities.get(runtime);
 if(!record||record.clock()>=record.value.expiresAt)deny();
 return record.value;
}

// Server-side bootstrap helper returns a non-secret keyed namespace binding, never any key.
export function namespaceBinding({shardKey,parent,student}){
 if(!qaKeysDistinct([shardKey,parent,student]))throw Error('NATIVE_QA_KEYS_REQUIRED');
 const commitment=(key,domain)=>createHmac('sha256',Buffer.from(key,'hex')).update(JSON.stringify([nativeQaProfile.id,domain])).digest('hex');
 return createHmac('sha256',Buffer.from(shardKey,'hex')).update(JSON.stringify([nativeQaProfile.id,commitment(parent,'parent'),commitment(student,'student')])).digest('hex');
}
