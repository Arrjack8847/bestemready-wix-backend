import {readFinalLedger,finalPasses} from "./final-assessment-ledger.js";
// L1: derive sequential level readiness from canonical progress, not browser percentages.
// The approved final-build rule is preserved. L3 must bind real verified final evidence.
import {catalog} from "./student-progress-catalog.js";
import {getQuizBank,bankRevision} from "./quiz-bank-data.js";
import {view} from "./student-progress-read.js";
import {PROGRESS_COLLECTION} from "./student-progress.js";
export const levelOf=id=>{if(typeof id!=="string"||![...catalog.learning,...catalog.building,...catalog.reference].includes(id))return null;const m=/^level-([2-6])-/.exec(id);return m?Number(m[1]):1;};
const levels=Array.from({length:6},(_,i)=>i+1).map(level=>{
 const learning=catalog.learning.filter(id=>levelOf(id)===level),building=catalog.building.filter(id=>levelOf(id)===level),quizzes=learning.filter(id=>!!getQuizBank(id));
 if(!learning.length||!building.length||!quizzes.length)throw Error("INVALID_LEVEL_CATALOG");
 return {level,learning,building,quizzes,missingQuizBanks:learning.length-quizzes.length};
});
export function projectLevelProgress(progress,{verifiedFinalLevels=[]}={}){
 if(progress?.course!=="robot"||!Array.isArray(verifiedFinalLevels)||verifiedFinalLevels.some(n=>!Number.isInteger(n)||n<1||n>6)||new Set(verifiedFinalLevels).size!==verifiedFinalLevels.length)throw Error("INVALID_LEVEL_PROGRESS");
 const learned=new Set(progress.completedLessonIds),built=new Set(progress.completedProjectIds),passed=new Set(progress.quizResults.filter(q=>q.verification==="server-verified"&&q.status==="passed"&&q.score>=4&&q.total===5).map(q=>q.projectId));
 let sequential=true,currentLevel=1,courseworkLevel=1,courseworkSequential=true;
 const count=(ids,done)=>({completed:ids.filter(id=>done.has(id)).length,required:ids.length});
 const rows=levels.map(l=>{
  const learning=count(l.learning,learned),building=count(l.building,built),quizzes=count(l.quizzes,passed),all=[learning,building,quizzes],completed=all.reduce((n,x)=>n+x.completed,0),required=all.reduce((n,x)=>n+x.required,0);
  const courseworkComplete=completed===required,finalVerified=verifiedFinalLevels.includes(l.level);
  const status=!sequential?"locked":courseworkComplete&&finalVerified?"completed":courseworkComplete?"awaiting-final":completed?"in-progress":"unlocked";
  if(sequential){currentLevel=l.level;if(status!=="completed")sequential=false;}
  if(courseworkSequential){courseworkLevel=l.level;if(!courseworkComplete)courseworkSequential=false;}
  return {level:l.level,status,learning,building,quizzes,missingQuizBanks:l.missingQuizBanks,courseworkPercent:Math.round(100*completed/required),courseworkComplete,finalVerified};
 });
 return {policy:"all-required-and-final-build-v1",catalogRevision:catalog.source,quizRevision:bankRevision,currentLevel,courseworkLevel,courseCompleted:rows.every(r=>r.status==="completed"),levels:rows};
}
// Compact resume projection from the same validated ledger as level progression.
export function projectLabResume(progress,projection){
 const a=progress.resumeActivity;
 if(a?.kind!=="visit")return null;
 const id=a.projectId,level=levelOf(id),r=projection.levels[level-1];
 if(!level||!r||r.status==="locked")return null;
 if(a.mode==="learning"&&(!catalog.learning.includes(id)||progress.completedLessonIds.includes(id)))return null;
 if(a.mode==="building"&&(![...catalog.building,...catalog.reference].includes(id)||progress.completedProjectIds.includes(id)||catalog.learning.includes(id)&&!progress.completedLessonIds.includes(id)))return null;
 if(!["learning","building"].includes(a.mode))return null;
 return {projectId:id,mode:a.mode,level,position:a.position??null};
}
export async function readLevelProgress({db,resolveStudent,includeResume=false}){
 try{
  const actor=await resolveStudent();if(actor?.role!=="student"||actor.environment!=="private-preview"||!/^qa-j2-[a-f0-9]{64}$/.test(actor.studentId??""))return {ok:false,status:"STUDENT_AUTH_REQUIRED"};
  const id="m1-"+actor.studentId+"-robot";
  const [row,finals]=await Promise.all([db.get(PROGRESS_COLLECTION,id),readFinalLedger(db,actor.studentId)]);
  const progress=view(row,actor.studentId,"robot");
  const [fresh,finalsAgain]=await Promise.all([db.get(PROGRESS_COLLECTION,id),readFinalLedger(db,actor.studentId)]);
  const again=await resolveStudent();
  if(again?.studentId!==actor.studentId||again.role!==actor.role||again.environment!==actor.environment)return {ok:false,status:"STUDENT_AUTH_REQUIRED"};
  if(JSON.stringify(finalsAgain)!==JSON.stringify(finals)||(row?.stateVersion??null)!==(fresh?.stateVersion??null)||JSON.stringify(view(fresh,actor.studentId,"robot"))!==JSON.stringify(progress))return {ok:false,status:"PROGRESSION_CHANGED"};
  const progression=projectLevelProgress(progress,{verifiedFinalLevels:finalPasses(finals)});
  return {ok:true,status:"LEVEL_PROGRESS",progression,...(includeResume?{resume:projectLabResume(progress,progression)}:{})};
 }catch{return {ok:false,status:"PROGRESSION_UNAVAILABLE"};}
}
