// G7: private QA completion certificates; identifiers are references, not signatures.
import {createHash} from "node:crypto";
import {snapshot} from "./performance-analytics.js";
import {projectLevelRewards} from "./level-rewards.js";
import {account,clean} from "./admin-students.js";
import {catalog} from "./student-progress-catalog.js";
import {bankRevision} from "./quiz-bank-data.js";
const fail=status=>({ok:false,status}),exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const policy="qa-completion-certificates-v1";
export function projectCertificates(p,f,g,now,student){
 clean(student,now);
 const rewards=projectLevelRewards(p,f,g,now);
 const earned=rewards.rewards.filter(x=>x.status==="earned");
 const reference=(kind,level,attemptIds)=>"BSR-QA-"+createHash("sha256").update(JSON.stringify([policy,student.studentId,catalog.source,bankRevision,kind,level,attemptIds])).digest("hex").slice(0,32).toUpperCase();
 const attempts=earned.map(r=>{
  const a=f.attempts.find(a=>a.status==="passed"&&a.level===r.level&&a.gradedAt===r.earnedAt);
  if(!a||typeof a.attemptId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(a.attemptId))throw Error("INVALID_CERTIFICATE_EVIDENCE");
  return a;
 });
 const certificates=earned.map((r,i)=>({reference:reference("level",r.level,[attempts[i].attemptId]),kind:"level",level:r.level,completedAt:r.earnedAt}));
 if(rewards.courseCompleted)certificates.push({reference:reference("course",null,attempts.map(a=>a.attemptId)),kind:"course",level:null,completedAt:earned.at(-1).earnedAt});
 return {policy,environment:"fictional-qa",observedAt:now,nickname:student.nickname,completedLevels:earned.length,courseCompleted:rewards.courseCompleted,certificates};
}
export async function studentCertificates({input,db,clock,resolveAccount}){
 if(!exact(input,["action"])||input.action!=="nickname-certificates")return fail("INVALID_INPUT");
 try{const a=await resolveAccount();if(!a)return fail("STUDENT_AUTH_REQUIRED");clean(a,clock.now());const certificates=await snapshot(db,a.studentId,clock,(p,f,g,now)=>projectCertificates(p,f,g,now,a));if(JSON.stringify(a)!==JSON.stringify(await resolveAccount()))return fail("STUDENT_AUTH_REQUIRED");return certificates?{ok:true,status:"STUDENT_CERTIFICATES",certificates}:fail("CERTIFICATES_CHANGED");}catch{return fail("CERTIFICATES_UNAVAILABLE");}
}
export async function adminCertificates({input,db,clock,resolveStaff}){
 if(!exact(input,["action","accountId"])||input.action!=="student-certificates"||!/^s1-[a-f0-9]{64}$/.test(input.accountId??""))return fail("INVALID_INPUT");
 try{const s=await resolveStaff();if(!s)return fail("ADMIN_ACCESS_REQUIRED");const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());const certificates=await snapshot(db,a.studentId,clock,(p,f,g,now)=>projectCertificates(p,f,g,now,a)),b=await resolveStaff();if(b?.staffId!==s.staffId||b.version!==s.version)return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId))||!certificates)return fail("CERTIFICATES_CHANGED");return {ok:true,status:"ADMIN_STUDENT_CERTIFICATES",accountId:input.accountId,certificates};}catch{return fail("CERTIFICATES_UNAVAILABLE");}
}
