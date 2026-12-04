import {randomBytes} from "crypto";
import {ensureStudentProgress,PROGRESS_COLLECTION} from "./student-progress.js";
import {readResumeActivity} from "./resume-activity.js";
import {completionTimes} from "./completion-times.js";
import {catalog} from "./student-progress-catalog.js";
const learning=new Set(catalog.learning),building=new Set(catalog.building),reference=new Set(catalog.reference);
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const fail=status=>({ok:false,status});
const validActor=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId);
export function validateEvent(course,e){
 if(course!=="robot"||!e||typeof e.projectId!=="string")return false;
 if(e.kind==="quiz")return exact(e,["kind","projectId","attemptId","score"])&&learning.has(e.projectId)&&uuid(e.attemptId)&&Number.isInteger(e.score)&&e.score>=0&&e.score<=5;
 if(!["visit","finish"].includes(e.kind)||!(exact(e,["kind","projectId","mode"])||e.kind==="visit"&&exact(e,["kind","projectId","mode","position"])&&Number.isSafeInteger(e.position)&&e.position>=1&&e.position<=10000))return false;
 return e.mode==="learning"?learning.has(e.projectId):e.mode==="building"?building.has(e.projectId)||reference.has(e.projectId):false;
}
export async function saveLearningActivity({db,resolveStudent,course,event,clock=Date.now,newVersion=()=>randomBytes(16).toString("hex")}){
 if(!validateEvent(course,event))return fail("INVALID_INPUT");
 try{
  const actor=await resolveStudent();if(!validActor(actor))return fail("STUDENT_AUTH_REQUIRED");
  const studentId=actor.studentId,id="m1-"+studentId+"-"+course;
  const recheck=async()=>{const a=await resolveStudent();return validActor(a)&&a.studentId===studentId?a:null};
  const ready=await ensureStudentProgress({db,resolveStudent:recheck,course,newVersion});if(!ready.ok)return ready;
  for(let i=0;i<8;i++){
   if(!await recheck())return fail("STUDENT_AUTH_REQUIRED");
   const row=await db.get(PROGRESS_COLLECTION,id);
   if(row?.studentId!==studentId||row.course!==course||row.schemaVersion!==1||!Array.isArray(row.completedLessonIds)||!Array.isArray(row.completedProjectIds)||!Array.isArray(row.quizResults)||typeof row.stateVersion!=="string")return fail("PROGRESS_UNAVAILABLE");
   const lessons=new Set(row.completedLessonIds),projects=new Set(row.completedProjectIds),quizzes=[...row.quizResults],times=completionTimes(row);
   if([...lessons].some(id=>!learning.has(id))||[...projects].some(id=>!building.has(id)))return fail("PROGRESS_UNAVAILABLE");
   const now=clock();if(!Number.isSafeInteger(now)||now<=0)return fail("PROGRESS_UNAVAILABLE");
   if(event.kind==="quiz"){
    const existing=quizzes.find(q=>q.attemptId===event.attemptId);
    if(existing){if(existing.projectId!==event.projectId||existing.score!==event.score)return fail("INVALID_INPUT");if(!await recheck())return fail("STUDENT_AUTH_REQUIRED");return {ok:true,status:"PROGRESS_SAVED"};}
    if(quizzes.length>=1000)return fail("PROGRESS_CAPACITY");
    quizzes.push({attemptId:event.attemptId,projectId:event.projectId,score:event.score,total:5,scorePercent:event.score*20,status:event.score>=4?"reported-pass":"reported-retry",verification:"client-reported",submittedAt:clock()});
   }
   if(event.kind==="finish"){
    if(event.mode==="learning"&&!lessons.has(event.projectId)){lessons.add(event.projectId);times["learning:"+event.projectId]=now;}
    if(event.mode==="building"&&building.has(event.projectId)&&!projects.has(event.projectId)){projects.add(event.projectId);times["building:"+event.projectId]=now;}
   }
   const previous=readResumeActivity(row);
   const resumeActivity=event.kind==="quiz"?null:{projectId:event.projectId,mode:event.mode,kind:event.kind,...(event.kind==="visit"&&event.position!==undefined?{position:event.position}:event.kind==="visit"&&previous?.kind==="visit"&&previous.projectId===event.projectId&&previous.mode===event.mode&&previous.position!==undefined?{position:previous.position}:{})};
   const next={studentId,course,schemaVersion:1,stateVersion:newVersion(),completedLessonIds:[...lessons],currentLessonId:event.projectId,completedProjectIds:[...projects],quizResults:quizzes,completionTimes:times,...(resumeActivity?{resumeActivity}:{}),completionPercent:Math.round(100*([...lessons].filter(x=>learning.has(x)).length+[...projects].filter(x=>building.has(x)).length)/(learning.size+building.size)),lastActivityAt:Math.max(row.lastActivityAt??0,now)};
   if(!await recheck())return fail("STUDENT_AUTH_REQUIRED");
   const won=await db.replaceIfVersion(PROGRESS_COLLECTION,id,row.stateVersion,next);
   if(won===false)continue;if(won!==true)return fail("PROGRESS_UNAVAILABLE");
   const saved=await db.get(PROGRESS_COLLECTION,id);
   if(saved?.studentId!==studentId||saved.course!==course||saved.stateVersion!==next.stateVersion||saved.currentLessonId!==next.currentLessonId||JSON.stringify(readResumeActivity(saved))!==JSON.stringify(resumeActivity)||JSON.stringify(saved.completedLessonIds)!==JSON.stringify(next.completedLessonIds)||JSON.stringify(saved.completedProjectIds)!==JSON.stringify(next.completedProjectIds)||Object.keys(times).length!==Object.keys(completionTimes(saved)).length||Object.entries(times).some(([k,v])=>completionTimes(saved)[k]!==v))return fail("PROGRESS_CONFLICT");
   if(!await recheck())return fail("STUDENT_AUTH_REQUIRED");
   return {ok:true,status:"PROGRESS_SAVED"};
  }
  return fail("PROGRESS_CONFLICT");
 }catch{return fail("PROGRESS_UNAVAILABLE");}
}
