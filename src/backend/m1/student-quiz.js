import {createHash,randomInt} from "crypto";
import {catalog} from "./student-progress-catalog.js";
import {ensureStudentProgress,PROGRESS_COLLECTION} from "./student-progress.js";
import {getQuizBank,bankRevision} from "./quiz-bank-data.js";
const C="M1QuizAttempts",allowed=new Set(catalog.learning),TTL=14400000;
const sha=x=>createHash("sha256").update(x).digest("hex");
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const text=x=>typeof x==="string"&&x.length>0&&x.length<=4000;
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const idOK=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x);
const ok=(status,body)=>({http:200,body:{ok:true,status,...body}});
const fail=(http,status)=>({http,body:{ok:false,status}});
const publicQ=q=>({id:q.id,topic:q.topic,learningSlide:q.learningSlide,prompt:q.prompt,choices:[...q.choices],hint:q.hint,...(q.diagram?{diagram:q.diagram}:{})});
function validatedBank(projectId,resolveBank){
 const b=resolveBank(projectId);
 if(!b||b.projectId!==projectId||!Array.isArray(b.questions)||b.questions.length!==10||new Set(b.questions.map(q=>q.id)).size!==10)return null;
 if(b.questions.some(q=>!text(q.id)||q.id.length>128||!text(q.topic)||!text(q.prompt)||!text(q.hint)||!text(q.explanation)||!Array.isArray(q.choices)||q.choices.length!==4||q.choices.some(x=>!text(x))||new Set(q.choices).size!==4||!Number.isInteger(q.correctIndex)||q.correctIndex<0||q.correctIndex>3||!Number.isInteger(q.learningSlide)||q.learningSlide<1||q.diagram!==undefined&&!["large-to-small","small-to-large"].includes(q.diagram)))return null;
 const groups=[...new Set(b.questions.map(q=>q.topic))].map(t=>b.questions.filter(q=>q.topic===t));
 return groups.length===5&&groups.every(g=>g.length===2)?{bank:b,groups}:null;
}
function choose(groups,previous,pick){const selected=groups.map(g=>{const fresh=g.filter(q=>!previous.includes(q.id)),pool=fresh.length?fresh:g;return pool[pick(pool.length)];});for(let i=selected.length-1;i>0;i--){const j=pick(i+1);[selected[i],selected[j]]=[selected[j],selected[i]];}return selected.map(q=>q.id);}
const attemptKey=(studentId,attemptId)=>"s8-"+sha(studentId+":"+attemptId);
export function createQuizService({db,resolveStudent,rate,clock=Date.now,newVersion,resolveBank=getQuizBank,revision=bankRevision,pick=randomInt}){
 return async function quiz(input){
  const starting=input?.action==="nickname-quiz-start";
  if(!(starting?exact(input,["action","projectId","attemptId"]):input?.action==="nickname-quiz-submit"&&exact(input,["action","projectId","attemptId","answers"]))||!allowed.has(input.projectId)||!uuid(input.attemptId))return fail(400,"INVALID_INPUT");
  try{
   const a=await resolveStudent();if(a?.role!=="student"||a.environment!=="private-preview"||!idOK(a.studentId))return fail(401,"STUDENT_AUTH_REQUIRED");
   const studentId=a.studentId,projectId=input.projectId,attemptId=input.attemptId.toLowerCase(),key=attemptKey(studentId,attemptId),pid="m1-"+studentId+"-robot";
   const recheck=async()=>{const fresh=await resolveStudent();return fresh?.studentId===studentId&&fresh.role==="student"&&fresh.environment==="private-preview"?fresh:null;};
   const bank=validatedBank(projectId,resolveBank);if(!bank)return fail(404,"QUIZ_NOT_AVAILABLE");
   const decode=row=>{
    if(!row||row.studentId!==studentId||row.projectId!==projectId||row.attemptId!==attemptId||row.bankRevision!==revision||!Number.isSafeInteger(row.createdAt)||row.createdAt<=0||row.expiresAt!==row.createdAt+TTL||!Array.isArray(row.questionIds)||row.questionIds.length!==5||new Set(row.questionIds).size!==5)return null;
    const qs=row.questionIds.map(id=>bank.bank.questions.find(q=>q.id===id));
    return qs.every(Boolean)&&new Set(qs.map(q=>q.topic)).size===5?qs:null;
   };
   let row=await db.get(C,key);
   if(starting){
    if(!row){
     if(!await rate.reserve("global","m1-s8-start",60,60000)||!await rate.reserve("payer","m1-s8-start:"+studentId,30,3600000))return fail(429,"QUIZ_LIMIT");
     const progress=await db.get(PROGRESS_COLLECTION,pid);
     const last=progress?.quizResults?.filter(q=>q.projectId===projectId&&q.verification==="server-verified").at(-1);
     const prev=last?await db.get(C,attemptKey(studentId,last.attemptId)):null;
     const previous=prev?.studentId===studentId&&prev.projectId===projectId&&prev.bankRevision===revision&&Array.isArray(prev.questionIds)?prev.questionIds:[];
     const now=clock();if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_CLOCK");
     const next={studentId,projectId,attemptId,questionIds:choose(bank.groups,previous,pick),bankRevision:revision,createdAt:now,expiresAt:now+TTL,stateVersion:newVersion()};
     if(!await recheck())return fail(401,"STUDENT_AUTH_REQUIRED");
     await db.insert(C,key,next);row=await db.get(C,key);
    }
    const qs=decode(row);if(!qs||row.expiresAt<=clock())return fail(409,"QUIZ_ATTEMPT_EXPIRED");
    if(!await recheck())return fail(401,"STUDENT_AUTH_REQUIRED");
    return ok("QUIZ_STARTED",{attemptId,questions:qs.map(publicQ)});
   }
   const qs=decode(row);if(!qs)return fail(404,"QUIZ_ATTEMPT_NOT_FOUND");
   const answers=input.answers;
   if(!exact(answers,qs.map(q=>q.id))||qs.some(q=>!Number.isInteger(answers[q.id])||answers[q.id]<0||answers[q.id]>3))return fail(400,"INVALID_ANSWERS");
   const review=qs.map(q=>({...publicQ(q),selectedIndex:answers[q.id],correctIndex:q.correctIndex,explanation:q.explanation,learningSlide:q.learningSlide}));
   const score=review.filter(q=>q.correctIndex===q.selectedIndex).length,digest=sha(JSON.stringify(qs.map(q=>[q.id,answers[q.id]])));
   const result={correctCount:score,total:5,passed:score>=4,review};
   const existing=await db.get(PROGRESS_COLLECTION,pid);
   if(!existing&&row.expiresAt<=clock())return fail(409,"QUIZ_ATTEMPT_EXPIRED");
   if(!existing){const ready=await ensureStudentProgress({db,resolveStudent:recheck,course:"robot",newVersion});if(!ready.ok)return fail(ready.status==="STUDENT_AUTH_REQUIRED"?401:503,ready.status);}
   for(let i=0;i<8;i++){
    const progress=await db.get(PROGRESS_COLLECTION,pid);
    if(progress?.studentId!==studentId||progress.course!=="robot"||progress.schemaVersion!==1||!Array.isArray(progress.quizResults)||typeof progress.stateVersion!=="string")return fail(503,"PROGRESS_UNAVAILABLE");
    const old=progress.quizResults.find(q=>q.attemptId===attemptId);
    if(old){if(old.verification!=="server-verified"||old.projectId!==projectId||old.answerDigest!==digest||old.score!==score)return fail(409,"QUIZ_ALREADY_SUBMITTED");if(!await recheck())return fail(401,"STUDENT_AUTH_REQUIRED");return ok("QUIZ_SAVED",{attemptId,result});}
    if(row.expiresAt<=clock())return fail(409,"QUIZ_ATTEMPT_EXPIRED");
    if(progress.quizResults.length>=1000)return fail(409,"PROGRESS_CAPACITY");
    const now=clock(),entry={attemptId,projectId,score,total:5,scorePercent:score*20,status:score>=4?"passed":"failed",verification:"server-verified",submittedAt:now,answerDigest:digest};
    if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_CLOCK");
    const next={...progress,quizResults:[...progress.quizResults,entry],lastActivityAt:Math.max(progress.lastActivityAt??0,now),stateVersion:newVersion()};
    if(!await recheck())return fail(401,"STUDENT_AUTH_REQUIRED");
    if(!await db.replaceIfVersion(PROGRESS_COLLECTION,pid,progress.stateVersion,next))continue;
    const saved=await db.get(PROGRESS_COLLECTION,pid),confirmed=saved?.quizResults?.find(q=>q.attemptId===attemptId);
    if(saved?.studentId!==studentId||saved.course!=="robot"||!confirmed||Object.keys(entry).some(k=>confirmed[k]!==entry[k]))return fail(503,"QUIZ_SAVE_UNCONFIRMED");
    if(!await recheck())return fail(401,"STUDENT_AUTH_REQUIRED");
    return ok("QUIZ_SAVED",{attemptId,result});
   }
   return fail(409,"PROGRESS_CONFLICT");
  }catch{return fail(503,"QUIZ_UNAVAILABLE");}
 };
}
