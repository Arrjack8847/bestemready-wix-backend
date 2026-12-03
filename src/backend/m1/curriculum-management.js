// L7: versioned curriculum change proposals. The pinned active academic contract is immutable.
import {createHash,randomBytes} from "node:crypto";
import {catalog} from "./student-progress-catalog.js";
import {getQuizBank,bankRevision} from "./quiz-bank-data.js";
import {levelOf} from "./level-progression.js";
const C="SandboxBillingState",scope="m1-l7-curriculum-draft-v1";
const projects=[...new Set([...catalog.learning,...catalog.building,...catalog.reference])].sort();
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const fail=status=>({ok:false,status}),version=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x);
const text=(x,n)=>typeof x==="string"&&x===x.trim()&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
const key=id=>"l7-curriculum-"+createHash("sha256").update(id).digest("hex");
export function validWixPdf(s){if(s==="")return true;if(typeof s!=="string"||s.length>250)return false;try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&(/^[a-z0-9-]+\.usrfiles\.com$/.test(u.hostname)||u.hostname==="static.wixstatic.com")&&/^\/(?:ugd|media)\/[a-zA-Z0-9_.-]+\.pdf$/i.test(u.pathname)&&u.href===s;}catch{return false;}}
export function validDraft(d){return exact(d,["title","category","learningPdf","buildingPdf","prerequisiteNotes","assessmentNotes"])&&text(d.title,80)&&d.title.length>0&&text(d.category,80)&&validWixPdf(d.learningPdf)&&validWixPdf(d.buildingPdf)&&text(d.prerequisiteNotes,160)&&text(d.assessmentNotes,160);}
const item=id=>({projectId:id,level:levelOf(id),learning:catalog.learning.includes(id),building:catalog.building.includes(id),reference:catalog.reference.includes(id),quiz:!!getQuizBank(id)});
const projectOK=id=>typeof id==="string"&&projects.includes(id);
function decode(row,id){
 if(row===null)return {revision:null,changes:[]};
 if(row.environment!=="sandbox-qa"||!version(row.stateVersion)||typeof row.stateJson!=="string"||row.stateJson.length>32000)throw Error("INVALID_CURRICULUM_DRAFT");
 const s=JSON.parse(row.stateJson);
 if(!exact(s,["scope","projectId","catalogRevision","changes"])||s.scope!==scope||s.projectId!==id||s.catalogRevision!==catalog.source||!Array.isArray(s.changes)||s.changes.length<1||s.changes.length>20||new Set(s.changes.map(x=>x.revision)).size!==s.changes.length)throw Error("INVALID_CURRICULUM_DRAFT");
 for(const [i,x] of s.changes.entries())if(!exact(x,["revision","staffId","at","draft"])||!version(x.revision)||!/^staff-[a-z0-9-]{10,64}$/.test(x.staffId??"")||!Number.isSafeInteger(x.at)||x.at<=0||i>0&&x.at<s.changes[i-1].at||!(x.draft===null||validDraft(x.draft)))throw Error("INVALID_CURRICULUM_DRAFT");
 if(s.changes.at(-1).revision!==row.stateVersion)throw Error("INVALID_CURRICULUM_DRAFT");
 return {revision:row.stateVersion,changes:s.changes};
}
const read=async(db,id)=>decode(await db.get(C,key(id)),id);
const publicDraft=l=>({revision:l.revision,draft:l.changes.at(-1)?.draft??null,history:l.changes.map(({revision,at,draft})=>({revision,at,kind:draft===null?"discarded":"saved"})).reverse()});
export async function dispatchCurriculum({input,db,clock,resolveStaff}){
 const list=input?.action==="curriculum-list",detail=input?.action==="curriculum-detail",save=input?.action==="curriculum-save",discard=input?.action==="curriculum-discard";
 if(!(list||detail||save||discard)||!(list?exact(input,["action","level","page","search"])&&Number.isInteger(input.level)&&input.level>=1&&input.level<=6&&Number.isInteger(input.page)&&input.page>=1&&input.page<=100&&text(input.search,80):detail?exact(input,["action","projectId"])&&projectOK(input.projectId):exact(input,save?["action","projectId","revision","draft"]:["action","projectId","revision"])&&projectOK(input.projectId)&&(input.revision===null||version(input.revision))&&(!save||validDraft(input.draft))))return fail("INVALID_INPUT");
 try{
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 const canEdit=actor.permissions?.includes("schedule:attendance")===true;
 if((save||discard)&&!canEdit)return fail("ADMIN_ACCESS_REQUIRED");
 const still=async()=>{const a=await resolveStaff();return a?.staffId===actor.staffId&&a.version===actor.version&&(!(save||discard)||a.permissions?.includes("schedule:attendance"));};
 if(list){const rows=projects.filter(id=>levelOf(id)===input.level&&id.includes(input.search.toLowerCase().replaceAll(" ","-")));if(!await still())return fail("ADMIN_ACCESS_REQUIRED");return {ok:true,status:"CURRICULUM_LIST",level:input.level,page:input.page,total:rows.length,catalogRevision:catalog.source,quizRevision:bankRevision,canEdit,items:rows.slice((input.page-1)*10,input.page*10).map(item)};}
 const id=input.projectId,l=await read(db,id);
 if(detail){if(!await still())return fail("ADMIN_ACCESS_REQUIRED");if(JSON.stringify(l)!==JSON.stringify(await read(db,id)))return fail("CURRICULUM_CHANGED");return {ok:true,status:"CURRICULUM_DETAIL",project:item(id),canEdit,...publicDraft(l)};}
 if(l.revision!==input.revision)return fail("CURRICULUM_CHANGED");
 const draft=save?input.draft:null;
 if(JSON.stringify(l.changes.at(-1)?.draft??null)===JSON.stringify(draft)){if(!await still())return fail("ADMIN_ACCESS_REQUIRED");return {ok:true,status:"CURRICULUM_DRAFT_SAVED",projectId:id,...publicDraft(l)};}
 if(l.changes.length>=20)return fail("CURRICULUM_HISTORY_LIMIT");
 const rev=randomBytes(16).toString("hex"),at=clock.now(),changes=[...l.changes,{revision:rev,staffId:actor.staffId,at,draft}],row={environment:"sandbox-qa",stateVersion:rev,stateJson:JSON.stringify({scope,projectId:id,catalogRevision:catalog.source,changes})};
 decode(row,id);
 if(!await still())return fail("ADMIN_ACCESS_REQUIRED");
 const won=l.revision===null?await db.insert(C,key(id),row):await db.replaceIfVersion(C,key(id),l.revision,row);
 if(won!==true)return fail("CURRICULUM_CHANGED");
 const fresh=await read(db,id);if(fresh.revision!==rev||JSON.stringify(fresh.changes)!==JSON.stringify(changes))return fail("COMMIT_UNCONFIRMED");
 return {ok:true,status:"CURRICULUM_DRAFT_SAVED",projectId:id,...publicDraft(fresh)};
 }catch{return fail("CURRICULUM_UNAVAILABLE");}
}
