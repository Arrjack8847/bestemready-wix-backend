import {randomUUID} from "node:crypto";
import {POLICY,DAY,HOUR,dayStart,businessDay} from "./booking/policy.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {exact,identifier,instructorName,roles,validProfile,validAssignment,assignmentKey,roster,assignmentAllowed,instructorConflict} from "./booking/instructors.js";
import {validWeek} from "./booking/centre-hours.js";
import {validDay} from "./booking/centre-closures.js";
const fail=status=>({ok:false,status}),canEdit=a=>a?.permissions?.includes("schedule:attendance")===true,same=(a,b)=>b?.staffId===a.staffId&&b.version===a.version;
const rev=x=>x===null||identifier(x);
function view(s,a,now){const r=roster(s);return {policy:"qa-instructor-roster-v1",timeZone:POLICY.timeZone,allowedHours:[...POLICY.openHours],revision:r.revision,observedAt:now,canEdit:canEdit(a),profiles:r.profiles,assignments:r.assignments.filter(x=>x.day>=businessDay(now)).sort((a,b)=>a.day.localeCompare(b.day)||a.hour-b.hour)};}
export async function adminInstructors({input,db,clock,resolveStaff}){
 const action=input?.action,get=action==="instructors",profile=action==="instructor-save",assign=action==="instructor-assign",remove=action==="instructor-unassign";
 if(!(get&&exact(input,["action"])||profile&&exact(input,["action","revision","id","name","role","active","week"])&&rev(input.revision)&&rev(input.id)&&instructorName(input.name)&&roles.includes(input.role)&&typeof input.active==="boolean"&&validWeek(input.week)||assign&&exact(input,["action","revision","day","hour","instructorId"])&&rev(input.revision)&&validAssignment({day:input.day,hour:input.hour,instructorId:input.instructorId})||remove&&exact(input,["action","revision","day","hour"])&&rev(input.revision)&&validDay(input.day)&&POLICY.openHours.includes(input.hour)))return fail("INVALID_INPUT");
 try{
 const a=await resolveStaff();if(!a||!get&&!canEdit(a))return fail("ADMIN_ACCESS_REQUIRED");
 const repo=createSchedulingRepository({db,clock:clock.now});
 for(let i=0;i<4;i++){
  const snap=await repo.read(),s=snap.state,now=clock.now(),b=await resolveStaff();
  if(!same(a,b)||!get&&!canEdit(b))return fail("ADMIN_ACCESS_REQUIRED");
  if(get){if((await repo.read()).version!==snap.version)continue;return {ok:true,status:"INSTRUCTORS",roster:view(s,b,now)};}
  const prior=roster(s);if(prior.revision!==input.revision)return fail("INSTRUCTORS_CHANGED");
  const next=structuredClone(prior);
  if(profile){
   if(input.id!==null&&!next.profiles.some(p=>p.id===input.id))return fail("INSTRUCTOR_NOT_FOUND");
   if(next.profiles.some(p=>p.id!==input.id&&p.name.toLowerCase()===input.name.toLowerCase()))return fail("INSTRUCTOR_DUPLICATE");
   const p={id:input.id??randomUUID(),name:input.name,role:input.role,active:input.active,week:input.week.map(x=>[...x])};
   if(!validProfile(p))return fail("INVALID_INPUT");
   next.profiles=next.profiles.filter(x=>x.id!==p.id);next.profiles.push(p);next.profiles.sort((a,b)=>a.name.localeCompare(b.name));
  }else{
   const start=dayStart(input.day)+input.hour*HOUR,today=dayStart(businessDay(now));
   if(start<=now||dayStart(input.day)>today+365*DAY)return fail("INVALID_INPUT");
   const key=assignmentKey(input),old=next.assignments.find(x=>assignmentKey(x)===key);
   if(assign){
    const target={day:input.day,hour:input.hour,instructorId:input.instructorId},p=next.profiles.find(x=>x.id===input.instructorId);
    if(!assignmentAllowed(s,target,p))return fail("INSTRUCTOR_UNAVAILABLE");
    if(old&&old.instructorId!==target.instructorId)return fail("INSTRUCTOR_SLOT_OCCUPIED");
    if(!old)next.assignments.push(target);
   }else next.assignments=next.assignments.filter(x=>assignmentKey(x)!==key);
  }
  if(next.profiles.length>30||next.assignments.length>300)return fail("INSTRUCTOR_LIMIT");
  if(JSON.stringify(next)===JSON.stringify(prior))return {ok:true,status:"INSTRUCTORS",roster:view(s,b,now)};
  Object.assign(next,{revision:randomUUID(),updatedAt:now,staffId:b.staffId});const state={...s,instructors:next};
  if(instructorConflict(state,now))return fail("INSTRUCTOR_CONFLICT");
  const result=await repo.compareAndSet(snap.version,state);if(result.status==="conflict")continue;if(result.status!=="committed")return fail("INSTRUCTORS_UNCONFIRMED");
  const c=await resolveStaff();if(!same(a,c)||!canEdit(c))return fail("ADMIN_ACCESS_REQUIRED");
  return {ok:true,status:"INSTRUCTORS",roster:view(state,c,clock.now())};
 }return fail("INSTRUCTORS_CHANGED");
 }catch{return fail("INSTRUCTORS_UNAVAILABLE");}
}
