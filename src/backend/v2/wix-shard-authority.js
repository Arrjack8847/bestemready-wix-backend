// A separate, server-selected CMS record per private QA authority domain.
// Only operations proven to be local to one domain may be admitted here.
import {createHmac,randomUUID} from 'crypto';
import {createWixRestTransport} from './wix-rest-transport.js';
import {composeWixRequestBridge} from './wix-service-bridge.js';

import {requireQaRuntime} from './wix-qa-runtime.js';
const arrays=['attempts','students','periods','payments','outbox','rates','sessions','refunds','audit','bookings','strikes','commands','waitlist','offers','attendance','grants'];
const token=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);

export async function preparePhase2WixShardAuthority({runtime,tenantId,allowedOperations,authorize,resolveTrustedRequest}={}){
 const {shardKey,clock,profile}=requireQaRuntime(runtime);
 const collection=profile.collection;
 if(profile.id!=='legacy-fixture')throw Error('NATIVE_QA_SHARED_AUTHORITY_REQUIRED');
 if(!token(tenantId)||!Array.isArray(allowedOperations)||!allowedOperations.length||allowedOperations.some(x=>!token(x))||typeof authorize!=='function'||typeof resolveTrustedRequest!=='function')throw Error('PHASE2_SHARD_CONFIGURATION_REQUIRED');
 // No global capacity, payment, registration, or account-uniqueness mutation
 // is valid on a tenant-local record without a separate shared reservation.
 const forbidden=/booking|waitlist|capacity|payment|checkout|registration|membership|nickname|refund|global/i;
 if(allowedOperations.some(x=>forbidden.test(x)||x!=='academic-progress'))throw Error('CROSS_SHARD_OPERATION_DENIED');
 const operations=new Set(allowedOperations);
 const tenantDigest=createHmac('sha256',Buffer.from(shardKey,'hex')).update(tenantId).digest('hex');
 const recordId=profile.prefix+tenantDigest;
 const transport=createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest});
 const deadline=clock()+5000;
 try{await transport.readStrong({collection,recordId,deadline})}
 catch(error){
  if(error?.message!=='WIX_NOT_FOUND')throw error;
  const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify(Object.fromEntries(arrays.map(key=>[key,[]])))};
  await transport.initializeShard({collection,recordId,initial,deadline});
 }
 const scopedTransport={
  readStrong:params=>transport.readStrong(params),
  conditionalReplace:params=>transport.conditionalReplace({...params,next:{...params.next,tenantDigest}})
 };
 return composeWixRequestBridge({
  storageOptions:{transport:scopedTransport,scope:'isolated-wix-preview',collection,recordId,authorize:context=>operations.has(context.operation)&&authorize({...context,tenantId}),clock},
  resolveTrustedRequest:async request=>{
   const context=await resolveTrustedRequest(request);
   return context?.tenantId===tenantId&&operations.has(context.operation)?context:null;
  }
 });
}
