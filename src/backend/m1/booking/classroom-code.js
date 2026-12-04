// CI-N2: staff-only shared classroom code issuance. No student endpoint.
import {createHmac,timingSafeEqual} from "node:crypto";
import {activeClassroom,classroomSessions,classroomSummary,validateClassroomSessions,MAX_CLASSROOM_CODES} from "./classroom-session.js";
const id=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(v);
const code=v=>typeof v==="string"&&/^\d{6}$/.test(v);
const fail=status=>({ok:false,status});
function mac(secret,sessionId,plain){return createHmac("sha256",Buffer.from(secret,"hex")).update(JSON.stringify(["classroom-code-v1",sessionId,plain])).digest("hex");}
const secretValid=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
// SC1: derive a pseudorandom code from a secret and unique session ID.
// Reconstruct only for authorized staff; storage still contains HMAC digests.
export function classroomCodeFor(secret,sessionId,history=[]){
 if(!secretValid(secret)||!id(sessionId))throw Error("CLASSROOM_CODE_DISABLED");
 for(let i=0;i<50;i++){
  const n=createHmac("sha256",Buffer.from(secret,"hex")).update(JSON.stringify(["classroom-display-v1",sessionId,history.length+1,i])).digest().readUInt32BE(0);
  if(n>=4294000000)continue;
  const plain=String(n%1000000).padStart(6,"0"),digest=mac(secret,sessionId,plain);
  if(!history.includes(digest))return {plain,digest};
 }
 throw Error("CLASSROOM_CODE_UNAVAILABLE");
}
// Internal predicate only; callers must separately enforce authenticated student,
// per-student rate limits, booking eligibility and atomic attendance writes.
export function classroomCodeMatches({state,now,sessionId,plain,secret}){
 if(!id(sessionId)||!code(plain)||!secretValid(secret))return false;
 try{
  validateClassroomSessions(state,now);
  const r=activeClassroom(state,now),d=r?.codeState?.digests.at(-1);
  return r?.id===sessionId&&typeof d==="string"&&r.codeState.issuedAt<=now&&timingSafeEqual(Buffer.from(d,"hex"),Buffer.from(mac(secret,r.id,plain),"hex"));
 }catch{return false;}
}
export function createClassroomCodeEngine({repository,resolveStaff,secret,clock=Date.now,newCode}){
 if(!secretValid(secret))throw Error("CLASSROOM_CODE_DISABLED");
 async function staff(actor){const a=await resolveStaff(actor);return a&&id(a.staffId)&&typeof a.version==="string"&&a.version&&a.permissions?.includes("schedule:attendance")?a:null;}
 async function issue(actor,{sessionId,expectedGeneration}={}){
  if(!id(sessionId)||!Number.isInteger(expectedGeneration)||expectedGeneration<0||expectedGeneration>MAX_CLASSROOM_CODES)return fail("INVALID_INPUT");
  try{
   const original=await staff(actor);if(!original)return fail("STAFF_REQUIRED");
   for(let n=0;n<8;n++){
    const snap=await repository.read(),now=clock();validateClassroomSessions(snap.state,now);
    const r=activeClassroom(snap.state,now);
    if(r?.id!==sessionId)return fail("CLASSROOM_NOT_CURRENT");
    const history=r.codeState?.digests??[];
    if(history.length!==expectedGeneration)return fail("CLASSROOM_CODE_CHANGED");
    if(history.length>=MAX_CLASSROOM_CODES)return fail("CLASSROOM_CODE_LIMIT");
    let plain,digest;
    if(!newCode)({plain,digest}=classroomCodeFor(secret,r.id,history));
    else for(let i=0;i<50;i++){const p=newCode();if(!code(p))return fail("CLASSROOM_CODE_UNAVAILABLE");const d=mac(secret,r.id,p);if(!history.includes(d)){plain=p;digest=d;break;}}
    if(plain===undefined)return fail("CLASSROOM_CODE_UNAVAILABLE");
    const fresh=await staff(actor),at=clock();
    if(fresh?.staffId!==original.staffId||fresh.version!==original.version)return fail("STAFF_REQUIRED");
    if(!Number.isSafeInteger(at)||at<now||at>=r.endAt)return fail("CLASSROOM_NOT_CURRENT");
    const next={...r,codeState:{issuedAt:at,digests:[...history,digest]}};
    const state={...snap.state,classroomSessions:classroomSessions(snap.state).map(x=>x.id===r.id?next:x)};
    validateClassroomSessions(state,at);
    const saved=await repository.compareAndSet(snap.version,state);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
    // Return the plain code only to the authenticated issuer after confirmed CAS.
    return {ok:true,status:"CLASSROOM_CODE_ISSUED",session:classroomSummary(next),code:plain,expiresAt:r.endAt};
   }
   return fail("CLASSROOM_CODE_CHANGED");
  }catch{return fail("CLASSROOM_CODE_UNAVAILABLE");}
 }
 return {issue};
}
