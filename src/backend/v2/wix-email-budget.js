// Reuse the reviewed recipient and global quota rules, with isolated, durable V2 shards.
// The prior J1 budget collection is never mutated. A failed or unknown CAS never permits delivery.
import {createHmac,randomUUID} from 'crypto';
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {createWixRestTransport} from './wix-rest-transport.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {reserveIntegratedEmail} from './preview-email-budget.js';
import {validPreviewEmail} from './secure-auth-transport.js';
// One shared hold; no caller flag or independent permit can open it.
export function requireNativeEmailCutover(){throw Error('EMAIL_QUOTA_CUTOVER_NOT_ACCEPTED')}
export function createWixEmailBudget({runtime}={}){
 const {shardKey,clock,profile}=requireQaRuntime(runtime);
 const collection=profile.collection;
 const key=Buffer.from(shardKey,'hex');
 const digest=(domain,parts)=>createHmac('sha256',key).update(JSON.stringify([domain,...parts])).digest('hex');
 const sourceCollection='SandboxBillingState';
 function target(c,id){
  if(c!==sourceCollection||!(id==='qa-j1-open-email-budget-v1'||/^qa-j12-email-[a-f0-9]{64}$/.test(id)))throw Error('EMAIL_BUDGET_SCOPE_DENIED');
  const tenantDigest=digest('v2-email-budget-shard-v1',[id]),recordId=profile.prefix+tenantDigest;
  return {recordId,tenantDigest,transport:createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest})};
 }
 function encode(t,next){
  if(next?.environment!=='sandbox-qa'||typeof next.stateJson!=='string'||Buffer.byteLength(next.stateJson)>2048||typeof next.stateVersion!=='string'||!next.stateVersion)throw Error('INVALID_EMAIL_BUDGET');
  return {schemaVersion:1,tenantDigest:t.tenantDigest,stateVersion:next.stateVersion,stateJson:JSON.stringify({kind:'v2-email-budget-v1',budget:next})};
 }
 function decode(t,row){
  const state=JSON.parse(row.stateJson);
  if(row.schemaVersion!==1||row.tenantDigest!==t.tenantDigest||state?.kind!=='v2-email-budget-v1'||state.budget?.environment!=='sandbox-qa'||state.budget?.stateVersion!==row.stateVersion)throw Error('INVALID_EMAIL_BUDGET');
  return state.budget;
 }
 const store={
  async get(c,id){const t=target(c,id);try{return decode(t,await t.transport.readStrong({collection,recordId:t.recordId,deadline:clock()+5000}));}catch(e){if(e.message==='WIX_NOT_FOUND')return null;throw e;}},
  async insert(c,id,next){const t=target(c,id),initial=encode(t,next),r=await t.transport.initializeShard({collection,recordId:t.recordId,initial,deadline:clock()+5000});const saved=decode(t,r.row);if(r.status==='existing')return false;if(r.status==='created'&&saved.stateVersion===next.stateVersion&&saved.stateJson===next.stateJson)return true;throw Error('EMAIL_BUDGET_WRITE_UNCONFIRMED');},
  async replaceIfVersion(c,id,expected,next){const t=target(c,id),r=await t.transport.conditionalReplace({collection,recordId:t.recordId,expected,next:encode(t,next),deadline:clock()+5000});if(r.status==='conflict')return false;if(r.status==='committed'&&r.version===next.stateVersion)return true;throw Error('EMAIL_BUDGET_WRITE_UNCONFIRMED');}
 };
 const crypto={newVersion:randomUUID,identityDigest:(purpose,email)=>digest('v2-email-recipient-v1',[purpose,email])};
 // Native cutover is intentionally unavailable until existing sender access and counter
 // continuity are evidenced. Do not replace this with an environment flag or caller assertion.
 async function nativeEligibility(email){
  if(profile!==nativeQaProfile||!validPreviewEmail(email))return false;
  try{
   requireLiveAuthority(runtime);requireNativeEmailCutover();
   // A read-only check uses the exact reviewed quota predicates. It grants no
   // reservation; the subsequent durable CAS still decides under concurrency.
   const readOnly={get:store.get,async insert(){return true},async replaceIfVersion(){return true}};
   return await reserveIntegratedEmail({store:readOnly,crypto,clock:{now:clock},email})===null;
  }catch{return false}
 }
 return Object.freeze({eligible:nativeEligibility,async reserveChallenge(email,challengeId){
  if(profile!==nativeQaProfile||!validPreviewEmail(email)||typeof challengeId!=='string'||! /^[a-f0-9]{32}$/.test(challengeId))return false;
  try{
   requireLiveAuthority(runtime);requireNativeEmailCutover();
   // Use the historical one-use claim namespace so earlier handoffs cannot be replayed.
   const tenantDigest=createHmac('sha256',key).update(JSON.stringify(['native-otp-permit-challenge-v1',challengeId])).digest('hex');
   const recordId=profile.prefix+tenantDigest,transport=createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest});
   const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify({kind:'native-wix-otp-reserved-v1',binding:digest('native-wix-otp-binding-v1',[challengeId,email])})};
   const result=await transport.initializeShard({collection,recordId,initial,deadline:clock()+5000});
   if(result.status!=='created'||result.row.stateVersion!==initial.stateVersion||result.row.stateJson!==initial.stateJson)return false;
   // No rollback after denied or uncertain operations: a consumed claim cannot send again.
   return await reserveIntegratedEmail({store,crypto,clock:{now:clock},email})===null;
  }catch{return false}
 },async reserve(email){
  if(profile.id!=='legacy-fixture'||!validPreviewEmail(email))return false;
  try{return await reserveIntegratedEmail({store,crypto,clock:{now:clock},email})===null;}catch{return false;}
 }});
}
