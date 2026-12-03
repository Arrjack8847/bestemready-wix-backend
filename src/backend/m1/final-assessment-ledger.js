import {catalog} from "./student-progress-catalog.js";
import {bankRevision} from "./quiz-bank-data.js";
import {randomBytes} from "node:crypto";
export const FINAL_COLLECTION="SandboxBillingState",finalKey=id=>"l3-final-"+id;
const scope="m1-l3-final-assessment-v1",idOK=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x),uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
export const projectLevel=id=>/^level-([2-6])-/.test(id)?Number(id[6]):1;
export const rubric=level=>level===1?["Correct model and essential parts","Stable assembly","Moving parts operate freely","Model performs its intended function"]:["Correct model and essential parts","Stable assembly","Correct mechanical or electronic connections","Model performs its intended function","Student explains and demonstrates the result"];
export const passRule=(a)=>a.checks.filter(Boolean).length>=(a.level===1?3:4)&&(a.level===1||a.submittedAt<=a.deadline);
export function validateFinal(row,studentId){
 if(!idOK(studentId))throw Error("INVALID_STUDENT");
 if(row===null)return {version:null,attempts:[]};
 if(row.environment!=="sandbox-qa"||typeof row.stateVersion!=="string"||typeof row.stateJson!=="string"||row.stateJson.length>100000)throw Error("INVALID_FINAL_LEDGER");
 const s=JSON.parse(row.stateJson),keys=["attemptId","level","projectId","startedAt","deadline","sessionEnd","submittedAt","gradedAt","staffId","checks","status"];
 if(s.scope!==scope||s.studentId!==studentId||s.catalogRevision!==catalog.source||s.quizRevision!==bankRevision||!Array.isArray(s.attempts)||s.attempts.length>60||new Set(s.attempts.map(a=>a.attemptId)).size!==s.attempts.length)throw Error("INVALID_FINAL_LEDGER");
 const passed=new Set();
 for(const a of s.attempts){
  if(!a||Object.keys(a).length!==keys.length||!keys.every(k=>Object.hasOwn(a,k))||!uuid(a.attemptId)||!Number.isInteger(a.level)||a.level<1||a.level>6||!catalog.building.includes(a.projectId)||projectLevel(a.projectId)!==a.level||!time(a.startedAt)||!time(a.sessionEnd)||a.sessionEnd<=a.startedAt||a.deadline!==Math.min(a.startedAt+900000,a.sessionEnd)||passed.has(a.level))throw Error("INVALID_FINAL_ATTEMPT");
  if(a.level>1&&!Array.from({length:a.level-1},(_,i)=>i+1).every(n=>passed.has(n)))throw Error("INVALID_FINAL_SEQUENCE");
  if(a.status==="started"){if([a.submittedAt,a.gradedAt,a.staffId,a.checks].some(x=>x!==null))throw Error("INVALID_FINAL_ATTEMPT");continue;}
  if(a.status==="expired"){if([a.submittedAt,a.gradedAt,a.staffId,a.checks].some(x=>x!==null))throw Error("INVALID_FINAL_ATTEMPT");continue;}
  if(!time(a.submittedAt)||a.submittedAt<a.startedAt||a.submittedAt>=a.sessionEnd)throw Error("INVALID_FINAL_SUBMISSION");
  if(a.status==="submitted"){if([a.gradedAt,a.staffId,a.checks].some(x=>x!==null))throw Error("INVALID_FINAL_GRADE");continue;}
  if(!["passed","failed"].includes(a.status)||!time(a.gradedAt)||a.gradedAt<a.submittedAt||!/^staff-[a-z0-9-]{10,64}$/.test(a.staffId??"")||!Array.isArray(a.checks)||a.checks.length!==rubric(a.level).length||a.checks.some(x=>typeof x!=="boolean")||(a.status==="passed")!==passRule(a))throw Error("INVALID_FINAL_GRADE");
  if(a.status==="passed")passed.add(a.level);
 }
 if(s.attempts.filter(a=>["started","submitted"].includes(a.status)).length>1)throw Error("MULTIPLE_FINAL_ATTEMPTS");
 return {version:row.stateVersion,attempts:s.attempts};
}
export async function readFinalLedger(db,id){return validateFinal(await db.get(FINAL_COLLECTION,finalKey(id)),id);}
export const finalPasses=ledger=>ledger.attempts.filter(a=>a.status==="passed").map(a=>a.level);
export async function saveFinalLedger(db,id,prior,attempts){
 const row={environment:"sandbox-qa",stateVersion:randomBytes(16).toString("hex"),stateJson:JSON.stringify({scope,studentId:id,catalogRevision:catalog.source,quizRevision:bankRevision,attempts})};
 validateFinal(row,id);
 const key=finalKey(id),won=prior.version===null?await db.insert(FINAL_COLLECTION,key,row):await db.replaceIfVersion(FINAL_COLLECTION,key,prior.version,row);
 if(won!==true)return false;
 const saved=await readFinalLedger(db,id);if(saved.version!==row.stateVersion||JSON.stringify(saved.attempts)!==JSON.stringify(attempts))throw Error("FINAL_WRITE_UNCONFIRMED");
 return true;
}
