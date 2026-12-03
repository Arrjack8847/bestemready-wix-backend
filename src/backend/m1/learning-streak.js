// G4: read-only consecutive calendar-day activity; no rewards or penalties.
import {snapshot} from "./performance-analytics.js";
import {achievementEvents} from "./experience-points.js";
import {account,clean} from "./admin-students.js";
const DAY=86400000,OFFSET=28800000,dayIndex=t=>Math.floor((t+OFFSET)/DAY),date=n=>new Date(n*DAY).toISOString().slice(0,10);
const fail=status=>({ok:false,status}),exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function projectStreak(p,f,g,now){
 if(!Number.isSafeInteger(now)||now<=0||p.course!=="robot")throw Error("INVALID_STREAK");
 const today=dayIndex(now),days=new Set();
 const add=t=>{if(!Number.isSafeInteger(t)||t<=0||t>now)throw Error("INVALID_ACTIVITY_TIME");days.add(dayIndex(t));};
 // Use first verified achievement evidence, not repeat passes. For physical assessments,
 // use the student's recorded submission date, not the later staff grading date.
 for(const event of achievementEvents(p,f,g,now)){
  if(event.kind==="quiz"){add(event.at);continue;}
  const rows=event.kind==="practical"?g.attempts:f.attempts;
  const a=rows.find(x=>x.status==="passed"&&x.projectId===event.projectId&&x.gradedAt===event.at&&(event.kind!=="final"||x.level===event.level));
  if(!a||a.submittedAt>a.gradedAt)throw Error("INVALID_ACHIEVEMENT");
  add(a.submittedAt);
 }
 const ordered=[...days].sort((a,b)=>a-b);let longest=0,run=0,prev=null;
 for(const n of ordered){run=prev!==null&&n===prev+1?run+1:1;longest=Math.max(longest,run);prev=n;}
 const last=ordered.at(-1)??null,activeToday=days.has(today),current=last!==null&&last>=today-1?run:0;
 return {policy:"verified-activity-days-v1",timeZone:"Asia/Kuala_Lumpur",observedAt:now,today:date(today),currentStreak:current,longestStreak:longest,totalActiveDays:days.size,activeToday,lastActiveDay:last===null?null:date(last),calendar:Array.from({length:30},(_,i)=>{const n=today-29+i;return {day:date(n),active:days.has(n)};})};
}
export async function studentStreak({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-streak")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const streak=await snapshot(db,a.studentId,clock,projectStreak),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return streak?{ok:true,status:"STUDENT_STREAK",streak}:fail("STREAK_CHANGED");}catch{return fail("STREAK_UNAVAILABLE");}
}
export async function adminStreak({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-streak"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const streak=await snapshot(db,a.studentId,clock,projectStreak),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!streak)return fail("STREAK_CHANGED");return {ok:true,status:"ADMIN_STUDENT_STREAK",accountId:input.accountId,streak};}catch{return fail("STREAK_UNAVAILABLE");}
}
