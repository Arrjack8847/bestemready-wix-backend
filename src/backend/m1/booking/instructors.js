// C4: fictional instructor roster, distinct from authenticated staff principals.
import {POLICY,HOUR,dayStart} from "./policy.js";
import {validWeek,withinCentreHours} from "./centre-hours.js";
import {validDay} from "./centre-closures.js";
export const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
export const identifier=x=>typeof x==="string"&&/^[-a-zA-Z0-9_]{16,128}$/.test(x);
export const instructorName=x=>typeof x==="string"&&/^QA [A-Za-z][A-Za-z0-9 _-]{1,39}$/.test(x)&&x.trim()===x;
export const roles=["lead","assistant"];
export const validProfile=x=>exact(x,["id","name","role","active","week"])&&identifier(x.id)&&instructorName(x.name)&&roles.includes(x.role)&&typeof x.active==="boolean"&&validWeek(x.week);
export const validAssignment=x=>exact(x,["day","hour","instructorId"])&&validDay(x.day)&&POLICY.openHours.includes(x.hour)&&identifier(x.instructorId);
export const assignmentKey=x=>x.day+"/"+x.hour;
export const roster=s=>s.instructors??{revision:null,profiles:[],assignments:[],updatedAt:null,staffId:null};
export function validateInstructors(s){
 if(!Object.hasOwn(s,"instructors"))return;
 const x=s.instructors;
 if(!exact(x,["revision","profiles","assignments","updatedAt","staffId"])||!identifier(x.revision)||!identifier(x.staffId)||!Number.isSafeInteger(x.updatedAt)||x.updatedAt<=0||!Array.isArray(x.profiles)||x.profiles.length>30||!x.profiles.every(validProfile)||new Set(x.profiles.map(p=>p.id)).size!==x.profiles.length||new Set(x.profiles.map(p=>p.name.toLowerCase())).size!==x.profiles.length||!Array.isArray(x.assignments)||x.assignments.length>300||!x.assignments.every(a=>validAssignment(a)&&x.profiles.some(p=>p.id===a.instructorId))||new Set(x.assignments.map(assignmentKey)).size!==x.assignments.length)throw Error("INVALID_INSTRUCTORS");
}
export function assignmentAllowed(s,a,p){
 if(!p?.active||!validAssignment(a))return false;
 const t=dayStart(a.day),weekday=(new Date(t+8*HOUR).getUTCDay()+6)%7;
 return p.week[weekday].includes(a.hour)&&withinCentreHours(s,{day:a.day,startAt:t+a.hour*HOUR});
}
export function instructorConflict(s,now){
 const r=roster(s);return r.assignments.some(a=>dayStart(a.day)+(a.hour+1)*HOUR>now&&!assignmentAllowed(s,a,r.profiles.find(p=>p.id===a.instructorId)));
}
