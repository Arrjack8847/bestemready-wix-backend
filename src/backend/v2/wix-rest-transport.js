// Server-only, isolated V2 preview transport. No business-record or production access.
import {requireQaRuntime} from './wix-qa-runtime.js';
const SITE='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
const ROOT='https://www.wixapis.com/wix-data/v2/items';
export function createWixRestTransport({runtime,recordId,collectionName='V2ProviderAcceptance',tenantDigest}){
 const {apiKey:key,request,clock,profile}=requireQaRuntime(runtime);
 if(!/^qa-v2-[a-zA-Z0-9_-]{1,100}$/.test(recordId))throw Error('WIX_PREVIEW_CONFIGURATION_REQUIRED');
 const shard=collectionName===profile.collection;
 if(!(shard||(profile.id==='legacy-fixture'&&collectionName==='V2ProviderAcceptance'))||shard&&(!/^[a-f0-9]{64}$/.test(tenantDigest)||recordId!==profile.prefix+tenantDigest)||!shard&&tenantDigest!==undefined)throw Error('WIX_PREVIEW_CONFIGURATION_REQUIRED');
 function check(collection,id){if(collection!==collectionName||id!==recordId)throw Error('WIX_SCOPE_DENIED')}
 async function call(url,method,body,deadline,signal){
  const remaining=deadline-clock();
  if(!Number.isSafeInteger(remaining)||remaining<=0||signal?.aborted)throw Error('WIX_DEADLINE');
  const timeout=AbortSignal.timeout(Math.min(remaining,10000));
  return request(url,{method,headers:{Authorization:key,'wix-site-id':SITE,'Content-Type':'application/json',Accept:'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
 }
 async function data(response,collection,id){
  const row=(await response.json())?.dataItem;
  if(row?.id!==id||row?.dataCollectionId!==collection||!row.data||typeof row.data!=='object'||shard&&row.data.tenantDigest!==tenantDigest)throw Error('INVALID_WIX_RESPONSE');
  return row.data;
 }
 return Object.freeze({
 async readStrong({collection,recordId:id,deadline,signal}){
  check(collection,id);
  const r=await call(ROOT+'/'+encodeURIComponent(id)+'?dataCollectionId='+encodeURIComponent(collection)+'&consistentRead=true','GET',undefined,deadline,signal);
  if(r.status===404)throw Error('WIX_NOT_FOUND');
  if(!r.ok)throw Error('WIX_READ_FAILED');
  return data(r,collection,id);
 },
 async conditionalReplace({collection,recordId:id,expected,next,deadline,signal}){
  check(collection,id);
  if(typeof expected!=='string'||!expected||typeof next?.stateVersion!=='string'||next.stateVersion===expected||next.schemaVersion!==1||typeof next.stateJson!=='string'||shard&&next.tenantDigest!==tenantDigest)throw Error('INVALID_WIX_MUTATION');
  try{
   const r=await call(ROOT+'/'+encodeURIComponent(id),'PUT',{dataCollectionId:collection,dataItem:{id,data:next},condition:{filter:{stateVersion:{$eq:expected}}}},deadline,signal);
   if([409,412,428].includes(r.status)){const error=await r.json().catch(()=>null);if(error?.details?.applicationError?.code==='WDE0193')return {status:'conflict'};return {status:'unconfirmed'}}
   if(!r.ok)return {status:'unconfirmed'};
   const row=await data(r,collection,id);
   return row.stateVersion===next.stateVersion&&row.schemaVersion===next.schemaVersion&&row.stateJson===next.stateJson?{status:'committed',version:row.stateVersion}:{status:'unconfirmed'};
  }catch{return {status:'unconfirmed'}}
 },
 async initializeShard({collection,recordId:id,initial,deadline,signal}){
  check(collection,id);
  if(!shard||initial?.schemaVersion!==1||initial?.tenantDigest!==tenantDigest||typeof initial.stateVersion!=='string'||typeof initial.stateJson!=='string')throw Error('INVALID_SHARD_INITIALIZATION');
  const response=await call(ROOT,'POST',{dataCollectionId:collection,dataItem:{id,data:initial}},deadline,signal);
  if(!response.ok&&![409,412,428].includes(response.status))throw Error('WIX_SHARD_CREATE_UNCONFIRMED');
  const saved=await this.readStrong({collection,recordId:id,deadline,signal});
  if(saved.tenantDigest!==tenantDigest||saved.schemaVersion!==1||typeof saved.stateVersion!=='string'||typeof saved.stateJson!=='string')throw Error('WIX_SHARD_CREATE_UNCONFIRMED');
  return {status:response.ok?'created':'existing',row:saved};
 }
 });
}
