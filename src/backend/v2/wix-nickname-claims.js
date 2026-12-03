// Server-only, create-once global nickname reservation. No account activation.
// All callers must resolve authenticated registration proof server-side.
// Never release a reservation on timeout or an uncertain family write.
import {createHmac,randomUUID} from 'crypto';
import {createWixRestTransport} from './wix-rest-transport.js';

import {requireQaRuntime} from './wix-qa-runtime.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const normalize=x=>{
 if(typeof x!=='string')throw Error('INVALID_NICKNAME');
 const n=x.normalize('NFKC').trim().toLowerCase();
 if(!n||n.length>80||/[\u0000-\u001f\u007f]/.test(n))throw Error('INVALID_NICKNAME');
 return n;
};

export function createPhase2NicknameClaims({runtime,resolveRegistration}={}){
 const {shardKey,clock,profile}=requireQaRuntime(runtime);
 const collection=profile.collection;
 if(typeof resolveRegistration!=='function')throw Error('PHASE2_CLAIM_CONFIGURATION_REQUIRED');
 const key=Buffer.from(shardKey,'hex');
 const digest=(domain,parts)=>createHmac('sha256',key).update(JSON.stringify([domain,...parts])).digest('hex');
 return Object.freeze({
  async reserve(userRequest){
   const context=await resolveRegistration(userRequest);
   if(!context||context.operation!=='complete-registration'||!['parentId','studentId','attemptId'].every(k=>token(context[k])))return {status:'denied'};
   let nickname;try{nickname=normalize(context.nickname)}catch{return {status:'denied'}}
   const tenantDigest=digest('global-nickname-v1',[nickname]);
   const ownerDigest=digest('nickname-owner-v1',[context.parentId,context.studentId,context.attemptId]);
   const recordId=profile.prefix+tenantDigest;
   const transport=createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest});
   const deadline=clock()+5000;
   const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify({kind:'nickname-claim-v1',ownerDigest})};
   let row;
   try{
    try{row=await transport.readStrong({collection,recordId,deadline})}
    catch(error){if(error?.message!=='WIX_NOT_FOUND')throw error;row=(await transport.initializeShard({collection,recordId,initial,deadline})).row}
    const claim=JSON.parse(row.stateJson);
    if(row.schemaVersion!==1||claim?.kind!=='nickname-claim-v1'||!/^[a-f0-9]{64}$/.test(claim.ownerDigest??''))return {status:'unconfirmed'};
    return claim.ownerDigest===ownerDigest?{status:'reserved',claimId:recordId}:{status:'conflict'};
   }catch{return {status:'unconfirmed'}}
  }
 });
}
