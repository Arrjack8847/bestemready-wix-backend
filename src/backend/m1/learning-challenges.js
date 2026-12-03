// G5: optional challenges, projected from unique verified achievements, no bonus XP.
import {snapshot} from "./performance-analytics.js";
import {achievementEvents} from "./experience-points.js";
import {account,clean} from "./admin-students.js";
const DAY=86400000,OFFSET=28800000,dayIndex=t=>Math.floor((t+OFFSET)/DAY),date=n=>new Date(n*DAY).toISOString().slice(0,10);
export const CHALLENGE_RULES=Object.freeze([
 ["daily-achievement","daily","achievement",1],
 ["weekly-quiz","weekly","quiz",2],
 ["weekly-build","weekly","practical",1],
 ["weekly-achievements","weekly","achievement",3]
].map(Object.freeze));
const fail=status=>({ok:false,status}),exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function projectChallenges(p,f,g,now){
 const events=achievementEvents(p,f,g,now).map(e=>{
  if(e.kind==="quiz")return e;
  const a=(e.kind==="practical"?g.attempts:f.attempts).find(a=>a.status==="passed"&&a.projectId===e.projectId&&a.gradedAt===e.at&&(e.kind!=="final"||a.level===e.level));
  if(!a||!Number.isSafeInteger(a.submittedAt)||a.submittedAt<=0||a.submittedAt>a.gradedAt)throw Error("INVALID_ACTIVITY_TIME");
  return {...e,at:a.submittedAt};
 }).sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind)||a.projectId.localeCompare(b.projectId));
 const today=dayIndex(now),monday=today-((today+3)%7+7)%7;
 const periods=[{kind:"daily",start:today,end:today+1},{kind:"weekly",start:monday,end:monday+7}];
 const challenges=CHALLENGE_RULES.map(([id,period,kind,target])=>{
  const {start,end}=periods.find(x=>x.kind===period);
  const qualifying=events.filter(e=>dayIndex(e.at)>=start&&dayIndex(e.at)<end&&(kind==="achievement"||e.kind===kind));
  const progress=Math.min(target,qualifying.length);
  return {id,period,kind,target,progress,completedAt:progress===target?qualifying[target-1].at:null};
 });
 return {policy:"optional-verified-challenges-v1",timeZone:"Asia/Kuala_Lumpur",observedAt:now,periods:periods.map(({kind,start,end})=>({kind,startDay:date(start),endDayExclusive:date(end),endsAt:end*DAY-OFFSET})),challenges};
}
export async function studentChallenges({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-challenges")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const challenges=await snapshot(db,a.studentId,clock,projectChallenges),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return challenges?{ok:true,status:"STUDENT_CHALLENGES",challenges}:fail("CHALLENGES_CHANGED");}catch{return fail("CHALLENGES_UNAVAILABLE");}
}
export async function adminChallenges({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-challenges"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const challenges=await snapshot(db,a.studentId,clock,projectChallenges),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!challenges)return fail("CHALLENGES_CHANGED");return {ok:true,status:"ADMIN_STUDENT_CHALLENGES",accountId:input.accountId,challenges};}catch{return fail("CHALLENGES_UNAVAILABLE");}
}
