// M1.2 only: create and confirm an empty private per-student, per-course record.
// Course activity and percentage calculation belong to M1.3. Never overwrite an existing record.
import {randomBytes} from "crypto";
export const PROGRESS_COLLECTION="M1StudentProgress";
const validStudent=id=>typeof id==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(id);
export const validCourse=course=>course==="robot"||course==="drone";
const validVersion=v=>typeof v==="string"&&/^[a-f0-9]{32}$/.test(v);
const validIds=v=>Array.isArray(v)&&v.every(id=>typeof id==="string"&&id.length>0&&id.length<=128)&&new Set(v).size===v.length;
const validRow=(row,id,course)=>row?.studentId===id&&row.course===course&&row.schemaVersion===1&&validVersion(row.stateVersion)&&validIds(row.completedLessonIds)&&validIds(row.completedProjectIds)&&typeof row.currentLessonId==="string"&&row.currentLessonId.length<=128&&Array.isArray(row.quizResults)&&(row.completionPercent==null||(Number.isFinite(row.completionPercent)&&row.completionPercent>=0&&row.completionPercent<=100))&&(row.lastActivityAt==null||(Number.isSafeInteger(row.lastActivityAt)&&row.lastActivityAt>0));
const denied=()=>({ok:false,status:"STUDENT_AUTH_REQUIRED"});
const unavailable=()=>({ok:false,status:"PROGRESS_UNAVAILABLE"});
export async function ensureStudentProgress({db,resolveStudent,course,newVersion=()=>randomBytes(16).toString("hex")}){
 if(!validCourse(course))return {ok:false,status:"INVALID_INPUT"};
 try{
  const actor=await resolveStudent();
  if(actor?.role!=="student"||actor.environment!=="private-preview"||!validStudent(actor.studentId))return denied();
  const studentId=actor.studentId,recordId="m1-"+studentId+"-"+course;
  const stillAuthorized=async()=>{const fresh=await resolveStudent();return fresh?.role==="student"&&fresh.environment==="private-preview"&&fresh.studentId===studentId;};
  const existing=await db.get(PROGRESS_COLLECTION,recordId);
  if(existing!==null){
   if(!validRow(existing,studentId,course))return unavailable();
   if(!await stillAuthorized())return denied();
   return {ok:true,status:"PROGRESS_READY",course};
  }
  const row={studentId,course,schemaVersion:1,stateVersion:newVersion(),completedLessonIds:[],currentLessonId:"",completedProjectIds:[],quizResults:[]};
  if(!validVersion(row.stateVersion))return unavailable();
  if(!await stillAuthorized())return denied();
  const inserted=await db.insert(PROGRESS_COLLECTION,recordId,row);
  if(inserted!==true&&inserted!==false)return unavailable();
  const saved=await db.get(PROGRESS_COLLECTION,recordId);
  if(!validRow(saved,studentId,course))return unavailable();
  if(inserted===true&&saved.stateVersion!==row.stateVersion)return unavailable();
  if(!await stillAuthorized())return denied();
  return {ok:true,status:"PROGRESS_READY",course};
 }catch{return unavailable();}
}
