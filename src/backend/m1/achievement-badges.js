// G2: badge status and original unlock date derived from unique G1 evidence.
import {achievementEvents} from "./experience-points.js";
import {snapshot} from "./performance-analytics.js";
import {account,clean} from "./admin-students.js";
export const BADGE_RULES=Object.freeze([
 ["first-quiz","quiz",1],["quiz-explorer","quiz",5],["quiz-master","quiz",20],
 ["first-build","practical",1],["skilled-builder","practical",5],["robotics-engineer","practical",20],
 ["first-level","final",1],["halfway-hero","final",3],["robotics-champion","final",6],
 ["xp-100","xp",100],["xp-500","xp",500],["xp-1000","xp",1000]
].map(Object.freeze));
const fail=status=>({ok:false,status});
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function projectBadges(p,f,g,now){
 const events=achievementEvents(p,f,g,now).slice().reverse();
 const counts={quiz:0,practical:0,final:0,xp:0},unlocks=new Map();
 for(const e of events){counts[e.kind]++;counts.xp+=e.xp;for(const [id,kind,target] of BADGE_RULES)if(counts[kind]>=target&&!unlocks.has(id))unlocks.set(id,e.at);}
 const badges=BADGE_RULES.map(([id,kind,target])=>({id,kind,target,progress:Math.min(counts[kind],target),unlockedAt:unlocks.get(id)??null}));
 return {policy:"verified-badges-v1",observedAt:now,earned:badges.filter(b=>b.unlockedAt!==null).length,total:badges.length,badges};
}
export async function studentBadges({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-badges")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const badges=await snapshot(db,a.studentId,clock,projectBadges),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return badges?{ok:true,status:"STUDENT_BADGES",badges}:fail("BADGES_CHANGED");}catch{return fail("BADGES_UNAVAILABLE");}
}
export async function adminBadges({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-badges"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const badges=await snapshot(db,a.studentId,clock,projectBadges),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!badges)return fail("BADGES_CHANGED");return {ok:true,status:"ADMIN_STUDENT_BADGES",accountId:input.accountId,badges};}catch{return fail("BADGES_UNAVAILABLE");}
}
