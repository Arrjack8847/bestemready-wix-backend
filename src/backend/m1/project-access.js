import {readFinalLedger,finalPasses} from "./final-assessment-ledger.js";
// L2: all authorization derives from the canonical M1 progress row and curriculum.
import {catalog} from "./student-progress-catalog.js";
import {getQuizBank} from "./quiz-bank-data.js";
import {levelOf,projectLevelProgress} from "./level-progression.js";
import {view} from "./student-progress-read.js";
import {PROGRESS_COLLECTION} from "./student-progress.js";
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status});
const learning=new Set(catalog.learning),building=new Set([...catalog.building,...catalog.reference]);
const validLevel=n=>Number.isInteger(n)&&n>=1&&n<=6;
export function validAccessTarget(t){return ["level","challenge"].includes(t?.kind)?exact(t,["kind","level"])&&validLevel(t.level):exact(t,["kind","projectId"])&&["project","learning","building","quiz"].includes(t.kind)&&levelOf(t.projectId)!==null;}
export function projectAccess(progress,target,verifiedFinalLevels=[]){
 if(!validAccessTarget(target))return fail("INVALID_INPUT");
 const level=target.level??levelOf(target.projectId),p=projectLevelProgress(progress,{verifiedFinalLevels}),row=p.levels[level-1],id=target.projectId;
 if(row.status==="locked")return fail("LEVEL_LOCKED");
 if(target.kind==="challenge"&&!row.courseworkComplete)return fail("COURSEWORK_REQUIRED");
 if(target.kind==="learning"&&!learning.has(id)||target.kind==="building"&&!building.has(id)||target.kind==="quiz"&&(!learning.has(id)||!getQuizBank(id)))return fail("ACTIVITY_UNAVAILABLE");
 if(["building","quiz"].includes(target.kind)&&learning.has(id)&&!progress.completedLessonIds.includes(id))return fail("LEARNING_PREREQUISITE_REQUIRED");
 return {ok:true,status:"PROJECT_ACCESS_GRANTED"};
}
export async function readProjectAccess({db,actor,target}){
 if(!validAccessTarget(target))return fail("INVALID_INPUT");
 if(actor?.role!=="student"||actor.environment!=="private-preview"||!/^qa-j2-[a-f0-9]{64}$/.test(actor.studentId??""))return fail("STUDENT_AUTH_REQUIRED");
 try{
 const id="m1-"+actor.studentId+"-robot",row=await db.get(PROGRESS_COLLECTION,id),p=view(row,actor.studentId,"robot"),finals=await readFinalLedger(db,actor.studentId),fresh=await db.get(PROGRESS_COLLECTION,id);
 if(JSON.stringify(await readFinalLedger(db,actor.studentId))!==JSON.stringify(finals)||(row?.stateVersion??null)!==(fresh?.stateVersion??null)||JSON.stringify(view(fresh,actor.studentId,"robot"))!==JSON.stringify(p))return fail("PROGRESSION_CHANGED");
 return projectAccess(p,target,finalPasses(finals));
 }catch{return fail("PROGRESSION_UNAVAILABLE");}
}
