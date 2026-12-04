// L5 read-only analytics. No new CMS collection, no inferred completion dates.
import {view} from "./student-progress-read.js";
import {PROGRESS_COLLECTION} from "./student-progress.js";
import {projectLevelProgress,levelOf} from "./level-progression.js";
import {readFinalLedger,finalPasses} from "./final-assessment-ledger.js";
import {readPractical,criteria} from "./practical-assessment.js";
import {account,clean} from "./admin-students.js";
const fail=status=>({ok:false,status});
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
const mean=xs=>xs.length?Math.round(xs.reduce((a,b)=>a+b,0)/xs.length*10)/10:null;
const day=t=>new Date(t+28800000).toISOString().slice(0,10);
const recent=(a,b)=>b.at-a.at||a.key.localeCompare(b.key);
export function projectAnalytics(p,finals,practical,now){
 if(!Number.isSafeInteger(now)||now<=0||p.course!=="robot")throw Error("INVALID_ANALYTICS");
 const q=p.quizResults.filter(x=>x.verification==="server-verified"),g=practical.attempts.filter(x=>x.status==="passed"||x.status==="retry"),f=finals.attempts.filter(x=>x.status==="passed"||x.status==="failed");
 const levelProgress=projectLevelProgress(p,{verifiedFinalLevels:finalPasses(finals)});
 const latestBy=(xs,k,t)=>{const m=new Map();for(const x of xs){const old=m.get(x[k]);if(!old||x[t]>=old[t])m.set(x[k],x);}return [...m.values()];};
 const latestQuiz=latestBy(q,"projectId","submittedAt"),latestPractical=latestBy(g,"projectId","gradedAt");
 const quizSummary={attempts:q.length,passedAttempts:q.filter(x=>x.status==="passed").length,projectsPassed:new Set(q.filter(x=>x.status==="passed").map(x=>x.projectId)).size,averagePercent:mean(q.map(x=>x.scorePercent)),latestProjectAverage:mean(latestQuiz.map(x=>x.scorePercent))};
 const practicalSummary={gradedAttempts:g.length,passedProjects:new Set(g.filter(x=>x.status==="passed").map(x=>x.projectId)).size,pending:practical.attempts.filter(x=>x.status==="submitted").length,averagePercent:mean(g.map(x=>criteria.reduce((n,k)=>n+x.scores[k],0)*5)),criteria:criteria.map(key=>({key,samples:latestPractical.length,average:mean(latestPractical.map(x=>x.scores[key]))}))};
 const start=Math.floor((now+28800000)/86400000)*86400000-28800000-29*86400000;
 const trend=Array.from({length:30},(_,i)=>({day:day(start+i*86400000),learning:0,building:0,quizAttempts:0,practicalGrades:0,finalGrades:0}));
 const byDay=new Map(trend.map(x=>[x.day,x]));
 const add=(at,k)=>{if(!Number.isSafeInteger(at)||at<=0||at>now)throw Error("INVALID_ACTIVITY_TIME");const d=byDay.get(day(at));if(d)d[k]++;};
 for(const [k,t] of Object.entries(p.completionTimes))add(t,k.startsWith("learning:")?"learning":"building");
 for(const x of q)add(x.submittedAt,"quizAttempts");
 for(const x of g)add(x.gradedAt,"practicalGrades");
 for(const x of f)add(x.gradedAt,"finalGrades");
 const levels=levelProgress.levels.map(l=>{const qs=q.filter(x=>levelOf(x.projectId)===l.level),gs=g.filter(x=>levelOf(x.projectId)===l.level);return {level:l.level,status:l.status,courseworkPercent:l.courseworkPercent,quizAttempts:qs.length,quizAverage:mean(qs.map(x=>x.scorePercent)),practicalGrades:gs.length,practicalAverage:mean(gs.map(x=>criteria.reduce((n,k)=>n+x.scores[k],0)*5))};});
 const quizReview=latestQuiz.filter(x=>x.score<4).sort((a,b)=>a.score-b.score||a.projectId.localeCompare(b.projectId)).slice(0,5).map(x=>({projectId:x.projectId,scorePercent:x.scorePercent}));
 const recentResults=[...q.map(x=>({key:x.attemptId,kind:"quiz",projectId:x.projectId,at:x.submittedAt,percent:x.scorePercent,status:x.status})),...g.map(x=>({key:x.attemptId,kind:"practical",projectId:x.projectId,at:x.gradedAt,percent:criteria.reduce((n,k)=>n+x.scores[k],0)*5,status:x.status})),...f.map(x=>({key:x.attemptId,kind:"final",projectId:x.projectId,at:x.gradedAt,percent:Math.round(100*x.checks.filter(Boolean).length/x.checks.length),status:x.status}))].sort(recent).slice(0,10).map(({key,...x})=>x);
 return {observedAt:now,currentLevel:levelProgress.currentLevel,completedLevels:levelProgress.levels.filter(x=>x.status==="completed").length,learning:{completed:p.completedLessonIds.length,total:p.totalLessons},building:{completed:p.completedProjectIds.length,total:p.totalProjects},undatedCompletions:p.completedLessonIds.length+p.completedProjectIds.length-Object.keys(p.completionTimes).length,quiz:quizSummary,practical:practicalSummary,final:{gradedAttempts:f.length,passedLevels:finalPasses(finals).length,pending:finals.attempts.filter(x=>x.status==="submitted").length},levels,trend,quizReview,recentResults};
}
export async function snapshot(db,id,clock,project=projectAnalytics){
 const k="m1-"+id+"-robot";
 // These three independently keyed records belong to the same authorized student.
 // Complete the first round before starting the fresh consistency round.
 const [row,f,g]=await Promise.all([db.get(PROGRESS_COLLECTION,k),readFinalLedger(db,id),readPractical(db,id)]);
 const p=view(row,id,"robot"),now=clock.now();
 const [fresh,ff,gg]=await Promise.all([db.get(PROGRESS_COLLECTION,k),readFinalLedger(db,id),readPractical(db,id)]);
 if(JSON.stringify(row)!==JSON.stringify(fresh)||JSON.stringify(f)!==JSON.stringify(ff)||JSON.stringify(g)!==JSON.stringify(gg))return null;
 return project(p,f,g,now);
}
export async function studentAnalytics({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-performance")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const analytics=await snapshot(db,a.studentId,clock),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return analytics?{ok:true,status:"STUDENT_PERFORMANCE",analytics}:fail("ANALYTICS_CHANGED");}catch{return fail("ANALYTICS_UNAVAILABLE");}
}
export async function adminAnalytics({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-performance"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const staff=await resolveStaff();if(!staff)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const analytics=await snapshot(db,a.studentId,clock),b=await resolveStaff();if(b?.staffId!==staff.staffId||b.version!==staff.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!analytics)return fail("ANALYTICS_CHANGED");return {ok:true,status:"ADMIN_STUDENT_PERFORMANCE",accountId:input.accountId,analytics};}catch{return fail("ANALYTICS_UNAVAILABLE");}
}
