import {requireSharedQaStore} from './wix-shared-qa-store.js';
// Local V2.1 integration. Same SQLite authority as account service; no provider, route mount or production activation.
import {createHash,randomUUID} from 'crypto';
import {createBookingFixture,slotFor,dayOf,dayStart,POLICY,membershipStatus} from './booking-fixture.js';
import {createCentreService} from './centre-service.js';
import {createAssessmentAuthority} from './assessment-authority.js';
import {createGrantReader} from './grant-read.js';
import {prepareVerifiedActivity} from './activity-evidence.js';
import {centreAdminProjection,locateAdminReceiptOperation} from './admin-centre.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const safeSlotId=s=>s.slotId.replaceAll('/','_');
function parseSlot(id){if(!token(id))return null;const m=/^(\d{4}-\d{2}-\d{2})_(\d{1,2})_(robotics|drone)$/.exec(id);try{const s=m&&slotFor(m[1],Number(m[2]),m[3]);return s&&safeSlotId(s)===id?s:null}catch{return null}}
const bookingView=(b,v,now)=>({id:b.id,slotId:b.slotId.replaceAll('/','_'),activity:b.activity,startAt:b.startAt,endAt:b.endAt,status:b.status,canCancel:b.status==='booked'&&now<b.startAt,version:v});
const grantView=(g,v)=>({id:g.id,version:v,startsAt:g.startsAt,endsAt:g.endsAt,state:g.state});
const errors=new Set(['UNAUTHENTICATED','FORBIDDEN','CONFLICT','POLICY_PENDING','PROVIDER_UNVERIFIED','MEMBERSHIP_REQUIRED']);
const errorCode=e=>errors.has(e)?e:e==='CAPACITY'||e==='SPACE_AVAILABLE'||e==='NO_ELIGIBLE_WAITER'?'CONFLICT':'INVALID_INPUT';
const inputs={'booking/create':['slotId'],'booking/cancel':['bookingId'],'booking/waitlist/join':['slotId'],'booking/waitlist/accept':['offerId'],'admin/attendance/confirm':['bookingId'],'learning/start':['grantId'],'admin/grant/adjust':['grantId','minutes','reason'],'admin/grant/revoke':['grantId','reason']};
function createCentreCore({store,auth,clock=Date.now,resolveAdmin=async()=>null,selectWaiter,timerPolicy,allowAdjustment,resolveAdminSnapshot,resolveCentreAdminSnapshot,projectGrant,resolveVerifiedActivityEvidence,scope}){
 const assessment=createAssessmentAuthority({store,clock,resolveAdminSnapshot});
 const readGrant=createGrantReader({store,auth,clock,projectGrant});
 const centrePrincipal=p=>p?.role==='admin'&&token(p.actorId)&&token(p.version)&&p.permissions?.includes('centre:operate')?{principal:p}:null;
 const centreSnapshot=(request,s,now)=>typeof resolveCentreAdminSnapshot==='function'?centrePrincipal(resolveCentreAdminSnapshot(request,s,now)):null;
 const context=async(request,s,now,admin)=>{if(admin)return typeof resolveCentreAdminSnapshot==='function'?centreSnapshot(request,s,now):centrePrincipal(await resolveAdmin(request));return auth.resolveSnapshot(request,s,now)};
 const same=(a,b)=>a?.principal?.role===b?.principal?.role&&a?.principal?.version===b?.principal?.version&&(a?.principal?.studentId??a?.principal?.actorId)===(b?.principal?.studentId??b?.principal?.actorId)&&a?.deviceId===b?.deviceId;
 const period=(s,id,now)=>{const p=s.periods.filter(x=>x.studentId===id&&membershipStatus(x,s.strikes,id,now)==='active');return p.length===1?p[0]:null};
 const failure=code=>({ok:false,code});
 async function slots(request){const snap=await store.read(),now=clock(),ctx=await context(request,snap.state,now,false);if(!ctx)return failure('UNAUTHENTICATED');const s=snap.state,id=ctx.principal.studentId,p=period(s,id,now),value=[];if(!p)return failure('MEMBERSHIP_REQUIRED');for(let i=0;i<=POLICY.advanceDays;i++){const day=dayOf(dayStart(dayOf(now))+i*86400000);for(const hour of POLICY.openHours)for(const activity of POLICY.activities){let slot;try{slot=slotFor(day,hour,activity)}catch{continue}if(slot.startAt<=now||slot.startAt<p.startAt||slot.endAt>p.endAtExclusive)continue;const used=s.bookings.filter(b=>b.slotId===slot.slotId&&['booked','attended','no-show'].includes(b.status)).length+s.offers.filter(o=>o.slotId===slot.slotId&&o.status==='offered'&&now<o.expiresAt).length;value.push({id:safeSlotId(slot),day,activity,startAt:slot.startAt,endAt:slot.endAt,capacity:POLICY.capacity,remaining:Math.max(0,POLICY.capacity-used),settingsVersion:scope==='isolated-wix-preview'?'native-centre-v2-1':'local-fixture-v1',version:snap.version})}}if((await store.read()).version!==snap.version)return failure('CONFLICT');return {ok:true,value,version:snap.version};}
 async function command(request,op,cmd){
  if(!Object.hasOwn(inputs,op)||!exact(cmd,['requestId','expectedVersion','input'])||!token(cmd.requestId)||!token(cmd.expectedVersion))return failure('INVALID_INPUT');
  // Preserve older isolated check-in fixtures; canonical admin mapping always supplies a reason.
  const fields=op==='admin/attendance/confirm'&&Object.hasOwn(cmd.input??{},'reason')?[...inputs[op],'reason']:inputs[op];
  if(!exact(cmd.input,fields))return failure('INVALID_INPUT');
  const i=cmd.input,admin=op.startsWith('admin/'),now=clock(),snap=await store.read(),ctx=await context(request,snap.state,now,admin);if(!ctx)return failure('UNAUTHENTICATED');const p=ctx.principal,id=admin?p.actorId:p.studentId;
  if(inputs[op].some(k=>!['minutes','reason'].includes(k)&&!token(i[k])))return failure('INVALID_INPUT');
  if(Object.hasOwn(i,'reason')&&(typeof i.reason!=='string'||!i.reason.trim()||i.reason.length>500))return failure('INVALID_INPUT');
  if(Object.hasOwn(i,'minutes')&&(!Number.isSafeInteger(i.minutes)||i.minutes===0))return failure('INVALID_INPUT');
  const fingerprint=hash([cmd.expectedVersion,...fields.map(k=>i[k])]);const prior=(snap.state.v2Receipts??[]).find(x=>x.role===p.role&&x.actorId===id&&x.op===op&&x.requestId===cmd.requestId);
  if(prior)return prior.fingerprint===fingerprint?prior.reply:failure('CONFLICT');
  // Conservative aggregate CAS token for local QA; per-record opaque versions remain a provider contract gate.
  if(cmd.expectedVersion!==snap.version)return failure('CONFLICT');
  const key=hash([op,cmd.requestId]),nextVersion=randomUUID(),auditRef=randomUUID();let disposition='none',reply=null;
  const resolvePrincipal=async()=>{const fresh=await context(request,snap.state,clock(),admin);return same(ctx,fresh)?{id,role:p.role,version:p.version,permissions:p.permissions}:null};
  const repository={read:async()=>structuredClone(snap),compareAndSet:async(expected,state)=>{
   if(expected!==snap.version||!same(ctx,await context(request,snap.state,clock(),admin)))return {status:'unconfirmed'};
   const record=state.commands.find(x=>x.actorId===id&&x.role===p.role&&x.key===key);if(!record?.result?.ok)return {status:'unconfirmed'};
   const r=record.result,at=clock();let value;
   if(r.booking)value=bookingView(r.booking,nextVersion,at);else if(r.grant)value=grantView(r.grant,nextVersion);else value={waitlistId:r.waitlistId};
   reply={ok:true,value,version:nextVersion};state.v2Receipts??=[];state.v2Receipts.push({role:p.role,actorId:id,op,requestId:cmd.requestId,fingerprint,reply,auditRef});state.audit.push({id:auditRef,actorId:id,role:p.role,action:op,requestId:cmd.requestId,at,reason:i.reason??null,version:nextVersion});
   const saved=await store.compareAndSet(expected,state,nextVersion,current=>admin?(typeof resolveCentreAdminSnapshot==='function'?same(ctx,centreSnapshot(request,current,clock())):true):same(ctx,auth.resolveSnapshot(request,current,clock())));disposition=saved.status;return saved.status==='committed'?saved:{status:'unconfirmed'}; // no retry on a stale client version
  }};
  const deps={repository,resolvePrincipal,clock,newId:randomUUID},b=createBookingFixture(deps),c=createCentreService({...deps,resolveDevice:async()=>ctx.deviceId,selectWaiter,timerPolicy,allowAdjustment});
  const slot=i.slotId&&parseSlot(i.slotId),booking=snap.state.bookings.find(x=>x.id===i.bookingId),grant=snap.state.grants.find(x=>x.id===i.grantId);let result;
  if(i.slotId&&!slot)return failure('INVALID_INPUT');
  switch(op){case 'booking/create':result=await b.create(request,key,{day:slot.day,hour:(slot.startAt-dayStart(slot.day))/3600000,activity:slot.activity});break;
   case 'booking/cancel':result=await b.cancel(request,key,{bookingId:i.bookingId,version:booking?.version});break;
   case 'booking/waitlist/join':result=await c.join(request,key,{day:slot.day,hour:(slot.startAt-dayStart(slot.day))/3600000,activity:slot.activity});break;
   case 'booking/waitlist/accept':result=await c.accept(request,key,{offerId:i.offerId});break;
   case 'admin/attendance/confirm':result=await c.checkIn(request,key,{bookingId:i.bookingId,version:booking?.version});break;
   case 'learning/start':result=await c.start(request,key,{grantId:i.grantId,version:grant?.version});break;
   case 'admin/grant/adjust':result=await c.adjust(request,key,{grantId:i.grantId,version:grant?.version,endsAt:grant?.endsAt+i.minutes*60000});break;
   case 'admin/grant/revoke':result=await c.revoke(request,key,{grantId:i.grantId,version:grant?.version});break;
  }
  if(disposition==='committed'&&result.ok)return reply;if(disposition==='conflict')return failure('CONFLICT');if(disposition==='unconfirmed')return failure('RECONCILIATION_REQUIRED');return failure(errorCode(result.error));
 }
 async function commandStatus(request,operation,requestId,expectedCommand){
  if(operation==='admin/final-build/decide')return assessment.commandStatus(request,requestId,expectedCommand);
  if(operation==='admin/command')return adminCommandStatus(request,requestId);
  if(!Object.hasOwn(inputs,operation)||!token(requestId))return {status:'unconfirmed'};
  const snap=await store.read(),admin=operation.startsWith('admin/'),ctx=await context(request,snap.state,clock(),admin);if(!ctx)return {status:'unconfirmed'};const p=ctx.principal,id=admin?p.actorId:p.studentId;
  const receipt=(snap.state.v2Receipts??[]).find(x=>x.role===p.role&&x.actorId===id&&x.op===operation&&x.requestId===requestId);
  if(expectedCommand!==undefined){
   const fields=operation==='admin/attendance/confirm'&&Object.hasOwn(expectedCommand?.input??{},'reason')?[...inputs[operation],'reason']:inputs[operation];
   if(!exact(expectedCommand,['requestId','expectedVersion','input'])||expectedCommand.requestId!==requestId||!token(expectedCommand.expectedVersion)||!exact(expectedCommand.input,fields)||receipt?.fingerprint!==hash([expectedCommand.expectedVersion,...fields.map(k=>expectedCommand.input[k])]))return {status:'unconfirmed'};
  }
  if(!receipt||!token(receipt.auditRef)||!token(receipt.reply?.version)||!(snap.state.audit??[]).some(a=>a.id===receipt.auditRef&&a.actorId===id&&a.role===p.role&&a.action===operation&&a.requestId===requestId&&a.version===receipt.reply.version)||(await store.read()).version!==snap.version)return {status:'unconfirmed'};
  if(!same(ctx,await context(request,snap.state,clock(),admin)))return {status:'unconfirmed'};
  return {status:'committed',version:receipt.reply.version,auditRef:receipt.auditRef};
 }
 async function readAdminModule(request,module){
  if(module==='assessments')return assessment.read(request);
  try{const snap=await store.read(),ctx=await context(request,snap.state,clock(),true);if(!ctx)return failure('FORBIDDEN');const live=await store.read(),now=clock(),fresh=await context(request,live.state,now,true);if(live.version!==snap.version||!same(ctx,fresh))return failure('UNAVAILABLE');return centreAdminProjection({state:live.state,principal:fresh.principal,module,version:live.version,now,extensionConfigured:typeof allowAdjustment==='function'});}catch{return failure('UNAVAILABLE')}
 }
 async function adminCommandStatus(request,requestId){
  try{if(!token(requestId))return {status:'unconfirmed'};const snap=await store.read(),now=clock(),centre=await context(request,snap.state,now,true),raw=typeof resolveAdminSnapshot==='function'?resolveAdminSnapshot(request,snap.state,now):null,ap=raw?.role==='admin'&&token(raw.actorId)&&token(raw.version)&&raw.canApproveFinalBuild===true?raw:null;
   if(centre&&ap&&(centre.principal.actorId!==ap.actorId||centre.principal.version!==ap.version))return {status:'unconfirmed'};
   const id=centre?.principal.actorId??ap?.actorId,op=locateAdminReceiptOperation(snap.state,id,requestId);
   if(!op||(op==='admin/final-build/decide'?!ap:!centre))return {status:'unconfirmed'};
   const result=await commandStatus(request,op,requestId);return (await store.read()).version===snap.version?result:{status:'unconfirmed'};
  }catch{return {status:'unconfirmed'}}
 }
 // Agent 5 transaction hook. Catalog/ledger must already be assigned server-side in SAME aggregate.
 // Internal verified evidence is resolved only by an explicitly configured trusted server verifier.
 const authority={async run(request,op,callback,selector=null){
  if(op==='admin/final-build/decide')return assessment.run(request,op,callback,selector);
  const snap=await store.read(),s=snap.state,now=clock(),ctx=await context(request,s,now,false);if(!ctx||(op!=='internal/verified-activity'&&selector!==null)||!['history','resume','course/read','learning/checkpoint','quiz/begin','quiz/submit','final-build/begin','final-build/submit','internal/verified-activity'].includes(op))return {status:'read',result:failure('FORBIDDEN')};
  const id=ctx.principal.studentId,student=s.students.find(x=>x.id===id),paid=period(s,id,now),grants=s.grants.filter(g=>g.studentId===id&&g.periodId===paid?.id&&g.state==='active'&&g.deviceBinding===ctx.deviceId&&g.startsAt<=now&&now<g.endsAt),g=grants.length===1?grants[0]:null;
  const attendanceVerified=!!g&&s.attendance.some(a=>a.id===g.attendanceId&&a.studentId===id&&a.periodId===paid.id&&s.bookings.some(b=>b.id===a.bookingId&&b.studentId===id&&b.status==='attended'));
  const ledgers=(s.learningLedgers??[]).filter(x=>x.studentId===id),catalogs=(s.catalogAssignments??[]).filter(x=>x.studentId===id);if(ledgers.length!==1||catalogs.length!==1)return {status:'read',result:failure('CONTENT_UNAVAILABLE')};
  const ledger=ledgers[0],catalog=catalogs[0].catalog;
  if(op!=='history'&&(!g||!attendanceVerified))return {status:'read',result:failure('FORBIDDEN')};
  const verified=op==='internal/verified-activity'?prepareVerifiedActivity({request,selector,state:s,principal:ctx.principal,grant:g,ledger,catalog,now,resolveEvidence:resolveVerifiedActivityEvidence}):null;
  if(op==='internal/verified-activity'&&!verified)return {status:'read',result:failure('FORBIDDEN')};
  const result=callback(structuredClone({...(verified?{verifiedEvidence:verified.evidence}:{}),principal:ctx.principal,student:student?{id:student.id,fullName:student.fullName,displayNickname:student.displayNickname,studentCode:student.studentCode??null,enrolledAt:student.enrolledAt??null}:null,deviceId:ctx.deviceId,now,membership:paid?{...paid,status:'active',version:snap.version}:null,grant:g?{id:g.id,studentId:id,membershipPeriodId:g.periodId,attendanceId:g.attendanceId,state:g.state,version:snap.version,authorizedAt:g.authorizedAt,startsAt:g.startsAt,endsAt:g.endsAt,deviceId:g.deviceBinding}:null,attendanceVerified,ledger,catalog}));
  if(!result||typeof result.then==='function')return {status:'unconfirmed'};
  if(verified&&result.result?.ok===true&&!verified.accept(result))return {status:'unconfirmed'};
  if(verified&&result.ledger&&!verified.accept(result))return {status:'unconfirmed'};
  const currentTime=clock();if(!auth.resolveSnapshot(request,s,currentTime)||(op!=='history'&&(currentTime>=g.endsAt||currentTime>=paid.endAtExclusive)))return {status:'conflict'};
  if(!result.ledger){const live=await store.read(),at=clock();return live.version===snap.version&&same(ctx,auth.resolveSnapshot(request,live.state,at))&&(op==='history'||(at<g.endsAt&&at<paid.endAtExclusive))?{status:'read',result:result.result}:{status:'conflict'}}
  if(op==='history'||op==='resume'||op==='course/read'||result.ledger.studentId!==id||!token(result.ledger.version))return {status:'unconfirmed'};
  if(verified){s.verifiedActivityEvidence??=[];s.verifiedActivityEvidence.push(verified.evidence);}
  s.learningLedgers=s.learningLedgers.map(x=>x.studentId===id?result.ledger:x);const saved=await store.compareAndSet(snap.version,s,randomUUID(),current=>{
   const at=clock(),fresh=auth.resolveSnapshot(request,current,at),member=period(current,id,at),live=current.grants.find(x=>x.id===g.id);
   return same(ctx,fresh)&&member?.id===paid.id&&live?.state==='active'&&live.deviceBinding===ctx.deviceId&&live.version===g.version&&live.startsAt<=at&&at<live.endsAt&&at<member.endAtExclusive&&current.attendance.some(a=>a.id===live.attendanceId&&a.studentId===id&&a.periodId===member.id&&current.bookings.some(b=>b.id===a.bookingId&&b.studentId===id&&b.status==='attended'));
  });return saved.status==='committed'?{status:'committed',result:result.result}:{status:saved.status};
 }};
 return {slots,command,commandStatus,readGrant,authority,adminAssessments:assessment.read,readAdminModule};
}

// Preserve the isolated fixture entry point; live construction remains disabled.
export function createLocalCentreRuntime(options){
 if(options?.scope!=='isolated-local-test')throw Error('LOCAL_SCOPE_REQUIRED');
 return createCentreCore(options);
}

// Explicit native QA composition; the same business core, never a live route.
export function createNativeCentreRuntime({runtime,store,...options}){
 requireSharedQaStore(runtime,store);
 for(const name of ['resolveAdminSnapshot','resolveCentreAdminSnapshot','projectGrant','resolveVerifiedActivityEvidence','selectWaiter'])if(typeof options[name]!=='function')throw Error('NATIVE_CENTRE_POLICY_REQUIRED:'+name);
 if(!['authorization','student-start','pending'].includes(options.timerPolicy))throw Error('NATIVE_CENTRE_POLICY_REQUIRED:timerPolicy');
 return createCentreCore({...options,store,scope:'isolated-wix-preview'});
}
