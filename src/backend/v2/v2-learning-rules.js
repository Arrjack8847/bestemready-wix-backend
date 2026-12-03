// V2 server-only domain rules. Not wired to live routes or provider storage.
// All context, catalogs, time and evidence are supplied by trusted server adapters.
// Persistence must atomically recheck grant/version and commit mutations (Agent 1/3).
import {randomInt} from "crypto";
export const QUIZ_COUNT=5, QUIZ_PASS=4, FINAL_BUILD_MS=900000;
const id=x=>typeof x==="string"&&x.length>0;
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const fail=code=>({ok:false,code});
const ok=value=>({ok:true,...value});
export function authorizeLearning({principal,grant,membership,deviceId,now,level,unlockedLevel}={}){
 if(principal?.role!=="student"||!id(principal.studentId))return fail("UNAUTHENTICATED");
 if(!stamp(now)||!id(deviceId)||!Number.isInteger(level)||level<1||level>6||!Number.isInteger(unlockedLevel)||unlockedLevel<1||unlockedLevel>6)return fail("FORBIDDEN");
 if(membership?.studentId!==principal.studentId||!id(membership.id)||membership.status!=="active"||!stamp(membership.startAt)||!stamp(membership.endAt)||now<membership.startAt||now>=membership.endAt)return fail("MEMBERSHIP_REQUIRED");
 if(grant?.studentId!==principal.studentId||grant.membershipPeriodId!==membership.id||!id(grant.id)||!id(grant.version)||grant.state!=="active"||grant.deviceId!==deviceId)return fail("FORBIDDEN");
 if(grant.startsAt===null)return fail("POLICY_PENDING");
 if(!stamp(grant.startsAt)||!stamp(grant.endsAt)||now<grant.startsAt||now>=grant.endsAt)return fail("GRANT_EXPIRED");
 if(level>unlockedLevel)return fail("LEVEL_LOCKED");
 return ok({studentId:principal.studentId,grantId:grant.id,grantVersion:grant.version,level,validUntil:Math.min(grant.endsAt,membership.endAt)});
}
function choose(items,count,pick){
 const pool=[...items], selected=[];
 while(selected.length<count){const n=pick(pool.length);if(!Number.isInteger(n)||n<0||n>=pool.length)throw Error("INVALID_RANDOM");selected.push(pool.splice(n,1)[0]);}
 return selected;
}
const validQuestion=q=>id(q?.id)&&id(q.prompt)&&Array.isArray(q.choices)&&q.choices.length===4&&q.choices.every(id)&&Number.isInteger(q.correctIndex)&&q.correctIndex>=0&&q.correctIndex<4&&id(q.explanation);
export function selectQuiz(bank,pick=randomInt){
 if(!Array.isArray(bank)||bank.length<QUIZ_COUNT||!bank.every(validQuestion)||new Set(bank.map(q=>q.id)).size!==bank.length)return fail("CONTENT_UNAVAILABLE");
 return ok({questions:structuredClone(choose(bank,QUIZ_COUNT,pick))});
}
// Explicit allowlist; never serialize private question snapshots before submission.
export const quizQuestions=questions=>questions.map(({id,prompt,choices})=>({id,prompt,choices:[...choices]}));
export function gradeQuiz(questions,answers){
 if(!Array.isArray(questions)||questions.length!==QUIZ_COUNT||!questions.every(validQuestion)||new Set(questions.map(q=>q.id)).size!==QUIZ_COUNT||!answers||typeof answers!=="object"||Array.isArray(answers)||Object.keys(answers).length!==QUIZ_COUNT||questions.some(q=>!Object.hasOwn(answers,q.id)||!Number.isInteger(answers[q.id])||answers[q.id]<0||answers[q.id]>3))return fail("INVALID_ANSWERS");
 const review=questions.map(q=>({...quizQuestions([q])[0],selectedIndex:answers[q.id],correctIndex:q.correctIndex,explanation:q.explanation}));
 const correctCount=review.filter(q=>q.selectedIndex===q.correctIndex).length;
 return ok({correctCount,passed:correctCount>=QUIZ_PASS,review});
}
export function checkpoint(access,record,{resourceId,position,maxPosition,expectedVersion}){
 if(!access?.ok||record?.studentId!==access.studentId||record.resourceId!==resourceId)return fail("FORBIDDEN");
 if(record.version!==expectedVersion)return fail("CONFLICT");
 if(!Number.isSafeInteger(position)||!Number.isSafeInteger(maxPosition)||position<0||position>maxPosition||!Number.isSafeInteger(record.position)||record.position<0||record.position>maxPosition)return fail("INVALID_POSITION");
 return ok({position:Math.max(record.position,position),expectedVersion});
}
export function beginFinalBuild({access,variants,level,now,attemptId,prerequisitesVerified},pick=randomInt){
 if(!access?.ok||access.level!==level||!id(attemptId)||!stamp(now)||!stamp(access.validUntil)||now>=access.validUntil)return fail("FORBIDDEN");
 if(prerequisitesVerified!==true)return fail("PREREQUISITES_REQUIRED");
 if(access.validUntil-now<FINAL_BUILD_MS)return fail("POLICY_PENDING");
 if(!Array.isArray(variants)||!variants.length||variants.some(v=>!id(v?.id)||v.level!==level||v.registered!==true)||new Set(variants.map(v=>v.id)).size!==variants.length)return fail("CONTENT_UNAVAILABLE");
 return ok({attempt:{id:attemptId,studentId:access.studentId,grantId:access.grantId,level,variantId:choose(variants,1,pick)[0].id,startedAt:now,deadlineAt:now+FINAL_BUILD_MS,state:"started",version:1}});
}
export function submitFinalBuild({access,attempt,now,expectedVersion}){
 if(!access?.ok||attempt?.studentId!==access.studentId||attempt.grantId!==access.grantId||attempt.level!==access.level)return fail("FORBIDDEN");
 if(attempt.version!==expectedVersion||attempt.state!=="started")return fail("CONFLICT");
 if(!stamp(now)||!stamp(attempt.startedAt)||attempt.deadlineAt!==attempt.startedAt+FINAL_BUILD_MS||now<attempt.startedAt||now>=access.validUntil||now>attempt.deadlineAt)return fail("TIME_EXPIRED");
 return ok({attempt:{...attempt,state:"awaiting-inspection",submittedAt:now,version:attempt.version+1}});
}
export function approveFinalBuild({principal,attempt,expectedVersion,decision,now}){
 if(principal?.role!=="admin"||principal.canApproveFinalBuild!==true||!id(principal.actorId))return fail("FORBIDDEN");
 if(attempt?.version!==expectedVersion||attempt?.state!=="awaiting-inspection")return fail("CONFLICT");
 if(!["pass","fail"].includes(decision)||!stamp(now)||!stamp(attempt.submittedAt)||!stamp(attempt.startedAt)||attempt.deadlineAt!==attempt.startedAt+FINAL_BUILD_MS||attempt.submittedAt<attempt.startedAt||attempt.submittedAt>attempt.deadlineAt||now<attempt.submittedAt)return fail("INVALID_DECISION");
 return ok({attempt:{...attempt,state:decision==="pass"?"passed":"failed",decision:{actorId:principal.actorId,at:now,value:decision},version:attempt.version+1}});
}
// Requirements and evidence are versioned server records, not browser input.
export function levelCompleted({studentId,level,requiredIds,completed,attempts}){
 if(!id(studentId)||!Number.isInteger(level)||level<1||level>6||!Array.isArray(requiredIds)||!requiredIds.length||!requiredIds.every(id)||new Set(requiredIds).size!==requiredIds.length||!Array.isArray(completed)||!Array.isArray(attempts))return false;
 return requiredIds.every(resourceId=>completed.some(r=>r.studentId===studentId&&r.level===level&&r.resourceId===resourceId&&r.verified===true))&&attempts.some(a=>a.studentId===studentId&&a.level===level&&a.state==="passed"&&a.decision?.value==="pass"&&id(a.decision.actorId));
}
// No live reward scoring until policy approved. Unique key is for atomic insert.
export function awardIntent({studentId,sourceRef,awardKey,policy}){
 if(policy?.status!=="approved"||!id(policy.version))return fail("POLICY_PENDING");
 if(!id(studentId)||!id(sourceRef)||!id(awardKey)||!Object.hasOwn(policy.points??{},awardKey)||!Number.isSafeInteger(policy.points[awardKey])||policy.points[awardKey]<0)return fail("INVALID_AWARD");
 return ok({event:{studentId,sourceRef,awardKey,policyVersion:policy.version,points:policy.points[awardKey],idempotencyKey:JSON.stringify([studentId,sourceRef,awardKey])}});
}
