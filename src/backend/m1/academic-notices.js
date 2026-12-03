// N5: private, read-only achievement feed; no delivery or reward mutation.
import {snapshot} from "./performance-analytics.js";
import {achievementEvents} from "./experience-points.js";
import {projectBadges} from "./achievement-badges.js";
import {projectLevelRewards} from "./level-rewards.js";
import {account,clean} from "./admin-students.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status});
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function projectAcademicNotices(p,f,g,now){
 const achievements=achievementEvents(p,f,g,now),badges=projectBadges(p,f,g,now),levels=projectLevelRewards(p,f,g,now);
 const notices=achievements.map(e=>({id:e.kind+":"+(e.kind==="final"?e.level:e.projectId),kind:e.kind,at:e.at,projectId:e.projectId,level:e.level,badgeId:null,xp:e.xp}));
 for(const b of badges.badges)if(b.unlockedAt!==null)notices.push({id:"badge:"+b.id,kind:"badge",at:b.unlockedAt,projectId:null,level:null,badgeId:b.id,xp:0});
 for(const r of levels.rewards)if(r.status==="earned")notices.push({id:"level:"+r.level,kind:"level",at:r.earnedAt,projectId:null,level:r.level,badgeId:null,xp:0});
 if(levels.courseCompleted)notices.push({id:"course:robot",kind:"course",at:levels.rewards.at(-1).earnedAt,projectId:null,level:null,badgeId:null,xp:0});
 notices.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
 return {policy:"verified-academic-notices-v1",observedAt:now,total:notices.length,items:notices.slice(0,50)};
}
export async function studentAcademicNotices({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-academic-notices")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const notices=await snapshot(db,a.studentId,clock,projectAcademicNotices),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return notices?{ok:true,status:"STUDENT_ACADEMIC_NOTICES",notices}:fail("NOTICES_CHANGED");}catch{return fail("NOTICES_UNAVAILABLE");}
}
export async function adminAcademicNotices({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-academic-notices"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const notices=await snapshot(db,a.studentId,clock,projectAcademicNotices),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!notices)return fail("NOTICES_CHANGED");return {ok:true,status:"ADMIN_ACADEMIC_NOTICES",accountId:input.accountId,notices};}catch{return fail("NOTICES_UNAVAILABLE");}
}
