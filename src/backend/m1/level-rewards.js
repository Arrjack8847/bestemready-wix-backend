// G6: one level recognition per verified sequential completion. No new XP balance.
import {snapshot} from "./performance-analytics.js";
import {projectLevelProgress,levelOf} from "./level-progression.js";
import {finalPasses} from "./final-assessment-ledger.js";
import {achievementEvents,XP_POLICY} from "./experience-points.js";
import {account,clean} from "./admin-students.js";
const fail=status=>({ok:false,status}),exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const actorOK=a=>a?.role==="student"&&a.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"");
export function projectLevelRewards(p,f,g,now){
 const progression=projectLevelProgress(p,{verifiedFinalLevels:finalPasses(f)});
 const events=achievementEvents(p,f,g,now).filter(e=>e.kind==="final");
 const rewards=progression.levels.map(r=>{
  const e=events.find(x=>x.level===r.level);
  if(e&&levelOf(e.projectId)!==r.level)throw Error("INVALID_LEVEL_REWARD");
  if(r.status==="completed"&&!e)throw Error("MISSING_LEVEL_EVIDENCE");
  return {level:r.level,rewardId:"robotics-level-"+r.level,status:r.status==="completed"?"earned":"locked",earnedAt:r.status==="completed"?e.at:null,xp:r.status==="completed"?e.xp:0};
 });
 const earned=rewards.filter(r=>r.status==="earned");
 return {policy:"verified-level-rewards-v1",observedAt:now,earnedCount:earned.length,totalLevels:6,levelXP:earned.reduce((n,r)=>n+r.xp,0),xpPerLevel:XP_POLICY.final,courseCompleted:progression.courseCompleted,rewards};
}
export async function studentLevelRewards({input,db,clock,resolveStudent}){
 if(!exact(input,["action"])||input.action!=="nickname-level-rewards")return fail("INVALID_INPUT");
 try{const a=await resolveStudent();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");const rewards=await snapshot(db,a.studentId,clock,projectLevelRewards),b=await resolveStudent();if(!actorOK(b)||b.studentId!==a.studentId)return fail("STUDENT_AUTH_REQUIRED");return rewards?{ok:true,status:"STUDENT_LEVEL_REWARDS",rewards}:fail("REWARDS_CHANGED");}catch{return fail("REWARDS_UNAVAILABLE");}
}
export async function adminLevelRewards({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-level-rewards"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const rewards=await snapshot(db,a.studentId,clock,projectLevelRewards),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!rewards)return fail("REWARDS_CHANGED");return {ok:true,status:"ADMIN_STUDENT_LEVEL_REWARDS",accountId:input.accountId,rewards};}catch{return fail("REWARDS_UNAVAILABLE");}
}
