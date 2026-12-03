import {PROGRESS_COLLECTION} from "./student-progress.js";
import {readResumeActivity} from "./resume-activity.js";
import {completionTimes} from "./completion-times.js";
import {catalog} from "./student-progress-catalog.js";
const validActor=a=>a?.role==="student"&&a.environment==="private-preview"&&typeof a.studentId==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId);
const fail=status=>({ok:false,status});
const learning=new Set(catalog.learning),building=new Set(catalog.building),all=new Set([...learning,...building,...catalog.reference]);
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const validIds=(v,allowed)=>Array.isArray(v)&&v.every(x=>allowed.has(x))&&new Set(v).size===v.length;
const time=v=>Number.isSafeInteger(v)&&v>0;
const quiz=q=>q&&learning.has(q.projectId)&&uuid(q.attemptId)&&Number.isInteger(q.score)&&q.score>=0&&q.score<=5&&q.total===5&&q.scorePercent===q.score*20&&((q.verification==="client-reported"&&q.status===(q.score>=4?"reported-pass":"reported-retry"))||(q.verification==="server-verified"&&q.status===(q.score>=4?"passed":"failed")&&typeof q.answerDigest==="string"&&/^[a-f0-9]{64}$/.test(q.answerDigest)))&&time(q.submittedAt);
export function view(row,id,course){
 const available=course==="robot",totalLessons=available?learning.size:0,totalProjects=available?building.size:0;
 const blank={course,available,totalLessons,totalProjects,completedLessonIds:[],completedProjectIds:[],currentLessonId:"",quizResults:[],completionPercent:available?0:null,lastActivityAt:null,completionTimes:{},resumeActivity:null};
 if(row===null)return blank;
 const l=available?learning:new Set(),b=available?building:new Set();
 if(row?.studentId!==id||row.course!==course||row.schemaVersion!==1||typeof row.stateVersion!=="string"||!/^[a-f0-9]{32}$/.test(row.stateVersion)||!validIds(row.completedLessonIds,l)||!validIds(row.completedProjectIds,b)||!(row.currentLessonId===""||(available&&all.has(row.currentLessonId)))||!Array.isArray(row.quizResults)||row.quizResults.length>1000||!row.quizResults.every(quiz)||new Set(row.quizResults.map(q=>q.attemptId)).size!==row.quizResults.length||(!available&&row.quizResults.length>0)||(row.lastActivityAt!=null&&!time(row.lastActivityAt)))throw Error("INVALID_PROGRESS");
 const pct=available?Math.round(100*(row.completedLessonIds.length+row.completedProjectIds.length)/(totalLessons+totalProjects)):null;
 if(row.completionPercent!=null&&row.completionPercent!==pct)throw Error("INVALID_PERCENT");
 return {...blank,resumeActivity:readResumeActivity(row),completionTimes:completionTimes(row),completedLessonIds:[...row.completedLessonIds],completedProjectIds:[...row.completedProjectIds],currentLessonId:row.currentLessonId,quizResults:row.quizResults.map(q=>({attemptId:q.attemptId,projectId:q.projectId,score:q.score,total:5,scorePercent:q.scorePercent,status:q.status,verification:q.verification,submittedAt:q.submittedAt})),completionPercent:pct,lastActivityAt:row.lastActivityAt??null};
}
export async function readStudentProgress({db,resolveStudent,resolveProfile=async id=>{const row=await db.get("Children",id);return row?.childId===id&&row.accountStatus==="preview-test"&&typeof row.name==="string"?{id,name:row.name}:null;}}){
 try{
  const a=await resolveStudent();if(!validActor(a))return fail("STUDENT_AUTH_REQUIRED");
  const id=a.studentId;
  const student=await resolveProfile(id);
  if(student?.id!==id||typeof student.name!=="string")return fail("STUDENT_AUTH_REQUIRED");
  const rows=await Promise.all(["robot","drone"].map(async course=>view(await db.get(PROGRESS_COLLECTION,"m1-"+id+"-"+course),id,course)));
  const fresh=await resolveStudent();if(!validActor(fresh)||fresh.studentId!==id)return fail("STUDENT_AUTH_REQUIRED");
  return {ok:true,status:"PROGRESS_LOADED",student:{id,name:student.name},courses:rows};
 }catch{return fail("PROGRESS_UNAVAILABLE");}
}
