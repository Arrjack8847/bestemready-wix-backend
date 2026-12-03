// L4: private, staff-observed grades for individual building projects; distinct from L3.
import {randomUUID,randomBytes} from "node:crypto";
import {catalog} from "./student-progress-catalog.js";
import {view} from "./student-progress-read.js";
import {PROGRESS_COLLECTION} from "./student-progress.js";
import {account,clean} from "./admin-students.js";
const collection="SandboxBillingState",scope="m1-l4-practical-v1",key=id=>"l4-practical-"+id,building=new Set(catalog.building);
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const idOK=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x),uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x),time=x=>Number.isSafeInteger(x)&&x>0;
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&idOK(a.studentId);
const fail=status=>({ok:false,status});
export const criteria=["assembly","components","functionality","explanation"];
const scoreOK=x=>exact(x,criteria)&&criteria.every(k=>Number.isInteger(x[k])&&x[k]>=0&&x[k]<=5);
const feedbackOK=x=>typeof x==="string"&&x===x.trim()&&x.length<=240&&!/[\x00-\x1f\x7f]/.test(x);
const total=x=>criteria.reduce((n,k)=>n+x[k],0);
export function decodePractical(row,id){
 if(!idOK(id))throw Error("INVALID_STUDENT");
 if(row===null)return {version:null,attempts:[]};
 if(row.environment!=="sandbox-qa"||!(/^[a-f0-9]{32}$/.test(row.stateVersion??""))||typeof row.stateJson!=="string"||row.stateJson.length>300000)throw Error("INVALID_PRACTICAL_LEDGER");
 const s=JSON.parse(row.stateJson);
 if(s.scope!==scope||s.studentId!==id||s.catalogRevision!==catalog.source||!Array.isArray(s.attempts)||s.attempts.length>600||new Set(s.attempts.map(x=>x.attemptId)).size!==s.attempts.length)throw Error("INVALID_PRACTICAL_LEDGER");
 const pending=new Set(),passed=new Set();
 for(const a of s.attempts){
  if(!exact(a,["attemptId","projectId","submittedAt","gradedAt","staffId","scores","feedback","status"])||!uuid(a.attemptId)||!building.has(a.projectId)||!time(a.submittedAt)||pending.has(a.projectId)||passed.has(a.projectId))throw Error("INVALID_PRACTICAL_ATTEMPT");
  if(a.status==="submitted"){if(a.gradedAt!==null||a.staffId!==null||a.scores!==null||a.feedback!==null)throw Error("INVALID_PRACTICAL_ATTEMPT");pending.add(a.projectId);continue;}
  if(!["passed","retry"].includes(a.status)||!time(a.gradedAt)||a.gradedAt<a.submittedAt||!/^staff-[a-z0-9-]{10,64}$/.test(a.staffId??"")||!scoreOK(a.scores)||!feedbackOK(a.feedback)||(a.status==="passed")!==(total(a.scores)>=16))throw Error("INVALID_PRACTICAL_GRADE");
  if(a.status==="passed")passed.add(a.projectId);
 }
 return {version:row.stateVersion,attempts:s.attempts};
}
export const readPractical=(db,id)=>db.get(collection,key(id)).then(r=>decodePractical(r,id));
async function save(db,id,l,attempts){
 const row={environment:"sandbox-qa",stateVersion:randomBytes(16).toString("hex"),stateJson:JSON.stringify({scope,studentId:id,catalogRevision:catalog.source,attempts})};
 decodePractical(row,id);const won=l.version===null?await db.insert(collection,key(id),row):await db.replaceIfVersion(collection,key(id),l.version,row);
 if(won!==true)return false;
 const saved=await readPractical(db,id);if(saved.version!==row.stateVersion||JSON.stringify(saved.attempts)!==JSON.stringify(attempts))throw Error("WRITE_UNCONFIRMED");return true;
}
const expose=a=>({attemptId:a.attemptId,projectId:a.projectId,submittedAt:a.submittedAt,gradedAt:a.gradedAt,scores:a.scores,feedback:a.feedback,status:a.status,total:a.scores?total(a.scores):null});
export async function studentPractical({input,db,clock,resolveStudent,resolveProject,newId=randomUUID}){
 const read=input?.action==="nickname-practical-status",submit=input?.action==="nickname-practical-submit";
 if(!(read||submit)||!exact(input,["action","projectId"])||!building.has(input.projectId))return fail("INVALID_INPUT");
 try{
 const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const id=a.studentId,projectId=input.projectId;
 const still=async()=>{const b=await resolveStudent();return actorOK(b)&&b.studentId===id;};
 for(let i=0;i<8;i++){
  const l=await readPractical(db,id),old=l.attempts.filter(x=>x.projectId===projectId).at(-1);
  if(read){if(!await still())return fail("STUDENT_AUTH_REQUIRED");if((await readPractical(db,id)).version!==l.version)continue;return {ok:true,status:"PRACTICAL_STATUS",projectId,attempt:old?expose(old):null};}
  const active=await resolveProject();if(!actorOK(active)||active.studentId!==id)return fail("PROJECT_ACCESS_REQUIRED");
  const p=view(await db.get(PROGRESS_COLLECTION,"m1-"+id+"-robot"),id,"robot");if(!p.completedProjectIds.includes(projectId))return fail("BUILD_COMPLETION_REQUIRED");
  if(old&&["submitted","passed"].includes(old.status))return {ok:true,status:"PRACTICAL_STATUS",projectId,attempt:expose(old)};
  if(l.attempts.length>=600)return fail("PRACTICAL_LIMIT");
  const next={attemptId:newId(),projectId,submittedAt:clock.now(),gradedAt:null,staffId:null,scores:null,feedback:null,status:"submitted"};
  const fresh=await resolveProject();if(!actorOK(fresh)||fresh.studentId!==id||!await still())return fail("PROJECT_ACCESS_REQUIRED");
  if(!await save(db,id,l,[...l.attempts,next]))continue;
  return {ok:true,status:"PRACTICAL_STATUS",projectId,attempt:expose(next)};
 }
 return fail("PRACTICAL_CHANGED");
 }catch{return fail("PRACTICAL_UNAVAILABLE");}
}
export async function dispatchAdminPractical({input,db,clock,resolveStaff}){
 const staff=await resolveStaff();if(!staff)return fail("ADMIN_ACCESS_REQUIRED");
 const read=input?.action==="practical-assessments",grade=input?.action==="grade-practical";
 if(!(read||grade)||!/^s1-[a-f0-9]{64}$/.test(input.accountId??"")||!(read?exact(input,["action","accountId","page"])&&Number.isInteger(input.page)&&input.page>=1&&input.page<=60:exact(input,["action","accountId","attemptId","scores","feedback"])&&uuid(input.attemptId)&&scoreOK(input.scores)&&feedbackOK(input.feedback)))return fail("INVALID_INPUT");
 if(grade&&!staff.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 try{
 const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());
 const still=async()=>{const s=await resolveStaff();return s?.staffId===staff.staffId&&s.version===staff.version&&(!grade||s.permissions?.includes("schedule:attendance"))&&JSON.stringify(a)===JSON.stringify(await account(db,input.accountId));};
 for(let i=0;i<8;i++){
  const l=await readPractical(db,a.studentId);
  if(read){if(!await still())return fail("ADMIN_ACCESS_REQUIRED");if((await readPractical(db,a.studentId)).version!==l.version)continue;const ordered=[...l.attempts].sort((x,y)=>Number(y.status==="submitted")-Number(x.status==="submitted")||y.submittedAt-x.submittedAt||x.attemptId.localeCompare(y.attemptId));return {ok:true,status:"ADMIN_PRACTICAL_ASSESSMENTS",accountId:input.accountId,page:input.page,total:ordered.length,canGrade:staff.permissions?.includes("schedule:attendance")===true,items:ordered.slice((input.page-1)*10,input.page*10).map(expose)};}
  const old=l.attempts.find(x=>x.attemptId===input.attemptId);if(!old)return fail("PRACTICAL_NOT_FOUND");
  if(old.status!=="submitted")return criteria.every(k=>old.scores[k]===input.scores[k])&&old.feedback===input.feedback&&await still()?{ok:true,status:"PRACTICAL_GRADED",attempt:expose(old)}:fail("PRACTICAL_ALREADY_GRADED");
  const p=view(await db.get(PROGRESS_COLLECTION,"m1-"+a.studentId+"-robot"),a.studentId,"robot");if(!p.completedProjectIds.includes(old.projectId))return fail("BUILD_COMPLETION_REQUIRED");
  const next={...old,gradedAt:clock.now(),staffId:staff.staffId,scores:{...input.scores},feedback:input.feedback,status:total(input.scores)>=16?"passed":"retry"};
  if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
  if(!await save(db,a.studentId,l,l.attempts.map(x=>x.attemptId===old.attemptId?next:x)))continue;
  return {ok:true,status:"PRACTICAL_GRADED",attempt:expose(next)};
 }
 return fail("PRACTICAL_CHANGED");
 }catch{return fail("PRACTICAL_UNAVAILABLE");}
}
