// A2: authenticated QA nickname directory and individual Robotics summary.
import {nicknameRecordId,normalizeNickname} from "./student-registration.js";
import {readInitialMembership} from "./membership-status.js";
import {view} from "./student-progress-read.js";
const fail=status=>({ok:false,status});
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==="string"&&/^s1-[a-f0-9]{64}$/.test(x);
const nick=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(x);
export function clean(a,now){
 if(!a||!id(a.accountId)||a.accountStatus!=="preview-test"||!/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"")||!nick(a.nickname)||a.nicknameKey!==normalizeNickname(a.nickname)||nicknameRecordId(a.nicknameKey)!==a.accountId||!Number.isSafeInteger(a.registeredAt)||a.registeredAt<=0||a.registeredAt>now||!/^[a-f0-9]{32}$/.test(a.stateVersion??""))throw Error("INVALID_ACCOUNT");
 return {accountId:a.accountId,nickname:a.nickname,registeredAt:a.registeredAt};
}
export const account=async(db,key)=>{const row=await db.get("M1StudentAccounts",key);if(!row||row.accountStatus!=="preview-test")return null;return {accountId:key,studentId:row.studentId,nickname:row.nickname,nicknameKey:row.nicknameKey,registeredAt:row.registeredAt,stateVersion:row.stateVersion,accountStatus:row.accountStatus};};
export async function dispatchAdminStudents({input,db,clock,resolveStaff,membershipCryptoFor}){
 const a=await resolveStaff();if(!a)return fail("ADMIN_ACCESS_REQUIRED");
 const still=async()=>{const b=await resolveStaff();return b?.staffId===a.staffId&&b.version===a.version;};
 const list=input?.action==="students",profile=input?.action==="student-profile";
 if(list?(!exact(input,["action","page","nickname"])||!Number.isInteger(input.page)||input.page<1||input.page>1000||!(input.nickname===""||nick(input.nickname))||input.nickname!==""&&input.page!==1):profile?(!exact(input,["action","accountId"])||!id(input.accountId)):true)return fail("INVALID_INPUT");
 try{
  if(list){
   const read=async()=>{if(!input.nickname)return db.listPreviewStudents(input.page);const row=await account(db,nicknameRecordId(input.nickname));return {total:row?1:0,items:row?[row]:[]};};
   const first=await read(),now=clock.now(),items=first.items.map(x=>clean(x,now));
   if(!Number.isSafeInteger(first.total)||first.total<0||items.length!==Math.min(10,Math.max(0,first.total-(input.page-1)*10))||new Set(first.items.map(x=>x.studentId)).size!==items.length)throw Error("DIRECTORY_UNCONFIRMED");
   if(JSON.stringify(first)!==JSON.stringify(await read()))return fail("DIRECTORY_CHANGED");
   if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
   return {ok:true,status:"ADMIN_STUDENTS",page:input.page,total:first.total,items};
  }
  const row=await account(db,input.accountId);if(!row)return fail("STUDENT_NOT_FOUND");
  const student=clean(row,clock.now()),key="m1-"+row.studentId+"-robot";
  // Independent observations share a round; confirmations cannot start until
  // both have finished. Retain all strong reads and the final staff check.
  const [p,m]=await Promise.all([
   db.get("M1StudentProgress",key),
   (async()=>readInitialMembership({db,crypto:await membershipCryptoFor(),clock,studentId:row.studentId,accountId:row.accountId}))()
  ]);
  const v=view(p,row.studentId,"robot");
  const [confirmedAccount,confirmedProgress]=await Promise.all([account(db,input.accountId),db.get("M1StudentProgress",key)]);
  if(JSON.stringify(row)!==JSON.stringify(confirmedAccount)||JSON.stringify(p)!==JSON.stringify(confirmedProgress))return fail("DIRECTORY_CHANGED");
  if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
  return {ok:true,status:"ADMIN_STUDENT_PROFILE",student:{...student,membershipStatus:m.status,expiresAt:m.expiresAt,completedLessons:v.completedLessonIds.length,totalLessons:v.totalLessons,completedProjects:v.completedProjectIds.length,totalProjects:v.totalProjects,completionPercent:v.completionPercent,verifiedQuizAttempts:v.quizResults.filter(q=>q.verification==="server-verified").length,lastActivityAt:v.lastActivityAt}};
 }catch{return fail("DIRECTORY_UNAVAILABLE");}
}
