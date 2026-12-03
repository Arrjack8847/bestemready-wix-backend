// G1: deterministic XP projection from durable, verified academic evidence.
import {snapshot} from "./performance-analytics.js";
import {account,clean} from "./admin-students.js";
export const XP_POLICY=Object.freeze({quiz:10,practical:30,final:100});
const fail=status=>({ok:false,status});
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function achievementEvents(p,f,g,now){
 if(!Number.isSafeInteger(now)||now<=0||p.course!=="robot")throw Error("INVALID_XP");
 const awards=new Map();
 const add=(kind,key,projectId,level,at)=>{
  if(!Number.isSafeInteger(at)||at<=0||at>now)throw Error("INVALID_XP_TIME");
  const id=kind+":"+key,old=awards.get(id);
  if(!old||at<old.at||at===old.at&&String(projectId)<String(old.projectId))awards.set(id,{kind,projectId,level,at,xp:XP_POLICY[kind]});
 };
 for(const q of p.quizResults)if(q.verification==="server-verified"&&q.status==="passed"&&q.score>=4&&q.total===5)add("quiz",q.projectId,q.projectId,null,q.submittedAt);
 for(const x of g.attempts)if(x.status==="passed")add("practical",x.projectId,x.projectId,null,x.gradedAt);
 for(const x of f.attempts)if(x.status==="passed")add("final",x.level,x.projectId,x.level,x.gradedAt);
 return [...awards.values()].sort((a,b)=>b.at-a.at||a.kind.localeCompare(b.kind)||a.projectId.localeCompare(b.projectId)||((a.level??0)-(b.level??0)));
}
export function projectXP(p,f,g,now){
 const events=achievementEvents(p,f,g,now);
 const breakdown=Object.keys(XP_POLICY).map(kind=>({kind,count:events.filter(x=>x.kind===kind).length,xpPerAchievement:XP_POLICY[kind],xp:events.filter(x=>x.kind===kind).length*XP_POLICY[kind]}));
 return {policy:"verified-achievements-v1",observedAt:now,totalXP:breakdown.reduce((n,x)=>n+x.xp,0),achievementCount:events.length,breakdown,recent:events.slice(0,10)};
}
export async function studentXP({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-xp")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const xp=await snapshot(db,a.studentId,clock,projectXP),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return xp?{ok:true,status:"STUDENT_XP",xp}:fail("XP_CHANGED");}catch{return fail("XP_UNAVAILABLE");}
}
export async function adminXP({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-xp"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const xp=await snapshot(db,a.studentId,clock,projectXP),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!xp)return fail("XP_CHANGED");return {ok:true,status:"ADMIN_STUDENT_XP",accountId:input.accountId,xp};}catch{return fail("XP_UNAVAILABLE");}
}
