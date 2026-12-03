import {requireSharedQaStore} from './wix-shared-qa-store.js';
// Server-only persistence for the existing preview OTP engine, in the shared authority.
import {randomUUID} from 'crypto';
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const epoch=x=>Date.parse(typeof x==='string'?x:x?.$date);
const fail=code=>({ok:false,code});
const names={AuthenticationChallenges:['parentOtpChallenges','identityKey'],AuthSessions:['parentEmailSessions','sessionDigest']};
export function createParentConsentAuthority(options){
 if(options?.scope!=='isolated-local-test')throw Error('LOCAL_SCOPE_REQUIRED');
 return createParentConsentCore(options);
}
export function createNativeParentConsentAuthority({runtime,store,...options}){
 requireSharedQaStore(runtime,store);
 return createParentConsentCore({...options,store});
}
function createParentConsentCore({store,crypto,clock=Date.now,selectApprovedConsent}){
 if(typeof crypto?.sessionDigest!=='function')throw Error('PARENT_CRYPTO_REQUIRED');
 function locate(s,collection,id){if(!Object.hasOwn(names,collection)||!digest(id))throw Error('INVALID_OTP_RECORD');const [key,field]=names[collection],rows=s[key]??[],hits=rows.filter(x=>x[field]===id);if(hits.length>1)throw Error('AMBIGUOUS_OTP_RECORD');return {key,field,row:hits[0]};}
 async function replace(collection,id,expected,next){
  for(let n=0;n<8;n++){
   const snap=await store.read(),s=snap.state,{key,field,row}=locate(s,collection,id);
   if(next?.[field]!==id||!token(next.stateVersion)||next.stateVersion===expected||(collection==='AuthSessions'&&(next.accountType!=='student-email-proof-v2'||!digest(next.accountId)||epoch(next.expiresAt)-epoch(next.createdAt)!==300000)))throw Error('INVALID_OTP_RECORD');
   if(expected===null?!!row:!row||row.stateVersion!==expected)return false;
   if(row&&collection==='AuthSessions'&&(row.accountId!==next.accountId||epoch(row.createdAt)!==epoch(next.createdAt)||epoch(row.expiresAt)!==epoch(next.expiresAt)||row.revokedAt!==null||!stamp(epoch(next.revokedAt))))return false;
   s[key]??=[];s[key]=[...s[key].filter(x=>x[field]!==id),structuredClone(next)];const saved=await store.compareAndSet(snap.version,s,randomUUID());if(saved.status==='committed')return true;if(saved.status!=='conflict')throw Error('UNCONFIRMED_WRITE');
  }throw Error('CONCURRENT_UPDATE');
 }
 const otpStore={async get(c,id){return structuredClone(locate((await store.read()).state,c,id).row??null)},insert:(c,id,row)=>replace(c,id,null,row),replaceIfVersion:(c,id,v,row)=>replace(c,id,v,row)};
 function session(state,actor,now){if(typeof actor!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(actor)||!stamp(now))return null;const id=crypto.sessionDigest(actor),row=locate(state,'AuthSessions',id).row;if(!row||row.accountType!=='student-email-proof-v2'||row.revokedAt!==null||!digest(row.accountId)||!token(row.stateVersion)||epoch(row.expiresAt)-epoch(row.createdAt)!==300000||now<epoch(row.createdAt)||now>=epoch(row.expiresAt))return null;return {sessionDigest:id,accountId:row.accountId,version:row.stateVersion,expiresAt:epoch(row.expiresAt)};}
 function consent(state,identity,now){const rows=(state.parentConsents??[]).filter(x=>x.sessionDigest===identity.sessionDigest);if(rows.length!==1)return null;const c=rows[0];return c.accountId===identity.accountId&&c.sessionVersion===identity.version&&c.verified===true&&['attemptId','parentId','studentId','consentVersion'].every(k=>token(c[k]))&&stamp(c.expiresAt)&&now<c.expiresAt&&c.expiresAt<=identity.expiresAt?c:null;}
 function resolveProofSnapshot(actor,state,now){try{const identity=session(state,actor,now),c=identity&&consent(state,identity,now);return c?{attemptId:c.attemptId,parentId:c.parentId,studentId:c.studentId,consentVersion:c.consentVersion,verified:true,expiresAt:c.expiresAt}:null;}catch{return null;}}
 async function recordConsent(actor,input){
  if(typeof selectApprovedConsent!=='function')return fail('POLICY_PENDING');
  if(!input||Object.keys(input).length!==3||!token(input.attemptId)||!token(input.consentVersion)||input.accepted!==true)return fail('INVALID_INPUT');
  try{for(let n=0;n<8;n++){
   const snap=await store.read(),s=snap.state,now=clock(),identity=session(s,actor,now);if(!identity)return fail('FORBIDDEN');
   const selection=selectApprovedConsent(structuredClone({state:s,identity,input,now}));if(!selection||selection.approved!==true||selection.attemptId!==input.attemptId||selection.consentVersion!==input.consentVersion||!token(selection.parentId)||!token(selection.studentId))return fail('POLICY_PENDING');
   const row={...selection,accountId:identity.accountId,sessionDigest:identity.sessionDigest,sessionVersion:identity.version,verified:true,expiresAt:identity.expiresAt};delete row.approved;
   if(Object.keys(row).length!==9)return fail('INVALID_INPUT');
   const prior=(s.parentConsents??[]).filter(x=>x.sessionDigest===identity.sessionDigest);if(prior.length)return prior.length===1&&JSON.stringify(prior[0])===JSON.stringify(row)?{ok:true}:fail('CONFLICT');
   if((s.parentConsents??[]).some(x=>(x.accountId===row.accountId&&x.parentId!==row.parentId)||(x.parentId===row.parentId&&x.accountId!==row.accountId)||(x.attemptId===row.attemptId&&(x.parentId!==row.parentId||x.studentId!==row.studentId||x.consentVersion!==row.consentVersion))))return fail('CONFLICT');
   s.parentConsents??=[];s.parentConsents.push(row);
   const guard=current=>{const fresh=session(current,actor,clock());return fresh?.sessionDigest===identity.sessionDigest&&fresh?.version===identity.version;};
   const saved=await store.compareAndSet(snap.version,s,randomUUID(),guard);if(saved.status==='committed')return {ok:true};if(saved.status!=='conflict')return fail('RECONCILIATION_REQUIRED');
  }return fail('CONFLICT');}catch{return fail('RECONCILIATION_REQUIRED');}
 }
 return {otpStore,recordConsent,resolveProofSnapshot,async resolveParentProof(actor){const snap=await store.read();return resolveProofSnapshot(actor,snap.state,clock());},resolveParentSnapshot(actor,state,now){const p=resolveProofSnapshot(actor,state,now),identity=p&&session(state,actor,now);return p&&identity?{role:'parent',parentId:p.parentId,version:identity.version,attemptId:p.attemptId,studentId:p.studentId,consentVersion:p.consentVersion}:null;}};
}
