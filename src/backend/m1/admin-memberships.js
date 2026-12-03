// A3 read-only membership management: reuse verified grants and renewal ledger.
import {clean,account} from "./admin-students.js";
import {nicknameRecordId} from "./student-registration.js";
import {readInitialMembership,readMembershipHistory} from "./membership-status.js";
const fail=status=>({ok:false,status});
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const nick=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(x);
export async function dispatchAdminMemberships({input,db,clock,resolveStaff,membershipCryptoFor}){
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 const authorized=async()=>{const a=await resolveStaff();return a?.staffId===actor.staffId&&a.version===actor.version;};
 const list=input?.action==="memberships",detail=input?.action==="membership-detail";
 if(list?(!exact(input,["action","page","nickname"])||!Number.isInteger(input.page)||input.page<1||input.page>1000||!(input.nickname===""||nick(input.nickname)&&input.page===1)):detail?(!exact(input,["action","accountId"])||typeof input.accountId!=="string"||!/^s1-[a-f0-9]{64}$/.test(input.accountId)):true)return fail("INVALID_INPUT");
 try{
  const crypto=await membershipCryptoFor();
  const read=async()=>{if(!input.nickname)return db.listPreviewStudents(input.page);const a=await account(db,nicknameRecordId(input.nickname));return {total:a?1:0,items:a?[a]:[]};};
  const load=a=>readInitialMembership({db,crypto,clock,studentId:a.studentId,accountId:a.accountId});
  if(list){
   const first=await read(),now=clock.now();
   if(!Number.isSafeInteger(first.total)||first.total<0||!Array.isArray(first.items)||first.items.length!==Math.min(10,Math.max(0,first.total-(input.page-1)*10))||new Set(first.items.map(a=>a.studentId)).size!==first.items.length)throw Error("INVALID_DIRECTORY");
   const items=await Promise.all(first.items.map(async a=>{const student=clean(a,now);try{return {...student,membership:await load(a)};}catch{return {...student,membership:null};}}));
   if(JSON.stringify(first)!==JSON.stringify(await read()))return fail("DIRECTORY_CHANGED");
   if(!await authorized())return fail("ADMIN_ACCESS_REQUIRED");
   return {ok:true,status:"ADMIN_MEMBERSHIPS",page:input.page,total:first.total,items};
  }
  const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");
  const student=clean(a,clock.now()),history=await readMembershipHistory({db,crypto,clock,studentId:a.studentId,accountId:a.accountId});
  if(JSON.stringify(a)!==JSON.stringify(await account(db,input.accountId)))return fail("DIRECTORY_CHANGED");
  if(!await authorized())return fail("ADMIN_ACCESS_REQUIRED");
  return {ok:true,status:"ADMIN_MEMBERSHIP_DETAIL",student,history};
 }catch{return fail("MEMBERSHIP_UNAVAILABLE");}
}
