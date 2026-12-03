// Agent 3 server-only isolated adapter. No live route or provider wiring.
import {prepareAcademicEnrollment} from './academic-enrollment.js';
import {createPinRecovery} from './parent-recovery.js';
import {verifyCheckoutSettlement} from './provider-effects.js';
import {verifiedPaymentEvent} from './payment-inbox.js';
import {registrationStore} from './registration-fence.js';
const fail=error=>({ok:false,error});
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const pin=x=>typeof x==="string"&&/^\d{6}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const clone=x=>JSON.parse(JSON.stringify(x));
function nickname(x){if(typeof x!=="string")throw Error("INVALID_NICKNAME");const n=x.normalize("NFKC").trim().toLowerCase();if(!n||n.length>80||/[\u0000-\u001f\u007f]/.test(n))throw Error("INVALID_NICKNAME");return n}
function createAccountService({store,crypto,resolveParentProof,observePayment,clock,newId,limits,resolvePeriod,dummyCredential,resolveAdmin,initializeAcademic,resolveRecoverySnapshot,requireCheckoutReceipt=false,requireVerifiedPaymentEvent=false,resolveParentProofSnapshot,requestMutation,deriveSessionToken,reserveNickname,requireNicknameClaim=false,reserveSettlement,requireSettlementClaim=false,observePaymentEvidence}){
 if(![limits?.global,limits?.nickname,limits?.windowMs,limits?.sessionMs].every(n=>Number.isSafeInteger(n)&&n>0)||!dummyCredential)throw Error("CONFIG_REQUIRED");
 if(requireSettlementClaim&&(requireCheckoutReceipt!==true||requireVerifiedPaymentEvent!==true||typeof reserveSettlement!=='function'))throw Error('VERIFIED_SETTLEMENT_CLAIM_REQUIRED');
 // This isolated server adapter requires strong CAS and authenticated evidence adapters.
 // The fixture store is not provider proof. Never pass client assertions as these dependencies.
 async function tx(operation,args,fn,recoverReplay,authority=store){
  for(let i=0;i<8;i++){
   try{const snap=await authority.read(),s=clone(snap.state),now=clock();if(!time(now))return fail("INVALID_TIME");
    const result=await fn(s,now);if(!result.write)return result.value;
    const saved=requestMutation
     ? authority===store
       ? await requestMutation({operation,args,expectedVersion:snap.version,state:s,guard:result.guard,receiptVersion:result.receiptVersion})
       : typeof authority.commit==='function'
         ? await authority.commit(snap.version,s,({expectedVersion,guard})=>requestMutation({operation,args,expectedVersion,state:s,guard:current=>guard(current)&&(result.guard?.(current)??true),receiptVersion:result.receiptVersion}))
         : {status:'denied'}
     : await authority.compareAndSet(snap.version,s,undefined,result.guard??(()=>true));if(saved?.status==="conflict")continue;if(saved?.status==='already-committed'&&recoverReplay)return await recoverReplay(saved);if(saved?.status!=="committed")return fail("PROVIDER_UNVERIFIED");return result.value;
   }catch{return fail("PROVIDER_UNVERIFIED")}
  }return fail("CONFLICT");
 }
 const read=value=>({write:false,value}), write=(value,guard)=>({write:true,value,guard});
 const parentFence=(actor,p)=>current=>{if(typeof resolveParentProofSnapshot!=='function')return true;const now=clock(),fresh=resolveParentProofSnapshot(actor,current,now);return !!fresh&&fresh.verified===true&&fresh.attemptId===p.attemptId&&fresh.parentId===p.parentId&&fresh.studentId===p.studentId&&fresh.consentVersion===p.consentVersion&&time(fresh.expiresAt)&&fresh.expiresAt>now;};
 const recover=createPinRecovery({store,crypto,clock,resolveRecoverySnapshot,requestMutation});
 const proof=async(actor,attemptId,now)=>{const p=await resolveParentProof(actor);return p&&p.attemptId===attemptId&&id(p.parentId)&&id(p.studentId)&&id(p.consentVersion)&&p.verified===true&&time(p.expiresAt)&&p.expiresAt>now?p:null};
 const view=a=>({attemptId:a.id,status:a.status});
 const fenced=(fence,action,attemptId,actor)=>fence?registrationStore(store,fence,action,attemptId,actor):store;
 async function begin(actor,attemptId,fence){
  if(!id(attemptId))return fail("INVALID_REQUEST");
  return tx('begin',[actor,attemptId],async(s,now)=>{const p=await proof(actor,attemptId,now);if(!p)return read(fail("FORBIDDEN"));
   const a=s.attempts.find(x=>x.id===attemptId);if(a)return read(a.kind!=="renewal"&&a.parentId===p.parentId&&a.studentId===p.studentId&&a.consentVersion===p.consentVersion?{ok:true,attempt:view(a)}:fail("FORBIDDEN"));
   if(s.attempts.some(x=>x.studentId===p.studentId)||s.students.some(x=>x.id===p.studentId))return read(fail("CONFLICT"));
   const row={id:attemptId,parentId:p.parentId,studentId:p.studentId,consentVersion:p.consentVersion,status:"awaiting-payment",amountMinor:36000,currency:"MYR"};s.attempts.push(row);return write({ok:true,attempt:view(row)},parentFence(actor,p));
  },async()=>{const live=await fenced(fence,'begin',attemptId,actor).read(),p=await proof(actor,attemptId,clock()),a=live.state.attempts.find(x=>x.id===attemptId);return p&&a&&a.kind!=='renewal'&&a.parentId===p.parentId&&a.studentId===p.studentId&&a.consentVersion===p.consentVersion&&a.status==='awaiting-payment'?{ok:true,attempt:view(a)}:fail('PROVIDER_UNVERIFIED');},fenced(fence,'begin',attemptId,actor));
 }
 async function beginRenewal(actor,attemptId){
  if(!id(attemptId))return fail("INVALID_REQUEST");
  return tx('begin-renewal',[actor,attemptId],async(s,now)=>{
   const p=await proof(actor,attemptId,now);if(!p)return read(fail("FORBIDDEN"));
   const student=s.students.find(x=>x.id===p.studentId&&x.parentId===p.parentId);
   if(!student)return read(fail("FORBIDDEN"));
   const a=s.attempts.find(x=>x.id===attemptId);
   if(a)return read(a.kind==="renewal"&&a.parentId===p.parentId&&a.studentId===p.studentId&&a.consentVersion===p.consentVersion?{ok:true,attempt:view(a)}:fail("CONFLICT"));
   if(s.attempts.some(x=>x.kind==="renewal"&&x.studentId===p.studentId&&x.status==="awaiting-payment"))return read(fail("POLICY_PENDING"));
   const row={id:attemptId,kind:"renewal",parentId:p.parentId,studentId:p.studentId,consentVersion:p.consentVersion,status:"awaiting-payment",amountMinor:36000,currency:"MYR"};
   s.attempts.push(row);return write({ok:true,attempt:view(row)},parentFence(actor,p));
  });
 }
 async function reconcile(attemptId,fence){
  if(!id(attemptId))return fail("INVALID_REQUEST");
  // observePayment is the authenticated, server-only one-off sandbox reconciler.
  // It MUST verify merchant, signature/provider lookup, request binding and settlement.
  let o,candidate;try{if(observePaymentEvidence){candidate=await observePaymentEvidence(attemptId);o=candidate?.observation;}else o=await observePayment(attemptId)}catch{return fail("PROVIDER_UNVERIFIED")}
  if(!o||o.environment!=="sandbox"||o.kind!=="manual-membership"||o.authenticated!==true||o.state!=="succeeded"||o.refundedMinor!==0||o.currency!=="MYR"||!id(o.providerRef)||!id(o.evidenceRef)||!time(o.paidAt))return fail("PROVIDER_UNVERIFIED");
  return tx('reconcile-payment',[attemptId,o],async(s,now)=>{
   const a=s.attempts.find(x=>x.id===attemptId);if(!a||o.attemptId!==a.id||o.studentId!==a.studentId||o.parentId!==a.parentId||o.amountMinor!==a.amountMinor||o.paidAt>now)return read(fail("PROVIDER_UNVERIFIED"));
   if((requireCheckoutReceipt===true||requireVerifiedPaymentEvent===true)&&!verifyCheckoutSettlement(s,a,o))return read(fail('PROVIDER_UNVERIFIED'));
   // Native reconciliation imports only server-verified evidence into the same mutation as credit.
   if(observePaymentEvidence){
    const e=candidate?.evidence;
    if(!e||e.eventKey!==o.evidenceRef||e.state!=='pending'||e.environment!=='sandbox'||e.businessId!==o.businessId||e.operationId!==o.checkoutOperationId||e.checkoutProviderRef!==o.checkoutProviderRef||!time(e.receivedAt))return read(fail('PROVIDER_UNVERIFIED'));
    const hits=(s.paymentInbox??[]).filter(x=>x.eventKey===e.eventKey);
    if(hits.length>1||hits.length===1&&['environment','businessId','operationId','checkoutProviderRef','receivedAt'].some(k=>hits[0][k]!==e[k]))return read(fail('CONFLICT'));
    if(!hits.length){s.paymentInbox??=[];s.paymentInbox.push(clone(e));}
   }
   const event=requireVerifiedPaymentEvent===true?verifiedPaymentEvent(s,a,o):null;
   if(requireVerifiedPaymentEvent===true&&!event)return read(fail('PROVIDER_UNVERIFIED'));
   const prior=s.payments.find(x=>x.providerRef===o.providerRef||x.attemptId===a.id);
   if(prior){if(prior.providerRef!==o.providerRef||prior.attemptId!==a.id||prior.studentId!==a.studentId||prior.amountMinor!==o.amountMinor)return read(fail('CONFLICT'));const result={ok:true,paymentId:prior.id,periodId:prior.periodId};if(!event)return read(result);if(event.state==='processed')return read(event.paymentId===prior.id?result:fail('CONFLICT'));Object.assign(event,{state:'processed',paymentId:prior.id});return write(result);}
   if(event?.state==='processed')return read(fail('CONFLICT'));
   // Initial/month-end and renewal timing must be approved or injected explicitly in fixture.
   const coverage=await resolvePeriod({attempt:clone(a),paidAt:o.paidAt,history:clone(s.periods.filter(x=>x.studentId===a.studentId))});
   if(!coverage||!time(coverage.startAt)||!time(coverage.endAtExclusive)||coverage.startAt>=coverage.endAtExclusive)return read(fail("POLICY_PENDING"));
   if(s.periods.some(x=>x.studentId===a.studentId&&x.startAt<coverage.endAtExclusive&&coverage.startAt<x.endAtExclusive))return read(fail("CONFLICT"));
   // A family-local record cannot establish global settlement uniqueness. Reserve a verified payment before its first credit.
   if(requireSettlementClaim){
    const claim=await reserveSettlement({attemptId:a.id,observation:clone(o)});
    if(claim?.status==='conflict')return read(fail('CONFLICT'));
    if(claim?.status!=='reserved'||!id(claim.claimId))return read(fail('PROVIDER_UNVERIFIED'));
   }
   const periodId=newId(),paymentId=newId();
   s.periods.push({id:periodId,studentId:a.studentId,status:"paid",paidPriceMinor:a.amountMinor,currency:"MYR",startAt:coverage.startAt,endAtExclusive:coverage.endAtExclusive});
   s.payments.push({id:paymentId,attemptId:a.id,studentId:a.studentId,periodId,providerRef:o.providerRef,evidenceRef:o.evidenceRef,amountMinor:o.amountMinor,currency:o.currency});
   if(event)Object.assign(event,{state:'processed',paymentId});
   a.status="paid";s.outbox.push({key:`receipt:${paymentId}`,kind:"payment-receipt",recipientScope:"parent",parentId:a.parentId,paymentId});
   return write({ok:true,paymentId,periodId});
  },undefined,fenced(fence,'checkout/reconcile',attemptId));
 }
 async function complete(actor,{attemptId,fullName,dob,nickname:displayNickname,pin:plain},fence){
  let normalized;try{normalized=nickname(displayNickname)}catch{return fail("INVALID_NICKNAME")}
  if(!id(attemptId)||!pin(plain)||typeof fullName!=="string"||!fullName.trim()||fullName.length>160||typeof dob!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(dob)||!Number.isFinite(Date.parse(dob))||new Date(dob).toISOString().slice(0,10)!==dob)return fail("INVALID_REQUEST");
  return tx('complete-registration',[actor,attemptId,fullName,dob,displayNickname,plain],async(s,now)=>{
   const p=await proof(actor,attemptId,now),a=s.attempts.find(x=>x.id===attemptId);
   if(!p||!a||a.parentId!==p.parentId||a.studentId!==p.studentId||a.consentVersion!==p.consentVersion)return read(fail("FORBIDDEN"));
   if(a.kind==="renewal")return read(fail("FORBIDDEN"));
   if(a.status==="complete"){if(typeof initializeAcademic==='function'&&((s.learningLedgers??[]).filter(x=>x.studentId===a.studentId).length!==1||(s.catalogAssignments??[]).filter(x=>x.studentId===a.studentId).length!==1))return read(fail('POLICY_PENDING'));return read({ok:true,attempt:view(a)});}
   if(a.status!=="paid"||!s.payments.some(x=>x.attemptId===a.id&&x.studentId===a.studentId))return read(fail("PROVIDER_UNVERIFIED"));
   if(s.students.some(x=>x.normalizedNickname===normalized||x.id===a.studentId))return read(fail("CONFLICT"));
   const pinHash=await crypto.hashPin(a.studentId,plain);const fresh=await proof(actor,attemptId,clock());if(!fresh||fresh.parentId!==p.parentId||fresh.studentId!==p.studentId||fresh.consentVersion!==p.consentVersion)return read(fail("FORBIDDEN"));
   // The initializer is a synchronous, side-effect-free, master-owned factory. Never use client catalog/progress.
   if(initializeAcademic!==undefined){const enrollment=prepareAcademicEnrollment({state:s,studentId:a.studentId,now:clock(),initializeAcademic});if(!enrollment)return read(fail('POLICY_PENDING'));s.learningLedgers??=[];s.catalogAssignments??=[];s.learningLedgers.push(enrollment.ledger);s.catalogAssignments.push(enrollment.assignment);}
   // A shared nickname claim is required before any cloud family mutation. A claim
   // is create-once and is never released on uncertain CAS or lost acknowledgement.
   if(requireNicknameClaim||reserveNickname!==undefined){
    if(typeof reserveNickname!=='function'||typeof resolveParentProofSnapshot!=='function'||!parentFence(actor,p)(s))return read(fail('PROVIDER_UNVERIFIED'));
    const claim=await reserveNickname({proof:clone(p),nickname:normalized,operationArgs:[actor,attemptId,fullName,dob,displayNickname,plain]});
    if(claim?.status==='conflict')return read(fail('CONFLICT'));
    if(claim?.status!=='reserved'||typeof claim.claimId!=='string'||!claim.claimId)return read(fail('PROVIDER_UNVERIFIED'));
    if(!parentFence(actor,p)(s))return read(fail('FORBIDDEN'));
    const rechecked=await proof(actor,attemptId,clock());
    if(!rechecked||rechecked.parentId!==p.parentId||rechecked.studentId!==p.studentId||rechecked.consentVersion!==p.consentVersion)return read(fail('FORBIDDEN'));
   }
   s.students.push({id:a.studentId,parentId:a.parentId,fullName:fullName.trim(),dob,displayNickname:displayNickname.trim(),normalizedNickname:normalized,pinHash,credentialVersion:newId(),enrolledAt:new Date(now).toISOString()});a.status="complete";
   s.outbox.push({key:`registration:${a.id}`,kind:"registration-confirmed",recipientScope:"parent",parentId:a.parentId,studentId:a.studentId});return write({ok:true,attempt:view(a)},parentFence(actor,p));
  },undefined,fenced(fence,'complete',attemptId,actor));
 }
 async function listAuthorizedStudents(actor){
  // Parent identity is derived only from the live, consent-bound OTP proof.
  const now=clock(),proofSnapshot=await resolveParentProof(actor);
  if(!proofSnapshot||proofSnapshot.verified!==true||!id(proofSnapshot.parentId)||!id(proofSnapshot.studentId)||!id(proofSnapshot.consentVersion)||!time(proofSnapshot.expiresAt)||proofSnapshot.expiresAt<=now)return fail('FORBIDDEN');
  try{
   const {state}=await store.read(),fresh=await resolveParentProof(actor);
   if(!fresh||fresh.verified!==true||fresh.parentId!==proofSnapshot.parentId||fresh.studentId!==proofSnapshot.studentId||fresh.consentVersion!==proofSnapshot.consentVersion||fresh.expiresAt<=clock())return fail('FORBIDDEN');
   const parentId=proofSnapshot.parentId;
   const roster=state.students.filter(student=>student.parentId===parentId&&id(student.id));
   const rows=roster.filter(student=>{
    const attempts=state.attempts.filter(a=>a.parentId===parentId&&a.studentId===student.id);
    const consents=(state.parentConsents??[]).filter(c=>c.parentId===parentId&&c.studentId===student.id&&c.verified===true&&time(c.expiresAt)&&c.expiresAt>clock());
    return attempts.length>0&&consents.length>0;
   }).map(student=>({studentId:student.id,displayNickname:student.displayNickname,registrationStatus:state.attempts.filter(a=>a.parentId===parentId&&a.studentId===student.id).at(-1)?.status??'complete'}));
   return {ok:true,students:rows};
  }catch{return fail('PROVIDER_UNVERIFIED');}
 }
 async function signIn({nickname:display,pin:plain}){
  let n;try{n=nickname(display)}catch{return fail("UNAUTHENTICATED")}
  if(!pin(plain))return fail("UNAUTHENTICATED");
  const reserved=await tx('sign-in-rate',[n,plain],async(s,now)=>{
   const keys=[["global",crypto.rateDigest("global","v2"),limits.global],["nickname",crypto.rateDigest("nickname",n),limits.nickname]];
   for(const [kind,key,max] of keys){const old=s.rates.find(x=>x.key===key);if(old&&now<old.startAt)return read(fail("PROVIDER_UNVERIFIED"));if(old&&now-old.startAt<limits.windowMs&&old.count>=max)return read(fail("UNAUTHENTICATED"));}
   for(const [kind,key] of keys){let old=s.rates.find(x=>x.key===key);if(!old){old={key,startAt:now,count:0};s.rates.push(old)}if(now-old.startAt>=limits.windowMs){old.startAt=now;old.count=0}old.count++}
   const matches=s.students.filter(x=>x.normalizedNickname===n);return write({ok:true,student:matches.length===1?matches[0]:null});
  },async()=>{const {state}=await store.read();return {ok:true,student:state.students.find(x=>x.normalizedNickname===n)??null};});
  if(!reserved.ok)return reserved;
  const student=reserved.student;let verified;try{verified=await crypto.verifyPin(student?.id??"dummy",plain,student?.pinHash??dummyCredential)}catch{return fail("PROVIDER_UNVERIFIED")}
  if(!verified||!student)return fail("UNAUTHENTICATED");
  if(requestMutation&&typeof deriveSessionToken!=='function')return fail('PROVIDER_UNVERIFIED');
  const token=requestMutation?deriveSessionToken(student.id,student.credentialVersion):crypto.sessionToken(),digest=crypto.sessionDigest(token);
  const receiptVersion=requestMutation?newId():undefined;
  return tx('sign-in-session',[student.id,student.credentialVersion,n,plain],async(s,now)=>{const matches=s.students.filter(x=>x.id===student.id);const current=matches.length===1?matches[0]:null;if(!current||current.credentialVersion!==student.credentialVersion)return read(fail("UNAUTHENTICATED"));
   if(s.sessions.some(x=>x.digest===digest)){if(!requestMutation)return read(fail('UNAUTHENTICATED'));return {...write(fail('UNAUTHENTICATED'),()=>false),receiptVersion};}
   const expiresAt=now+limits.sessionMs;if(!time(expiresAt))return read(fail("INVALID_TIME"));
   s.sessions.push({digest,studentId:current.id,credentialVersion:current.credentialVersion,expiresAt,revoked:false,...(receiptVersion?{mutationVersion:receiptVersion}:{})});return {...write({ok:true,token,expiresAt,...(receiptVersion?{version:receiptVersion}:{})}),receiptVersion};
  },async saved=>{const {state}=await store.read(),now=clock();const session=state.sessions.find(x=>x.digest===digest&&x.studentId===student.id&&x.credentialVersion===student.credentialVersion&&x.mutationVersion===saved.version&&!x.revoked&&time(now)&&now<x.expiresAt);const current=state.students.find(x=>x.id===student.id&&x.credentialVersion===student.credentialVersion);return session&&current?{ok:true,token,expiresAt:session.expiresAt,version:saved.version}:fail('UNAUTHENTICATED');});
 }
 async function resolve(token){
  if(typeof token!=="string"||!token||token.length>256)return null;
  try{const {state:s}=await store.read(),now=clock(),sessions=s.sessions.filter(x=>x.digest===crypto.sessionDigest(token)&&!x.revoked&&time(now)&&now<x.expiresAt),session=sessions.length===1?sessions[0]:null;const students=session?s.students.filter(x=>x.id===session.studentId&&x.credentialVersion===session.credentialVersion):[],student=students.length===1?students[0]:null;return student?{id:student.id,role:"student",version:student.credentialVersion}:null}catch{return null}
 }
 async function signOut(token){if(typeof token!=="string"||!token||token.length>256)return fail("UNAUTHENTICATED");return tx('sign-out',[token],async s=>{const matches=s.sessions.filter(x=>x.digest===crypto.sessionDigest(token));if(matches.length>1)return read(fail('PROVIDER_UNVERIFIED'));const a=matches[0];if(!a)return read(fail("UNAUTHENTICATED"));if(a.revoked)return read({ok:true});a.revoked=true;return write({ok:true})})}
 async function readProfile(sessionToken){
  if(typeof sessionToken!=="string"||!sessionToken||sessionToken.length>256)return fail("UNAUTHENTICATED");
  try{
   const snap=await store.read(),now=clock(),digest=crypto.sessionDigest(sessionToken);
   const session=snap.state.sessions.find(x=>x.digest===digest&&!x.revoked&&time(now)&&now<x.expiresAt);
   const student=session&&snap.state.students.find(x=>x.id===session.studentId&&x.credentialVersion===session.credentialVersion);
   if(!student)return fail("UNAUTHENTICATED");
   if(typeof student.fullName!=="string"||!student.fullName.trim())return fail("UNAVAILABLE");
   const live=await store.read(),at=clock();
   if(live.version!==snap.version||!live.state.sessions.some(x=>x.digest===digest&&!x.revoked&&x.studentId===student.id&&x.credentialVersion===student.credentialVersion&&time(at)&&at<x.expiresAt)||!live.state.students.some(x=>x.id===student.id&&x.credentialVersion===student.credentialVersion))return fail("UNAVAILABLE");
   const enrolledAt=typeof student.enrolledAt==="string"&&Number.isFinite(Date.parse(student.enrolledAt))?student.enrolledAt:null;
   const studentCode=typeof student.studentCode==="string"&&id(student.studentCode)&&student.studentCode!=="absent"?student.studentCode:null;
   return {ok:true,profile:{studentId:student.id,studentCode,displayName:student.fullName,accountStatus:"active",enrolledAt}};
  }catch{return fail("PROVIDER_UNVERIFIED");}
 }
 async function requestRefund(actor,paymentId){return tx('request-refund',[actor,paymentId],async(s,now)=>{const admin=await resolveAdmin(actor);if(!admin||!id(admin.id)||admin.permissions?.includes("payment:refund")!==true)return read(fail("FORBIDDEN"));if(!s.payments.some(x=>x.id===paymentId))return read(fail("CONFLICT"));const prior=s.refunds.find(x=>x.paymentId===paymentId);if(prior)return read({ok:true,refundId:prior.id,status:prior.status});const row={id:newId(),paymentId,status:"approved-pending-policy",adminId:admin.id,at:now};s.refunds.push(row);s.audit.push({actorId:admin.id,action:"refund-approval",targetId:row.id,at:now});return write({ok:true,refundId:row.id,status:row.status})})}
 return {supportsRegistrationFence(candidate){return candidate===store;},listAuthorizedStudents,begin,beginRenewal,resume:begin,reconcile,complete,signIn,resolve,signOut,readProfile,recover,requestRefund};
}
export {createAccountService};
