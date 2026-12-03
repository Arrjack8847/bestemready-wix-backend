// Internal QA composition. One request-bound CAS authority for account, parent, centre, learning.
// The caller must be the native server-owned policy root; this is deliberately not an HTTP endpoint.
import {randomUUID} from 'crypto';
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {createNativeStudentAuthCrypto} from './student-auth-crypto.js';
import {createNativeParentCrypto} from './secure-auth-transport.js';
import {createAdminSessionAuthority} from './native-admin-authority.js';
import {createSharedQaRequestStore} from './wix-shared-qa-store.js';
import {createPreviewSessionAccess} from './preview-otp.js';
import {createNativeParentConsentAuthority} from './parent-consent.js';
import {createAccountService} from './account-service.js';
import {createNativeCentreRuntime} from './centre-runtime.js';
import {createLearningService} from './v2-learning-ledger.js';
import * as contracts from './contracts.js';
import {createPhase2NicknameClaims} from './wix-nickname-claims.js';
import {createPhase2SettlementClaims} from './wix-settlement-claims.js';
import {createNativeSettlementReader} from './native-settlement-reader.js';
import {verifiedPaymentEvent} from './payment-inbox.js';
const validToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const required=(obj,names)=>{for(const name of names)if(typeof obj?.[name]!=='function')throw Error('NATIVE_POLICY_REQUIRED:'+name)};
function cookie(request){const rows=(request?.headers?.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-bsr-v2-student='));const v=rows.length===1?rows[0].slice('__Host-bsr-v2-student='.length):'';return validToken(v)?v:null;}
// Shared parent-session composition used by both the complete service root and
// the native OTP/session boundary. This is the same request-bound store and namespace.
export function prepareNativeSharedParentSessions({runtime,context,resolveAdmission,providers,policy={},storageMode}={}){
 const {clock,profile}=requireQaRuntime(runtime);
 storageMode??=profile.id==='legacy-fixture'?'paged-qa':'time-fenced-qa';
 required(providers?.parentCrypto,['sessionDigest']);
 const store=createSharedQaRequestStore({runtime,context,resolveAdmission,storageMode,resolveAuthorizationWindow:storageMode==='time-fenced-qa'?policy.resolveAuthorizationWindow:undefined});
 const consent=createNativeParentConsentAuthority({runtime,store,clock,crypto:providers.parentCrypto,selectApprovedConsent:policy.selectApprovedConsent});
 // Request and verification share the same persisted consent/session authority.
 const resolveOtp=profile.id==='legacy-fixture'?undefined:async(request,email,action)=>{
  if(typeof providers.otpFor!=='function')throw Error('NATIVE_OTP_PROVIDER_REQUIRED');
  return providers.otpFor(request,email,action,consent.otpStore);
 };
 const sessionAccess=profile.id==='legacy-fixture'?undefined:createPreviewSessionAccess({store:consent.otpStore,crypto:providers.parentCrypto,clock:{now:clock},accountType:'student-email-proof-v2'});
 return Object.freeze({store,consent,resolveOtp,sessionAccess});
}
export async function prepareNativeSharedServices({runtime,context,resolveAdmission,providers,policy,storageMode,getSecretValue}={}){
 const {clock,profile}=requireQaRuntime(runtime);
 storageMode??=profile.id==='legacy-fixture'?'paged-qa':'time-fenced-qa';
 required(policy,['selectApprovedConsent','resolvePeriod','resolveAdmin','initializeAcademic','resolveRecoverySnapshot','resolveDeviceSnapshot','resolveAdminSnapshot','resolveCentreAdminSnapshot','projectGrant','resolveVerifiedActivityEvidence','selectWaiter']);
 if(profile.id==='legacy-fixture')required(policy,['observePayment']);
 else if(typeof getSecretValue!=='function')throw Error('NATIVE_PROVIDER_SECRET_RESOLVER_REQUIRED');
 if(!['authorization','student-start'].includes(policy.timerPolicy))throw Error('NATIVE_POLICY_REQUIRED:timerPolicy');
 required(providers?.parentCrypto,['sessionDigest']);required(providers?.studentCrypto,['hashPin','verifyPin','sessionDigest','sessionToken','rateDigest']);
 const {store,consent,resolveOtp,sessionAccess}=prepareNativeSharedParentSessions({runtime,context,resolveAdmission,providers,policy,storageMode});
 const crypto=providers.studentCrypto,dummyCredential=await crypto.hashPin('dummy','000000');
 // A global claim is obtained only after freshly resolving the parent proof against the same authority.
 const claims=createPhase2NicknameClaims({runtime,resolveRegistration:async input=>{
  if(context.operation!=='complete-registration'||!Array.isArray(input?.operationArgs))return null;
  const [actor,attemptId,,,displayNickname]=input.operationArgs;
  const p=await consent.resolveParentProof(actor);
  if(!p||p.attemptId!==attemptId||p.parentId!==input.proof?.parentId||p.studentId!==input.proof?.studentId||p.consentVersion!==input.proof?.consentVersion||typeof displayNickname!=='string'||displayNickname.normalize('NFKC').trim().toLowerCase()!==input.nickname)return null;
  return {operation:'complete-registration',parentId:p.parentId,studentId:p.studentId,attemptId:p.attemptId,nickname:input.nickname};
 }});
 async function observePayment(attemptId){
  const snap=await store.read(),rows=snap.state.attempts.filter(x=>x.id===attemptId);if(rows.length!==1)return null;
  const observation=await policy.observePayment(attemptId);
  if(!verifiedPaymentEvent(snap.state,rows[0],observation))return null;
  if((await store.read()).version!==snap.version)return null;
  return observation;
 }
 const nativeReader=profile.id==='legacy-fixture'?undefined:createNativeSettlementReader({runtime,store,getSecretValue});
 const settlements=createPhase2SettlementClaims({runtime,resolveVerifiedSettlement:observePayment,nativeReader});
 const accounts=createAccountService({store,crypto,clock,newId:randomUUID,limits:policy.limits,dummyCredential,resolveParentProof:consent.resolveParentProof,resolveParentProofSnapshot:consent.resolveProofSnapshot,observePayment,observePaymentEvidence:nativeReader?nativeReader.observe:undefined,resolvePeriod:policy.resolvePeriod,resolveAdmin:policy.resolveAdmin,initializeAcademic:policy.initializeAcademic,resolveRecoverySnapshot:policy.resolveRecoverySnapshot,requireCheckoutReceipt:true,requireVerifiedPaymentEvent:true,requireNicknameClaim:true,reserveNickname:input=>claims.reserve(input),requireSettlementClaim:true,reserveSettlement:input=>settlements.reserve(input)});
 const {auth,centre,learning}=composeStudentCentre({runtime,store,accounts,crypto,clock,policy});
 return Object.freeze({store,consent,accounts,auth,centre,learning,resolveOtp,sessionAccess,authority:'LIVE_AUTHORITY_NOT_ACCEPTED'});
}

function composeStudentCentre({runtime,store,accounts,crypto,clock,policy}){
 const resolveSnapshot=(request,state,now)=>{
  const t=cookie(request);if(!t||!Number.isSafeInteger(now))return null;
  const digest=crypto.sessionDigest(t),sessions=state.sessions.filter(x=>x.digest===digest&&!x.revoked&&now<x.expiresAt);
  if(sessions.length!==1)return null;const session=sessions[0],students=state.students.filter(x=>x.id===session.studentId&&x.credentialVersion===session.credentialVersion);
  if(students.length!==1)return null;const student=students[0];
  const deviceId=policy.resolveDeviceSnapshot(request,state,now,{studentId:student.id,sessionDigest:digest});
  if(typeof deviceId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(deviceId))return null;
  return {principal:{role:'student',studentId:student.id,version:student.credentialVersion},deviceId};
 };
 const auth=Object.freeze({resolveSnapshot,async resolvePrincipal(request){const t=cookie(request),p=t&&await accounts.resolve(t);return p?{role:'student',studentId:p.id,version:p.version}:null;}});
 const centre=createNativeCentreRuntime({runtime,store,auth,clock,resolveAdminSnapshot:policy.resolveAdminSnapshot,resolveCentreAdminSnapshot:policy.resolveCentreAdminSnapshot,projectGrant:policy.projectGrant,resolveVerifiedActivityEvidence:policy.resolveVerifiedActivityEvidence,selectWaiter:policy.selectWaiter,timerPolicy:policy.timerPolicy,allowAdjustment:policy.allowAdjustment});
 const learning=createLearningService({authority:centre.authority,boundary:contracts.learningBoundary,isCommand:contracts.isCommand,principalScope:contracts.principalScope,draftCheckpointApproved:false});

 return Object.freeze({auth,centre,learning});
}
// Provisional QA authentication policy, unchanged from e95bf24.
export const nativeStudentLimits=Object.freeze({global:20,nickname:3,windowMs:60000,sessionMs:3600000});
// Student operations do not need the unrelated parent/payment/administrator
// providers. Reuse exactly the same aggregate, account and centre/learning cores.
// No fabricated admin, completion evidence or pending business-policy approval.
export async function prepareNativeStudentServices({runtime,context,resolveAdmission,resolveAuthorizationWindow,getSecretValue,includeAdmin=false}={}){
 const acceptance=requireLiveAuthority(runtime),{clock,profile,shardKey}=requireQaRuntime(runtime);
 const store=createSharedQaRequestStore({runtime,context,resolveAdmission,storageMode:'time-fenced-qa',resolveAuthorizationWindow});
 const crypto=createNativeStudentAuthCrypto({runtime,secret:(await getSecretValue(profile.studentSecret))?.value});
 const accounts=createAccountService({store,crypto,clock,newId:randomUUID,limits:nativeStudentLimits,dummyCredential:await crypto.hashPin('dummy','000000')});
 const projectGrant=ctx=>{
  const status=contracts.learningBoundary(ctx);
  if(!['active','authorized'].includes(status))return {status,grant:null};
  const {grant,membership,now}=ctx,endsAt=Math.min(grant.endsAt,membership.endAtExclusive);
  return Number.isSafeInteger(endsAt)&&endsAt>now?{status,grant:{id:grant.id,version:grant.version,startsAt:grant.startsAt,endsAt}}:{status:'expired',grant:null};
 };
 const admin=includeAdmin?createAdminSessionAuthority({store,parentCrypto:createNativeParentCrypto({runtime,secret:(await getSecretValue(profile.parentSecret))?.value}),shardKey,clock,assignments:acceptance.policy?.admins??[],acceptanceExpiresAt:acceptance.acceptanceExpiresAt}):null;
 const policy={
  timerPolicy:acceptance.policy?.timerPolicy??'pending',
  resolveDeviceSnapshot:(_request,_state,_now,{sessionDigest})=>crypto.rateDigest('native-session-device-v1',sessionDigest),
  projectGrant,
  // Explicit unmounted capabilities, not fake authorization or fixture defaults.
  resolveAdminSnapshot:admin?.resolveSnapshot??(()=>null),resolveCentreAdminSnapshot:admin?.resolveSnapshot??(()=>null),
  resolveVerifiedActivityEvidence:()=>null,selectWaiter:()=>null
 };
 return Object.freeze({store,accounts,admin,...composeStudentCentre({runtime,store,accounts,crypto,clock,policy})});
}
