// L6: deterministic, read-only recommendations; no model calls or synthetic grades.
import {catalog} from "./student-progress-catalog.js";
import {getQuizBank} from "./quiz-bank-data.js";
import {projectLevelProgress,levelOf} from "./level-progression.js";
import {projectAccess} from "./project-access.js";
import {finalPasses} from "./final-assessment-ledger.js";
import {criteria} from "./practical-assessment.js";
import {snapshot} from "./performance-analytics.js";
import {account,clean} from "./admin-students.js";
const fail=status=>({ok:false,status});
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function recommend(p,f,g,now){
 const passes=finalPasses(f),progress=projectLevelProgress(p,{verifiedFinalLevels:passes}),level=progress.currentLevel,items=[];
 const base={observedAt:now,currentLevel:level,courseCompleted:progress.courseCompleted};
 if(progress.courseCompleted)return {...base,items:[]};
 const add=(kind,reason,projectId=null,scorePercent=null,skill=null)=>{
  if(items.length>=5||items.some(x=>x.kind===kind&&x.projectId===projectId))return;
  const target=kind==="final"?{kind:"challenge",level}:kind==="practical"?{kind:"building",projectId}:{kind,projectId};
  if(!projectAccess(p,target,passes).ok)return;
  items.push({kind,reason,projectId,level,scorePercent,skill});
 };
 const current=progress.levels[level-1],lastFinal=f.attempts.filter(x=>x.level===level).at(-1);
 if(current.courseworkComplete){
  add("final",lastFinal?.status==="submitted"?"FINAL_AWAITING_GRADE":lastFinal?.status==="started"&&now<lastFinal.sessionEnd&&(level===1||now<=lastFinal.deadline)?"RESUME_FINAL":lastFinal?.status==="failed"?"RETRY_FINAL":"FINAL_READY");
  return {...base,items};
 }
 const learned=new Set(p.completedLessonIds),built=new Set(p.completedProjectIds),inLevel=id=>levelOf(id)===level;
 const quiz=p.quizResults.filter(q=>q.verification==="server-verified"&&inLevel(q.projectId)),passed=new Set(quiz.filter(q=>q.status==="passed").map(q=>q.projectId));
 const latest=new Map();for(const q of quiz){if(!latest.has(q.projectId)||latest.get(q.projectId).submittedAt<=q.submittedAt)latest.set(q.projectId,q);}
 const weak=[...latest.values()].filter(q=>q.score<4&&!passed.has(q.projectId)).sort((a,b)=>a.score-b.score||a.projectId.localeCompare(b.projectId));
 for(const q of weak.slice(0,2)){if(!learned.has(q.projectId))add("learning","COMPLETE_LEARNING",q.projectId);else add("quiz","RETRY_QUIZ",q.projectId,q.scorePercent);}
 const r=p.resumeActivity;
 if(r?.kind==="visit"&&inLevel(r.projectId)&&(r.mode==="learning"?!learned.has(r.projectId):catalog.building.includes(r.projectId)&&!built.has(r.projectId)))add(r.mode,"RESUME_ACTIVITY",r.projectId);
 const practical=new Map();for(const a of g.attempts)if(inLevel(a.projectId))practical.set(a.projectId,a);
 const retry=[...practical.values()].filter(a=>a.status==="retry"&&built.has(a.projectId)).sort((a,b)=>criteria.reduce((n,k)=>n+a.scores[k]-b.scores[k],0)||a.projectId.localeCompare(b.projectId))[0];
 if(retry){const skill=[...criteria].sort((a,b)=>retry.scores[a]-retry.scores[b]||criteria.indexOf(a)-criteria.indexOf(b))[0];add("practical","IMPROVE_BUILD",retry.projectId,criteria.reduce((n,k)=>n+retry.scores[k],0)*5,skill);}
 // Prefer finishing already-started projects before suggesting new lessons.
 for(const id of catalog.building.filter(id=>inLevel(id)&&learned.has(id)&&!built.has(id)))add("building","COMPLETE_BUILD",id);
 for(const id of catalog.learning.filter(id=>inLevel(id)&&learned.has(id)&&!passed.has(id)&&getQuizBank(id)))add("quiz","TAKE_QUIZ",id);
 for(const id of catalog.learning.filter(id=>inLevel(id)&&!learned.has(id)))add("learning","COMPLETE_LEARNING",id);
 for(const id of catalog.building.filter(id=>inLevel(id)&&!built.has(id)))add("building","COMPLETE_BUILD",id);
 return {...base,items};
}
export async function studentRecommendations({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-recommendations")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const recommendations=await snapshot(db,a.studentId,clock,recommend),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return recommendations?{ok:true,status:"STUDENT_RECOMMENDATIONS",recommendations}:fail("ANALYTICS_CHANGED");}catch{return fail("ANALYTICS_UNAVAILABLE");}
}
export async function adminRecommendations({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-recommendations"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const recommendations=await snapshot(db,a.studentId,clock,recommend),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!recommendations)return fail("ANALYTICS_CHANGED");return {ok:true,status:"ADMIN_STUDENT_RECOMMENDATIONS",accountId:input.accountId,recommendations};}catch{return fail("ANALYTICS_UNAVAILABLE");}
}
