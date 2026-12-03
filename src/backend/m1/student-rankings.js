// G3: QA-only, opt-in cohort. No anonymous endpoint or real-student consent claim.
import {randomBytes} from "node:crypto";
import {snapshot} from "./performance-analytics.js";
import {projectXP} from "./experience-points.js";
import {account,clean} from "./admin-students.js";
const C="SandboxBillingState",KEY="g3-ranking-preview-v1",SCOPE="g3-fictional-qa-only-v1",LIMIT=20;
const fail=status=>({ok:false,status}),exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const aid=x=>typeof x==="string"&&/^s1-[a-f0-9]{64}$/.test(x),sid=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x);
const ver=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x);
function decode(row){
 if(row===null)return {version:null,rows:[]};
 if(row.environment!=="sandbox-qa"||!ver(row.stateVersion)||typeof row.stateJson!=="string"||row.stateJson.length>12000)throw Error("INVALID_RANKING");
 const s=JSON.parse(row.stateJson);
 if(!exact(s,["scope","rows"])||s.scope!==SCOPE||!Array.isArray(s.rows)||s.rows.length>LIMIT||new Set(s.rows.map(x=>x.accountId)).size!==s.rows.length||new Set(s.rows.map(x=>x.studentId)).size!==s.rows.length)throw Error("INVALID_RANKING");
 if(s.rows.some(x=>!exact(x,["accountId","studentId","optedIn","staffId","approvedAt"])||!aid(x.accountId)||!sid(x.studentId)||typeof x.optedIn!=="boolean"||!/^staff-[a-z0-9-]{10,64}$/.test(x.staffId??"")||!Number.isSafeInteger(x.approvedAt)||x.approvedAt<=0))throw Error("INVALID_RANKING");
 return {version:row.stateVersion,rows:s.rows};
}
const read=async db=>decode(await db.get(C,KEY));
async function save(db,l,rows){
 const row={environment:"sandbox-qa",stateVersion:randomBytes(16).toString("hex"),stateJson:JSON.stringify({scope:SCOPE,rows})};decode(row);
 const won=l.version===null?await db.insert(C,KEY,row):await db.replaceIfVersion(C,KEY,l.version,row);
 if(won!==true)return false;
 const fresh=await read(db);if(fresh.version!==row.stateVersion||JSON.stringify(fresh.rows)!==JSON.stringify(rows))throw Error("RANKING_WRITE_UNCONFIRMED");return true;
}
const status=(a,l)=>{const row=l.rows.find(x=>x.accountId===a.accountId&&x.studentId===a.studentId);return {approved:!!row,optedIn:row?.optedIn===true};};
export function rankEntries(entries){
 const ordered=[...entries].sort((a,b)=>b.xp-a.xp||a.nickname.toLowerCase().localeCompare(b.nickname.toLowerCase()));let rank=0,previous=null;
 return ordered.map((x,i)=>{if(x.xp!==previous)rank=i+1;previous=x.xp;return {...x,rank};});
}
export async function studentRanking({input,db,clock,resolveAccount}){
 const readStatus=input?.action==="nickname-ranking-status",change=input?.action==="nickname-ranking-opt-in",board=input?.action==="nickname-rankings";
 if(!(readStatus||change||board)||!(change?exact(input,["action","enabled"])&&typeof input.enabled==="boolean":exact(input,["action"])))return fail("INVALID_INPUT");
 try{
 const a=await resolveAccount();if(!a||!aid(a.accountId)||!sid(a.studentId))return fail("STUDENT_AUTH_REQUIRED");clean(a,clock.now());
 const still=async()=>JSON.stringify(a)===JSON.stringify(await resolveAccount());
 for(let i=0;i<5;i++){
  const l=await read(db),s=status(a,l);
  if(readStatus){if(!await still())return fail("STUDENT_AUTH_REQUIRED");if((await read(db)).version!==l.version)continue;return {ok:true,status:"RANKING_STATUS",...s};}
  if(change){
   if(input.enabled&&!s.approved)return fail("RANKING_APPROVAL_REQUIRED");
   if(s.optedIn===input.enabled){if(!await still())return fail("STUDENT_AUTH_REQUIRED");return {ok:true,status:"RANKING_STATUS",...s};}
   if(!await still())return fail("STUDENT_AUTH_REQUIRED");
   if(!await save(db,l,l.rows.map(x=>x.accountId===a.accountId&&x.studentId===a.studentId?{...x,optedIn:input.enabled}:x)))continue;
   return {ok:true,status:"RANKING_STATUS",approved:true,optedIn:input.enabled};
  }
  if(!s.optedIn)return fail("RANKING_OPT_IN_REQUIRED");
  const eligible=l.rows.filter(x=>x.optedIn),results=[];
  // Bounded preview cohort, small batches; reject partial leaderboards.
  for(let offset=0;offset<eligible.length;offset+=4){
   const batch=await Promise.all(eligible.slice(offset,offset+4).map(async x=>{
    const p=await account(db,x.accountId);if(!p||p.studentId!==x.studentId)throw Error("RANKING_ACCOUNT_CHANGED");clean(p,clock.now());
    const xp=await snapshot(db,p.studentId,clock,projectXP);if(!xp||JSON.stringify(p)!==JSON.stringify(await account(db,x.accountId)))throw Error("RANKING_CHANGED");
    return {nickname:p.nickname,xp:xp.totalXP};
   }));results.push(...batch);
  }
  if(!await still())return fail("STUDENT_AUTH_REQUIRED");
  if((await read(db)).version!==l.version)continue;
  return {ok:true,status:"STUDENT_RANKINGS",scope:SCOPE,observedAt:clock.now(),entries:rankEntries(results),ownNickname:a.nickname};
 }
 return fail("RANKING_CHANGED");
 }catch{return fail("RANKING_UNAVAILABLE");}
}
export async function adminRanking({input,db,clock,resolveStaff}){
 const get=input?.action==="ranking-approval",change=input?.action==="ranking-set-approval";
 if(!(get||change)||!aid(input.accountId)||!(get?exact(input,["action","accountId"]):exact(input,["action","accountId","approved"])&&typeof input.approved==="boolean"))return fail("INVALID_INPUT");
 try{
 const staff=await resolveStaff();if(!staff||change&&!staff.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
 const a=await account(db,input.accountId);if(!a)return fail("STUDENT_NOT_FOUND");clean(a,clock.now());
 const still=async()=>{const s=await resolveStaff();return s?.staffId===staff.staffId&&s.version===staff.version&&(!change||s.permissions?.includes("schedule:attendance"))&&JSON.stringify(a)===JSON.stringify(await account(db,input.accountId));};
 for(let i=0;i<5;i++){
  const l=await read(db),s=status(a,l);
  if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
  if(get||s.approved===input.approved){if((await read(db)).version!==l.version)continue;return {ok:true,status:"ADMIN_RANKING_APPROVAL",accountId:input.accountId,canManage:staff.permissions?.includes("schedule:attendance")===true,...s};}
  const rows=l.rows.filter(x=>x.accountId!==a.accountId&&x.studentId!==a.studentId);
  if(input.approved){if(rows.length>=LIMIT)return fail("RANKING_COHORT_FULL");rows.push({accountId:a.accountId,studentId:a.studentId,optedIn:false,staffId:staff.staffId,approvedAt:clock.now()});}
  if(!await save(db,l,rows))continue;
  return {ok:true,status:"ADMIN_RANKING_APPROVAL",accountId:input.accountId,canManage:true,approved:input.approved,optedIn:false};
 }
 return fail("RANKING_CHANGED");
 }catch{return fail("RANKING_UNAVAILABLE");}
}
