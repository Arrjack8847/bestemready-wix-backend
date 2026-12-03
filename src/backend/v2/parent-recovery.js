// Server-only adapters. No OTP issuance, route, policy default or provider activation.
import {randomUUID} from 'crypto';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const fail=error=>({ok:false,error});
// Reuse the existing V2 short-lived email-proof session and separately verified consent.
// Both lookups are trusted server dependencies; resolveConsent must use the supplied digest.
export function createParentProofResolver({scope,sessionAccess,crypto,resolveConsent,clock=Date.now}){
 if(scope!=='isolated-local-test')throw Error('LOCAL_SCOPE_REQUIRED');
 return async actor=>{
  try{
   if(typeof actor!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(actor)||typeof sessionAccess?.resolveIdentity!=='function'||typeof resolveConsent!=='function')return null;
   const identity=await sessionAccess.resolveIdentity(actor);if(identity?.accountType!=='student-email-proof-v2'||!token(identity.accountId))return null;
   const sessionDigest=crypto.sessionDigest(actor);if(!token(sessionDigest))return null;
   const consent=await resolveConsent({accountId:identity.accountId,sessionDigest});
   const now=clock();if(!consent||consent.accountId!==identity.accountId||consent.sessionDigest!==sessionDigest||consent.verified!==true||!['attemptId','parentId','studentId','consentVersion'].every(k=>token(consent[k]))||!stamp(now)||!stamp(consent.expiresAt)||consent.expiresAt<=now)return null;
   const fresh=await sessionAccess.resolveIdentity(actor);if(fresh?.accountType!==identity.accountType||fresh.accountId!==identity.accountId||clock()>=consent.expiresAt)return null;
   return {attemptId:consent.attemptId,parentId:consent.parentId,studentId:consent.studentId,consentVersion:consent.consentVersion,verified:true,expiresAt:consent.expiresAt};
  }catch{return null;}
 };
}
// Only an approved, server-owned, purpose-bound recovery proof can authorize a PIN change.
// This resolver MUST be synchronous and depend on the same authority snapshot for revocation/consumption.
export function createPinRecovery({store,crypto,clock=Date.now,resolveRecoverySnapshot,requestMutation}){
 return async function recover(actor,input){
  if(typeof resolveRecoverySnapshot!=='function')return fail('POLICY_PENDING');
  if(!input||Object.keys(input).length!==2||!token(input.proofId)||typeof input.pin!=='string'||!/^\d{6}$/.test(input.pin))return fail('INVALID_REQUEST');
  try{
   const readProof=(state,now)=>{const p=resolveRecoverySnapshot(actor,state,now);return p?.purpose==='pin-recovery'&&p.approved===true&&p.proofId===input.proofId&&['parentId','studentId','credentialVersion','policyVersion'].every(k=>token(p[k]))&&stamp(now)&&stamp(p.expiresAt)&&now<p.expiresAt?p:null;};
   const snap=await store.read(),proof=readProof(snap.state,clock());if(!proof)return fail('FORBIDDEN');
   const identity=p=>JSON.stringify([p.proofId,p.parentId,p.studentId,p.credentialVersion,p.policyVersion,p.expiresAt]);
   const permitted=state=>{const p=readProof(state,clock());return !!p&&identity(p)===identity(proof)&&state.students.filter(x=>x.id===p.studentId&&x.parentId===p.parentId&&x.credentialVersion===p.credentialVersion).length===1&&!(state.recoveryReceipts??[]).some(x=>x.proofId===p.proofId);};
   if(!permitted(snap.state))return fail('FORBIDDEN');
   const pinHash=await crypto.hashPin(proof.studentId,input.pin),version=randomUUID(),auditRef=randomUUID();
   const live=await store.read(),s=live.state;if(!permitted(s))return fail('FORBIDDEN');
   const student=s.students.find(x=>x.id===proof.studentId);student.pinHash=pinHash;student.credentialVersion=version;
   for(const session of s.sessions.filter(x=>x.studentId===proof.studentId))session.revoked=true;
   for(const grant of s.grants.filter(x=>x.studentId===proof.studentId&&['active','authorized'].includes(x.state))){grant.state='revoked';grant.deviceBinding=null;grant.version++;}
   s.recoveryReceipts??=[];s.recoveryReceipts.push({proofId:proof.proofId,studentId:proof.studentId,parentId:proof.parentId,policyVersion:proof.policyVersion,auditRef});
   s.audit.push({id:auditRef,actorId:proof.parentId,role:'parent',action:'pin-recovery',targetId:proof.studentId,at:clock(),version});
   s.outbox.push({key:'recovery:'+proof.proofId,kind:'account-recovered',recipientScope:'parent',parentId:proof.parentId,studentId:proof.studentId});
   const receiptVersion=randomUUID();
   const saved=requestMutation?await requestMutation({operation:'pin-recovery',args:[actor,input.proofId,input.pin],expectedVersion:live.version,state:s,receiptVersion,guard:permitted}):await store.compareAndSet(live.version,s,receiptVersion,permitted);
   return saved.status==='committed'?{ok:true}:fail(saved.status==='conflict'?'CONFLICT':'RECONCILIATION_REQUIRED');
  }catch{return fail('RECONCILIATION_REQUIRED');}
 };
}
