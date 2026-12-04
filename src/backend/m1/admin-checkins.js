// A6: bind the reused code service to the actual private Wix account and membership records.
import {createSchedulingRepository} from "./booking/repository.js";
import {createCombinedCheckin} from "./booking/checkin-service.js";
import {createClassroomEngine} from "./booking/classroom-session.js";
import {createClassroomCodeEngine,classroomCodeFor} from "./booking/classroom-code.js";
export const classroomCodeSecret=crypto=>crypto.identityDigest("m1-classroom-code-key-v1","classroom@example.invalid");
export const checkinPassSecret=crypto=>crypto.identityDigest("m1-a6-checkin-key-v1","checkin@example.invalid");
import {readInitialMembership} from "./membership-status.js";
import {codes} from "./booking/checkin-state.js";
import {revokeCheckin} from "./booking/checkin-service.js";
import {digest} from "./booking/automation-state.js";
import {dayStart} from "./booking/policy.js";
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=status=>({ok:false,status});
export function checkinContext({db,clock,crypto,resolveStaff=async()=>null,resolveStudent=async()=>null}){
 const repository=createSchedulingRepository({db,clock:clock.now});
 async function readOwner(childId,parentId){
  // CI2: these independent authoritative reads share one round of I/O.
  const [c,g]=await Promise.all([
   db.get("Children",childId),
   db.get("SandboxBillingState","membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",childId))
  ]);
  // SC2: resolve the parent from the authoritative child record for walk-ins.
  if(parentId===undefined)parentId=ref(c?.parentId);
  if(!/^qa-j2-[a-f0-9]{64}$/.test(parentId??"")||c?.childId!==childId||ref(c.parentId)!==parentId||c.accountStatus!=="preview-test"||typeof c.stateVersion!=="string"||!g||g.environment!=="sandbox-qa")return null;
  const m=JSON.parse(g.stateJson);if(m.parentId!==parentId||m.studentId!==childId||!/^s1-[a-f0-9]{64}$/.test(m.accountId??""))return null;
  const a=await db.get("M1StudentAccounts",m.accountId);
  if(a?.studentId!==childId||a.accountStatus!=="preview-test"||typeof a.stateVersion!=="string")return null;
  return {childId,parentId,accountId:m.accountId,stateVersion:digest([c.stateVersion,a.stateVersion,g.stateVersion])};
 }
 async function readEligibility(o){
  const m=await readInitialMembership({db,crypto,clock,studentId:o.childId,accountId:o.accountId});
  return {membership:m.status==="active"?"active":"inactive",validUntil:m.expiresAt};
 }
 return {repository,readOwner,readEligibility,service:createCombinedCheckin({repository,resolveStaff,resolveStudent,readOwner,readEligibility,secret:checkinPassSecret(crypto),clock:clock.now})};
}
// Internal composition for CI-N2; dispatcher routes remain unchanged.
export function classroomContext({db,clock,crypto,resolveStaff}){
 const repository=createSchedulingRepository({db,clock:clock.now});
 const secret=classroomCodeSecret(crypto);
 return {repository,lifecycle:createClassroomEngine({repository,resolveStaff,clock:clock.now,codeFor:(id,history)=>classroomCodeFor(secret,id,history)}),codes:createClassroomCodeEngine({repository,resolveStaff,secret,clock:clock.now})};
}
export async function dispatchAdminCheckins({input,db,clock,resolveStaff,membershipCryptoFor}){
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 const read=input?.action==="checkins",issue=input?.action==="issue-checkin",revoke=input?.action==="revoke-checkin";
 if(read?(!exact(input,["action","day","page"])||!Number.isInteger(input.page)||input.page<1||input.page>100):issue||revoke?(!exact(input,["action","bookingId","revision"])||!id(input.bookingId)||!id(input.revision)):true)return fail("INVALID_INPUT");
 if(!read&&!actor.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 // Return the exact fresh actor that passed the version comparison, not a second unchecked resolution.
 const currentActor=async()=>{const a=await resolveStaff();return a?.staffId===actor.staffId&&a.version===actor.version?a:null;};
 const still=async()=>Boolean(await currentActor());
 try{
 const repository=createSchedulingRepository({db,clock:clock.now});
 if(read){
  try{dayStart(input.day);}catch{return fail("INVALID_INPUT");}
  const snap=await repository.read(),fresh=await repository.read(),now=clock.now();
  if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
  if(snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))return fail("CHECKINS_CHANGED");
  const rows=snap.state.bookings.filter(b=>b.activity==="robotics"&&b.day===input.day&&b.bookingStatus!=="cancelled").sort((a,b)=>a.startAt-b.startAt||a.bookingId.localeCompare(b.bookingId));
  return {ok:true,status:"ADMIN_CHECKINS",day:input.day,page:input.page,total:rows.length,observedAt:now,canIssue:actor.permissions?.includes("schedule:attendance")===true,items:rows.slice((input.page-1)*10,input.page*10).map(b=>{const c=codes(snap.state).find(c=>c.bookingId===b.bookingId&&c.status!=="revoked");return {bookingId:b.bookingId,revision:b.revision,studentId:b.childId,startAt:b.startAt,endAt:b.endAt,status:b.bookingStatus,codeStatus:c?(c.status==="issued"&&now>=c.expiresAt?"expired":c.status):null,expiresAt:c?.expiresAt??null};})};
 }
 if(issue){
  const {service}=checkinContext({db,clock,crypto:await membershipCryptoFor(),resolveStaff:currentActor});
  const snap=await repository.read(),b=snap.state.bookings.find(b=>b.bookingId===input.bookingId&&b.revision===input.revision&&b.activity==="robotics");
  if(!b)return fail("CHECKINS_CHANGED");
  const result=await service.issue(null,{bookingId:b.bookingId,revision:b.revision,childId:b.childId});
  return result.ok?result:fail("CHECKIN_REFUSED");
 }
 for(let i=0;i<8;i++){
  const snap=await repository.read(),b=snap.state.bookings.find(b=>b.bookingId===input.bookingId&&b.revision===input.revision&&b.activity==="robotics");
  if(!b)return fail("CHECKINS_CHANGED");if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
  const active=codes(snap.state).find(c=>c.bookingId===b.bookingId&&c.status!=="revoked");
  if(!active)return {ok:true,status:"CHECKIN_REVOKED",bookingId:b.bookingId};
  const result=await repository.compareAndSet(snap.version,{...snap.state,checkins:codes(snap.state).map(c=>c.id===active.id?revokeCheckin(c):c)});
  if(result.status==="conflict")continue;return result.status==="committed"?{ok:true,status:"CHECKIN_REVOKED",bookingId:b.bookingId}:fail("COMMIT_UNCONFIRMED");
 }
 return fail("CHECKINS_CHANGED");
 }catch{return fail("CHECKINS_UNAVAILABLE");}
}
