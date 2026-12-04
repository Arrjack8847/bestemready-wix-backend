// CI-N1/N2: internal classroom lifecycle; no public route.
import {randomUUID} from "node:crypto";
import {businessDay,dayStart,HOUR,slot} from "./policy.js";
const id=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(v);
const time=v=>Number.isSafeInteger(v)&&v>0;
const keys=["id","day","startAt","endAt","openedAt","closedAt","staffId"];
const hash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
export const MAX_CLASSROOM_CODES=20;
function validCodeState(r,now){
 if(!Object.hasOwn(r,"codeState"))return true;
 const c=r.codeState;
 return c&&Object.keys(c).length===2&&Object.hasOwn(c,"issuedAt")&&Object.hasOwn(c,"digests")&&time(c.issuedAt)&&c.issuedAt>=r.openedAt&&c.issuedAt<r.endAt&&(r.closedAt===null||c.issuedAt<=r.closedAt)&&(now===undefined||c.issuedAt<=now)&&Array.isArray(c.digests)&&c.digests.length>=1&&c.digests.length<=MAX_CLASSROOM_CODES&&c.digests.every(hash)&&new Set(c.digests).size===c.digests.length;
}
export function classroomSummary(r){const {codeState,...rest}=r;return {...rest,codeGeneration:codeState?.digests.length??0};}
export const classroomSessions=s=>s.classroomSessions??[];
function validSlot(day,startAt,endAt){
 try{const x=slot(day,(startAt-dayStart(day))/HOUR,"robotics");return x.startAt===startAt&&x.endAt===endAt;}catch{return false;}
}
export function validateClassroomSessions(s,now){
 const rows=classroomSessions(s);
 if(!Array.isArray(rows)||rows.length>10)throw Error("INVALID_CLASSROOM_SESSIONS");
 const ids=new Set(),slots=new Set();
 for(const r of rows){
  if(!r||Object.keys(r).length!==keys.length+(Object.hasOwn(r,"codeState")?1:0)||!validCodeState(r,now)||!keys.every(k=>Object.hasOwn(r,k))||!id(r.id)||!id(r.staffId)||!validSlot(r.day,r.startAt,r.endAt)||!time(r.openedAt)||r.openedAt<r.startAt||r.openedAt>=r.endAt||(r.closedAt!==null&&(!time(r.closedAt)||r.closedAt<r.openedAt||r.closedAt>r.endAt))||(now!==undefined&&(r.openedAt>now||(r.closedAt!==null&&r.closedAt>now)))||ids.has(r.id)||slots.has(r.startAt))throw Error("INVALID_CLASSROOM_SESSION");
  ids.add(r.id);slots.add(r.startAt);
 }
}
export function activeClassroom(s,now){
 if(!time(now))return null;
 return classroomSessions(s).find(r=>r.closedAt===null&&r.openedAt<=now&&r.startAt<=now&&now<r.endAt)??null;
}
const fail=status=>({ok:false,status});
export function createClassroomEngine({repository,resolveStaff,clock=Date.now,newId=randomUUID,codeFor}){
 async function staff(actor){const a=await resolveStaff(actor);return a&&id(a.staffId)&&typeof a.version==="string"&&a.version&&a.permissions?.includes("schedule:attendance")?a:null;}
 async function change(actor,command){
  const opening=command?.action==="open",closing=command?.action==="close";
  if(!opening&&!closing||Object.keys(command).length!==2||(opening?!time(command.startAt):!id(command.sessionId)))return fail("INVALID_INPUT");
  try{
   const original=await staff(actor);if(!original)return fail("STAFF_REQUIRED");
   let candidate,observedId;
   for(let n=0;n<8;n++){
    const snap=await repository.read(),now=clock();
    if(!time(now))return fail("CLASSROOM_UNAVAILABLE");
    const rows=classroomSessions(snap.state);
    const fresh=await staff(actor);
    if(fresh?.staffId!==original.staffId||fresh.version!==original.version)return fail("STAFF_REQUIRED");
    const at=clock();if(!time(at)||at<now)return fail("CLASSROOM_UNAVAILABLE");
    let next,result,display;
    if(opening){
     const day=businessDay(at),startAt=command.startAt,endAt=startAt+HOUR;
     if(!validSlot(day,startAt,endAt)||at<startAt||at>=endAt)return fail("CLASSROOM_NOT_CURRENT");
     const existing=rows.find(r=>r.startAt===startAt);
     if(existing&&existing.closedAt===null){
      if(!codeFor||existing.codeState){
       const history=existing.codeState?.digests;
       if(codeFor&&history){
        const d=codeFor(existing.id,history.slice(0,-1));
        if(d.digest===history.at(-1))display=d.plain;
       }
       return {ok:true,status:"CLASSROOM_OPEN",session:classroomSummary(existing),...(display!==undefined?{code:display,expiresAt:existing.endAt}:{})};
      }
      // Repair an already-open legacy session with no code, without replacing its ID.
      const d=codeFor(existing.id,[]);display=d.plain;
      result={...existing,codeState:{issuedAt:at,digests:[d.digest]}};
      next=rows.map(r=>r.id===existing.id?result:r);
     }else{
     const currentId=existing?.id??null;
     if(observedId===undefined)observedId=currentId;
     else if(observedId!==currentId)return fail("CLASSROOM_CHANGED");
     candidate??=newId();
     if(!id(candidate)||rows.some(r=>r.id===candidate))return fail("CLASSROOM_UNAVAILABLE");
     result={id:candidate,day,startAt,endAt,openedAt:at,closedAt:null,staffId:original.staffId};
     if(codeFor){const d=codeFor(candidate,[]);display=d.plain;result.codeState={issuedAt:at,digests:[d.digest]};}
     // SC5: keep bounded recent lifecycle receipts for reconciliation, never for access.
     next=[...rows.filter(r=>r.startAt!==startAt).sort((a,b)=>b.startAt-a.startAt).slice(0,9),result];
     }
    }else{
     const existing=rows.find(r=>r.id===command.sessionId);
     if(!existing)return fail("CLASSROOM_CHANGED");
     if(existing.closedAt!==null)return {ok:true,status:"CLASSROOM_CLOSED",session:classroomSummary(existing)};
     if(at<existing.openedAt)return fail("CLASSROOM_UNAVAILABLE");
     result={...existing,closedAt:Math.min(at,existing.endAt)};
     next=rows.map(r=>r.id===existing.id?result:r);
    }
    const state={...snap.state,classroomSessions:next};validateClassroomSessions(state,at);
    const saved=await repository.compareAndSet(snap.version,state);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
    return {ok:true,status:opening?"CLASSROOM_OPEN":"CLASSROOM_CLOSED",session:classroomSummary(result),...(display!==undefined?{code:display,expiresAt:result.endAt}:{})};
   }
   return fail("CLASSROOM_CHANGED");
  }catch{return fail("CLASSROOM_UNAVAILABLE");}
 }
 return {open:(actor,startAt)=>change(actor,{action:"open",startAt}),close:(actor,sessionId)=>change(actor,{action:"close",sessionId})};
}
