// A13: bounded, read-only projection of validated evidence. Never returns free-text reasons, PINs, provider IDs or code/session digests.
import {digest} from "./booking/automation-state.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {staffAudit} from "./booking/staff-state.js";
import {codes} from "./booking/checkin-state.js";
import {manualActions} from "./booking/manual-actions.js";
import {extensions} from "./booking/learning-extensions.js";
import {learningAudit} from "./booking/learning-audit.js";
import {reviews,refundCases} from "./booking/refund-review.js";
import {account,clean} from "./admin-students.js";
import {nicknameRecordId} from "./student-registration.js";
import {readPractical} from "./practical-assessment.js";
import {readFinalLedger} from "./final-assessment-ledger.js";
import {readRecoveryAudit} from "./pin-recovery.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status}),staff=x=>typeof x==="string"&&/^staff-[a-z0-9-]{10,64}$/.test(x),nick=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(x);
export const categories=["all","booking","attendance","checkin","learning","finance","centre","academic","recovery"];
const permit=a=>a?.permissions?.includes("schedule:read")&&a.permissions.includes("reports:export");
const has=(a,p)=>a?.permissions?.includes(p)===true;
const ref=(kind,id)=>digest(["a13-subject",kind,id]);
export function activityEvent(category,action,at,actor,targetType,targetId,eventId,evidence="recorded"){
 if(!Number.isSafeInteger(at)||at<=0||!categories.includes(category)||category==="all")throw Error("INVALID_AUDIT_TIME");
 return {id:digest(["a13-event",category,action,eventId]),category,action,at,staffId:staff(actor)?actor:null,subject:ref(targetType,targetId),evidence};
}
export function projectSchedulingAudit(s,a,studentId=null){
 const rows=[],add=(category,action,at,actor,kind,target,eventId,evidence)=>rows.push(activityEvent(category,action,at,actor,kind,target,eventId,evidence)),booking=id=>s.bookings.find(b=>b.bookingId===id),matches=id=>studentId===null||booking(id)?.childId===studentId;
 for(const x of staffAudit(s))if(matches(x.bookingId)){
  // Verified check-in is a student action; actorId is a code ID, not a staff principal.
  if(x.kind==="verified-check-in")add("attendance",x.kind,x.at,null,"booking",x.bookingId,x.key);
  else add(x.kind==="walk-in"?"booking":"attendance",x.kind,x.at,x.actorId,"booking",x.bookingId,x.key);
 }
 for(const x of codes(s))if(matches(x.bookingId))add("checkin","checkin-issued",x.issuedAt,x.issuerId,"booking",x.bookingId,x.id);
 for(const x of manualActions(s))if(matches(x.bookingId))add("booking",x.previousBookingId===null?"manual-booking-created":"manual-booking-rescheduled",x.at,x.staffId,"booking",x.bookingId,x.key);
 for(const x of extensions(s))if(matches(x.bookingId))add("learning","learning-extended",x.at,x.staffId,"booking",x.bookingId,x.key);
 for(const x of learningAudit(s))if(matches(x.bookingId))add("learning",x.kind,x.at,x.staffId,"booking",x.bookingId,x.key);
 for(const x of s.learning??[])if(matches(x.bookingId)){
  // Legacy authorization staffId can be overwritten by reauthorization; don't misattribute old events.
  if(!learningAudit(s).some(y=>y.bookingId===x.bookingId&&y.kind==="authorize-learning"&&y.at===x.authorizedAt))add("learning","legacy-learning-authorized",x.authorizedAt,null,"booking",x.bookingId,x.bookingId,"legacy-unattributed");
  if(x.endedAt!==null&&!learningAudit(s).some(y=>y.bookingId===x.bookingId&&y.kind==="end-learning"))add("learning","legacy-learning-ended",x.endedAt,null,"booking",x.bookingId,x.bookingId,"legacy-unattributed");
 }
 if(has(a,"finance:read")){
  const cases=refundCases(s);
  for(const x of reviews(s)){const c=cases.find(c=>c.id===x.caseId);if(c&&(studentId===null||c.childId===studentId))add("finance","refund-"+x.decision,x.at,x.staffId,"refund",x.caseId,x.caseId);}
  for(const x of s.refunds??[])if(studentId===null||x.childId===studentId)add("finance","refund-settled",x.at,x.staffId,"refund-receipt",x.receiptId,x.eventKey);
 }
 if(studentId===null)for(const [key,label] of [["centreHours","hours-updated"],["centreCapacity","capacity-updated"],["centreClosures","closures-updated"],["instructors","instructors-updated"],["equipment","equipment-updated"]]){
  const x=s[key];if(x)add("centre",label,x.updatedAt,x.staffId,"configuration",key,x.revision,"latest-only");
 }
 return rows;
}
export async function adminActivity({input,db,clock,resolveStaff,membershipCryptoFor,pageSize=20}){
 if(!exact(input,["action","page","category","days","nickname"])||input.action!=="admin-activity"||!Number.isInteger(input.page)||input.page<1||input.page>1000||!categories.includes(input.category)||![7,30,90].includes(input.days)||!(input.nickname===""||nick(input.nickname)))return fail("INVALID_INPUT");
 try{
 const a=await resolveStaff();if(!permit(a))return fail("ADMIN_ACCESS_REQUIRED");
 if(input.category==="finance"&&!has(a,"finance:read")||input.category==="recovery"&&!has(a,"accounts:recover"))return fail("ADMIN_ACCESS_REQUIRED");
 if(["academic","recovery"].includes(input.category)&&!input.nickname)return fail("ACTIVITY_STUDENT_REQUIRED");
 const repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read(),now=clock.now(),accountId=input.nickname?nicknameRecordId(input.nickname):null;
 const student=accountId?await account(db,accountId):null;if(accountId&&!student)return fail("STUDENT_NOT_FOUND");if(student)clean(student,now);
 const rows=projectSchedulingAudit(snap.state,a,student?.studentId??null);
 if(student){
 const read=async()=>{const [p,f]=await Promise.all([readPractical(db,student.studentId),readFinalLedger(db,student.studentId)]);return {p,f};};
 const academic=await read();for(const x of academic.p.attempts)if(x.gradedAt!==null)rows.push(activityEvent("academic","practical-graded",x.gradedAt,x.staffId,"assessment",x.attemptId,x.attemptId));
 for(const x of academic.f.attempts)if(x.gradedAt!==null)rows.push(activityEvent("academic","final-graded",x.gradedAt,x.staffId,"assessment",x.attemptId,x.attemptId));
 if(JSON.stringify(academic)!==JSON.stringify(await read()))return fail("ACTIVITY_CHANGED");
 if(has(a,"accounts:recover")){
 const crypto=await membershipCryptoFor(),r=await readRecoveryAudit({db,crypto,clock,accountId});
 for(const x of r)rows.push(activityEvent("recovery","pin-recovery-approved",x.approvedAt,x.staffId,"account",accountId,x.requestId));
 }
 if(JSON.stringify(student)!==JSON.stringify(await account(db,accountId)))return fail("ACTIVITY_CHANGED");
 }
 const fresh=await repo.read(),b=await resolveStaff();if(!permit(b)||b.staffId!==a.staffId||b.version!==a.version||JSON.stringify(b.permissions)!==JSON.stringify(a.permissions))return fail("ADMIN_ACCESS_REQUIRED");
 if(fresh.version!==snap.version||JSON.stringify(fresh.state)!==JSON.stringify(snap.state))return fail("ACTIVITY_CHANGED");
 if(rows.some(x=>x.at>now)||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error("INVALID_ACTIVITY");
 const from=now-input.days*86400000,filtered=rows.filter(x=>x.at>=from&&(input.category==="all"||x.category===input.category)).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
 return {ok:true,status:"ADMIN_ACTIVITY",page:input.page,total:filtered.length,days:input.days,category:input.category,nickname:student?.nickname??"",observedAt:now,items:filtered.slice((input.page-1)*pageSize,input.page*pageSize)};
 }catch{return fail("ACTIVITY_UNAVAILABLE");}
}
