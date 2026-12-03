import {randomInt,randomUUID} from "node:crypto";
import {catalog} from "./student-progress-catalog.js";
import {projectLevelProgress} from "./level-progression.js";
import {view} from "./student-progress-read.js";
import {PROGRESS_COLLECTION} from "./student-progress.js";
import {readFinalLedger,saveFinalLedger,finalPasses,projectLevel,rubric,passRule} from "./final-assessment-ledger.js";
import {account,clean} from "./admin-students.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const levelOK=x=>Number.isInteger(x)&&x>=1&&x<=6,uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const fail=status=>({ok:false,status});
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
const publicAttempt=a=>a?{attemptId:a.attemptId,level:a.level,projectId:a.projectId,startedAt:a.startedAt,deadline:a.deadline,sessionEnd:a.sessionEnd,submittedAt:a.submittedAt,gradedAt:a.gradedAt,status:a.status,criteriaMet:a.checks?.filter(Boolean).length??null,criteriaTotal:rubric(a.level).length}:null;
const expired=(a,now)=>a.status==="started"&&(now>=a.sessionEnd||a.level>1&&now>a.deadline);
const visible=(a,now)=>publicAttempt(a&&expired(a,now)?{...a,status:"expired"}:a);
const response=(level,a,now)=>({ok:true,status:"FINAL_ASSESSMENT",level,observedAt:now,attempt:visible(a,now)});
async function coursework(db,id,l){const p=view(await db.get(PROGRESS_COLLECTION,"m1-"+id+"-robot"),id,"robot");return projectLevelProgress(p,{verifiedFinalLevels:finalPasses(l)});}
export async function studentFinalAssessment({input,db,clock,resolveStudent,resolveActive,learningStatus,pick=randomInt,newId=randomUUID}){
 const read=input?.action==="nickname-final-status",start=input?.action==="nickname-final-start",submit=input?.action==="nickname-final-submit";
 if(!(read||start||submit)||!(submit?exact(input,["action","level","attemptId"])&&uuid(input.attemptId):exact(input,["action","level"]))||!levelOK(input.level))return fail("INVALID_INPUT");
 try{
 const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const id=a.studentId,level=input.level;
 const still=async()=>{const x=await resolveStudent();return actorOK(x)&&x.studentId===id;};
 for(let i=0;i<8;i++){
  const l=await readFinalLedger(db,id),now=clock.now(),old=l.attempts.filter(x=>x.level===level).at(-1);
  if(read){if(!await still())return fail("STUDENT_AUTH_REQUIRED");if((await readFinalLedger(db,id)).version!==l.version)continue;return response(level,old,now);}
  const active=await resolveActive(),session=await learningStatus();
  if(!actorOK(active)||active.studentId!==id||session?.status!=="LEARNING_RUNNING"||!Number.isSafeInteger(session.endsAt)||session.endsAt<=now)return fail("LEARNING_SESSION_REQUIRED");
  const p=await coursework(db,id,l),r=p.levels[level-1];
  if(r.status==="locked")return fail("LEVEL_LOCKED");
  if(!r.courseworkComplete)return fail("COURSEWORK_REQUIRED");
  if(old?.status==="passed")return response(level,old,now);
  let next,attempts=l.attempts.map(x=>expired(x,now)?{...x,status:"expired"}:x);
  if(start){
   if(old&&["started","submitted"].includes(old.status)&&!expired(old,now))return response(level,old,now);
   if(attempts.some(x=>["started","submitted"].includes(x.status)))return fail("FINAL_ATTEMPT_PENDING");
   if(attempts.length>=60)return fail("FINAL_ATTEMPT_LIMIT");
   const pool=catalog.building.filter(x=>projectLevel(x)===level),at=clock.now();
   if(at>=session.endsAt)return fail("LEARNING_SESSION_REQUIRED");
   next={attemptId:newId(),level,projectId:pool[pick(pool.length)],startedAt:at,deadline:Math.min(at+900000,session.endsAt),sessionEnd:session.endsAt,submittedAt:null,gradedAt:null,staffId:null,checks:null,status:"started"};
   attempts.push(next);
  }else{
   if(!old||old.attemptId!==input.attemptId)return fail("FINAL_ATTEMPT_NOT_FOUND");
   if(old.status==="submitted"||old.status==="failed")return response(level,old,now);
   const at=clock.now();if(old.status!=="started"||expired(old,at))return fail("FINAL_ATTEMPT_EXPIRED");
   next={...old,submittedAt:at,status:"submitted"};attempts=attempts.map(x=>x.attemptId===old.attemptId?next:x);
  }
  const fresh=await resolveActive(),current=await learningStatus();
  if(!actorOK(fresh)||fresh.studentId!==id||current?.status!=="LEARNING_RUNNING"||clock.now()>=current.endsAt||current.endsAt!==session.endsAt||!await still())return fail("LEARNING_SESSION_REQUIRED");
  if(!await saveFinalLedger(db,id,l,attempts))continue;
  return response(level,next,clock.now());
 }
 return fail("FINAL_CHANGED");
 }catch{return fail("FINAL_UNAVAILABLE");}
}
export async function dispatchAdminFinal({input,db,clock,resolveStaff}){
 const staff=await resolveStaff();if(!staff)return fail("ADMIN_ACCESS_REQUIRED");
 const read=input?.action==="final-assessments",grade=input?.action==="grade-final";
 if(!(read||grade)||!(read?exact(input,["action","accountId"]):exact(input,["action","accountId","attemptId","checks"])&&uuid(input.attemptId)&&Array.isArray(input.checks)&&input.checks.length>=4&&input.checks.length<=5&&input.checks.every(x=>typeof x==="boolean"))||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 if(grade&&!staff.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 try{
 const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());
 const still=async()=>{const s=await resolveStaff();return s?.staffId===staff.staffId&&s.version===staff.version&&(!grade||s.permissions?.includes("schedule:attendance"))&&JSON.stringify(a)===JSON.stringify(await account(db,input.accountId));};
 for(let i=0;i<8;i++){
  const l=await readFinalLedger(db,a.studentId),now=clock.now();
  if(read){if(!await still())return fail("ADMIN_ACCESS_REQUIRED");if((await readFinalLedger(db,a.studentId)).version!==l.version)continue;return {ok:true,status:"ADMIN_FINAL_ASSESSMENTS",accountId:input.accountId,canGrade:staff.permissions?.includes("schedule:attendance")===true,attempts:l.attempts.map(x=>visible(x,now)).reverse()};}
  const old=l.attempts.find(x=>x.attemptId===input.attemptId);if(!old)return fail("FINAL_ATTEMPT_NOT_FOUND");
  if(input.checks.length!==rubric(old.level).length)return fail("INVALID_INPUT");
  if(["passed","failed"].includes(old.status))return JSON.stringify(old.checks)===JSON.stringify(input.checks)&&await still()?{ok:true,status:"FINAL_GRADED",attempt:publicAttempt(old)}:fail("FINAL_ALREADY_GRADED");
  if(old.status!=="submitted")return fail("FINAL_NOT_SUBMITTED");
  const p=await coursework(db,a.studentId,l),r=p.levels[old.level-1];if(r.status==="locked"||!r.courseworkComplete)return fail("COURSEWORK_REQUIRED");
  const next={...old,checks:[...input.checks],staffId:staff.staffId,gradedAt:clock.now(),status:passRule({...old,checks:input.checks})?"passed":"failed"};
  if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
  if(!await saveFinalLedger(db,a.studentId,l,l.attempts.map(x=>x.attemptId===old.attemptId?next:x)))continue;
  return {ok:true,status:"FINAL_GRADED",attempt:publicAttempt(next)};
 }
 return fail("FINAL_CHANGED");
 }catch{return fail("FINAL_UNAVAILABLE");}
}
