import {randomUUID} from "node:crypto";
import {createSchedulingRepository} from "./booking/repository.js";
import {dayStart} from "./booking/policy.js";
import {staffAudit} from "./booking/staff-state.js";
import {codes} from "./booking/checkin-state.js";
import {digest,effectiveEligibility} from "./booking/automation-state.js";
import {readInitialMembership} from "./membership-status.js";
const fail=status=>({ok:false,status});
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const filters=["all","booked","attended","checked-out","no-show","excused","held-unpaid"];
const same=(a,b)=>a&&b&&a.staffId===b.staffId&&a.version===b.version;
export async function dispatchAdminAttendance({input,db,clock,resolveStaff,membershipCryptoFor,newId=randomUUID}){
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 const read=input?.action==="attendance",write=["mark-attendance","check-out"].includes(input?.action);
 if(read?(!exact(input,["action","day","page","filter"])||!Number.isInteger(input.page)||input.page<1||input.page>100||!filters.includes(input.filter)):write?(!exact(input,["action","bookingId","revision","requestId","reason"])||![input.bookingId,input.revision,input.requestId].every(id)||typeof input.reason!=="string"||input.reason!==input.reason.trim()||input.reason.length<3||input.reason.length>300||/[\x00-\x1f\x7f]/.test(input.reason)):true)return fail("INVALID_INPUT");
 if(write&&!actor.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 try{
 const repo=createSchedulingRepository({db,clock:clock.now});
 if(read){
  try{dayStart(input.day);}catch{return fail("INVALID_INPUT");}
  const snap=await repo.read(),fresh=await repo.read(),again=await resolveStaff();
  if(!same(actor,again))return fail("ADMIN_ACCESS_REQUIRED");
  if(snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))return fail("ATTENDANCE_CHANGED");
  const now=clock.now(),rows=snap.state.bookings.filter(b=>b.activity==="robotics"&&b.day===input.day&&b.bookingStatus!=="cancelled"&&(input.filter==="all"||b.bookingStatus===input.filter)).sort((a,b)=>a.startAt-b.startAt||a.bookingId.localeCompare(b.bookingId));
  const items=rows.slice((input.page-1)*10,input.page*10).map(b=>{const a=staffAudit(snap.state).find(a=>a.bookingId===b.bookingId&&["manual-attendance","verified-check-in"].includes(a.kind)),out=staffAudit(snap.state).find(a=>a.bookingId===b.bookingId&&a.kind==="checkout"),c=codes(snap.state).find(c=>c.bookingId===b.bookingId&&c.status!=="revoked");return {bookingId:b.bookingId,studentId:b.childId,revision:b.revision,startAt:b.startAt,endAt:b.endAt,status:b.bookingStatus,checkInAt:a?.at??null,checkOutAt:out?.at??null,checkInMethod:a?.kind??null,codeStatus:c?(c.status==="issued"&&now>=c.expiresAt?"expired":c.status):null};});
  return {ok:true,status:"ADMIN_ATTENDANCE",day:input.day,page:input.page,total:rows.length,observedAt:now,canRecord:actor.permissions?.includes("schedule:attendance")===true,items};
 }
 const kind=input.action==="mark-attendance"?"manual-attendance":"checkout",key=digest(["n5",actor.staffId,input.requestId]),fingerprint=digest(input);
 async function member(b,s){
  const crypto=await membershipCryptoFor(),child=await db.get("Children",b.childId),grant=await db.get("SandboxBillingState","membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",b.childId));
  if(child?.childId!==b.childId||child.accountStatus!=="preview-test"||ref(child.parentId)!==b.parentId||!grant)return null;
  const m=JSON.parse(grant.stateJson),account=await db.get("M1StudentAccounts",m.accountId);
  if(m.parentId!==b.parentId||account?.studentId!==b.childId||account.accountStatus!=="preview-test")return null;
  const verified=await readInitialMembership({db,crypto,clock,studentId:b.childId,accountId:m.accountId});
  return verified.status==="active"&&effectiveEligibility(s,{childId:b.childId,parentId:b.parentId},{membership:"active",deposit:"clear"},clock.now()).membership==="active"?verified.expiresAt:null;
 }
 for(let i=0;i<8;i++){
  const snap=await repo.read(),s=snap.state,audit=staffAudit(s),auth=await resolveStaff();if(!same(actor,auth)||!auth.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
  const prev=audit.find(a=>a.key===key);
  if(prev)return prev.fingerprint===fingerprint?{ok:true,status:"ATTENDANCE_RECORDED",bookingId:prev.bookingId,revision:prev.revision}:fail("REQUEST_ID_CONFLICT");
  const b=s.bookings.find(b=>b.bookingId===input.bookingId&&b.activity==="robotics");
  if(!b||b.revision!==input.revision)return fail("ATTENDANCE_CHANGED");
  const now=clock.now(),mark=kind==="manual-attendance";
  if(mark?(b.bookingStatus!=="booked"||now<b.startAt||now>=b.endAt):b.bookingStatus!=="attended")return fail("INVALID_ATTENDANCE_TRANSITION");
  const expiry=mark?await member(b,s):null;
  if(mark&&!expiry)return fail("MEMBERSHIP_REQUIRED");
  const expiryAgain=mark?await member(b,s):null,final=await resolveStaff(),at=clock.now();
  if(!same(actor,final)||!final.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
  if(mark&&(!expiryAgain||expiry!==expiryAgain||at>=expiryAgain||at<b.startAt||at>=b.endAt))return fail("MEMBERSHIP_REQUIRED");
  if(at<now)return fail("ATTENDANCE_CHANGED");
  const revision=newId(),next={...s,bookings:s.bookings.map(x=>x.bookingId===b.bookingId?{...x,bookingStatus:mark?"attended":"checked-out",revision,updatedAt:at}:x),n5:[...audit,{key,fingerprint,bookingId:b.bookingId,childId:b.childId,actorId:actor.staffId,kind,at,revision,reason:input.reason}]};
  if(Array.isArray(s.checkins))next.checkins=s.checkins.map(c=>c.bookingId===b.bookingId?{...c,status:"revoked",claimId:null,grantRevision:null,sessionDigest:null,validUntil:null,memberUntil:null}:c);
  const saved=await repo.compareAndSet(snap.version,next);if(saved.status==="conflict")continue;if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
  return {ok:true,status:"ATTENDANCE_RECORDED",bookingId:b.bookingId,revision};
 }
 return fail("ATTENDANCE_CHANGED");
 }catch{return fail("ATTENDANCE_UNAVAILABLE");}
}
