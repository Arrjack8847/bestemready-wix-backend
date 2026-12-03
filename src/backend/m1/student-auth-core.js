import {ensureStudentProgress,validCourse} from "./student-progress.js";
import {readStudentProgress} from "./student-progress-read.js";
import {saveLearningActivity} from "./student-progress-save.js";
// Direct student-only HTTP operation boundary. All authority is resolved in Wix.
const exact=(v,keys)=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const token=t=>typeof t==="string"&&/^[A-Za-z0-9_-]{43}$/.test(t);
const deny=(status=401)=>({http:status,body:{ok:false,status:"SIGN_IN_REFUSED"}});
const reply=(http,body)=>({http,body});
export async function dispatchStudentAuth({input,proofToken="",studentToken="",context,db,emails,openEmail=false,validEmail,reserveEmail}){
 if(!input||typeof input.action!=="string"||!["request","verify","list","sign-in","status","logout","progress-initialize","progress-save","progress-read"].includes(input.action))return deny(400);
 const {action}=input;
 const keys=action==="progress-read"?["action"] :action==="progress-save"?["action","course","event"]:action==="progress-initialize"?["action","course"]:action==="request"?["action","email"]:action==="verify"?["action","email","code"]:action==="sign-in"?["action","studentId","pin"]:["action"];
 if(!exact(input,keys)||(proofToken&&!token(proofToken))||(studentToken&&!token(studentToken)))return deny(400);
 const {identity,svc,locate,proof,familyFor,rate}=context;
 try{
  if(action==="progress-read"){
   const r=await readStudentProgress({db,resolveStudent:()=>identity.resolveStudentSession(studentToken)});
   return reply(r.ok?200:r.status==="STUDENT_AUTH_REQUIRED"?401:503,r);
  }
  if(action==="progress-save"){
   const r=await saveLearningActivity({db,resolveStudent:()=>identity.resolveStudentSession(studentToken),course:input.course,event:input.event});
   return reply(r.ok?200:r.status==="STUDENT_AUTH_REQUIRED"?401:r.status==="INVALID_INPUT"?400:r.status==="PROGRESS_CONFLICT"?409:503,r);
  }
  if(action==="progress-initialize"){
   if(!validCourse(input.course))return deny(400);
   const r=await ensureStudentProgress({db,resolveStudent:()=>identity.resolveStudentSession(studentToken),course:input.course});
   return reply(r.status==="STUDENT_AUTH_REQUIRED"?401:r.ok?200:503,r);
  }
  if(action==="status"){
   const session=await identity.resolveStudentSession(studentToken);
   if(!session)return reply(200,{ok:true,status:"NOT_VERIFIED"});
   const row=await db.get("Children",session.studentId);
   if(row?.childId!==session.studentId||typeof row.name!=="string"||row.accountStatus!=="preview-test")return deny();
   return reply(200,{ok:true,status:"VERIFIED",student:{id:session.studentId,name:row.name},learningAccess:"UNAVAILABLE"});
  }
  if(action==="logout"){
   await identity.logout(studentToken);
   const old=await locate(proofToken,true);if(old)await old.service.logout(proofToken);
   return reply(200,{ok:true,status:"SIGNED_OUT"});
  }
  if(action==="list"){
   const actor=await proof(proofToken);if(!actor)return deny();
   const r=await familyFor(actor.parentId).handle("internal","family-status");
   if(!r.ok||r.status!=="FAMILY_READY")return deny();
   return reply(200,{ok:true,status:"SELECT_STUDENT",students:r.children.map(x=>({id:x.id,name:x.name}))});
  }
  if(action==="request"||action==="verify"){
   if(typeof input.email!=="string")return deny(400);
   const email=input.email.trim().toLowerCase();
   if(!validEmail(email)||(!openEmail&&!emails.includes(email)))return deny(403);
   const candidate=svc(email,true);
   if(action==="request"){
    const limited=await reserveEmail(email);if(limited)return reply(429,{ok:false,status:limited});
    const r=await candidate.requestCode();
    return reply(r.ok?200:["LOCKED","COOLDOWN","HOURLY_LIMIT"].includes(r.status)?429:503,{ok:r.ok,status:r.status});
   }
   if(typeof input.code!=="string"||!/^\d{6}$/.test(input.code))return deny(400);
   const r=await candidate.verifyCode(input.code);
   if(!r.ok)return reply(r.status==="LOCKED"?429:400,{ok:false,status:r.status});
   if(!token(r.token))return deny(503);
   try{const old=await locate(proofToken,true);if(old)await old.service.logout(proofToken);await identity.logout(studentToken);}
   catch{await candidate.logout(r.token);return deny(503);}
   return reply(200,{ok:true,status:"EMAIL_VERIFIED",proofToken:r.token});
  }
  if(typeof input.studentId!=="string"||typeof input.pin!=="string"||!/^\d{6}$/.test(input.pin))return deny(400);
  if(!await rate.reserve("global","private-preview-pin",60,60000))return deny(429);
  const r=await identity.signIn(proofToken,input.studentId,input.pin);
  if(!r.ok||!token(r.token))return deny();
  try{await identity.logout(studentToken);const actor=await identity.resolveStudentSession(r.token);if(actor?.studentId!==input.studentId)throw Error("SESSION_UNCONFIRMED");}
  catch{await identity.logout(r.token);return deny(503);}
  return reply(200,{ok:true,status:"VERIFIED",studentToken:r.token});
 }catch{return reply(503,{ok:false,status:"AUTH_UNAVAILABLE"});}
}
