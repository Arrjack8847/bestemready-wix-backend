import test from "node:test";
import assert from "node:assert/strict";
import {authorizeLearning,selectQuiz,quizQuestions,gradeQuiz,checkpoint,beginFinalBuild,submitFinalBuild,approveFinalBuild,levelCompleted,awardIntent,FINAL_BUILD_MS} from "../src/backend/v2/v2-learning-rules.js";
const now=1000000,principal={role:"student",studentId:"fixture-a"},membership={id:"period-a",studentId:"fixture-a",status:"active",startAt:0,endAt:now+4000000},grant={id:"grant-a",version:"v1",studentId:"fixture-a",membershipPeriodId:"period-a",state:"active",deviceId:"device-a",startsAt:now,endsAt:now+3600000};
const input={principal,membership,grant,deviceId:"device-a",now,level:1,unlockedLevel:1};
const access=authorizeLearning(input),bank=Array.from({length:8},(_,i)=>({id:"q"+i,prompt:"Question "+i,choices:["a","b","c","d"],correctIndex:0,explanation:"Explanation",privateRef:"internal"}));
const variants=[{id:"robot-1",level:1,registered:true},{id:"robot-2",level:1,registered:true}];
const begin=()=>beginFinalBuild({access,variants,level:1,now,attemptId:"attempt-a",prerequisitesVerified:true},n=>n-1).attempt;
const submit=(attempt=begin(),at=now+100)=>submitFinalBuild({access,attempt,now:at,expectedVersion:1});
const admin={role:"admin",actorId:"staff-fixture",canApproveFinalBuild:true};
const approve=(attempt=submit().attempt,decision="pass",p=admin)=>approveFinalBuild({principal:p,attempt,expectedVersion:2,decision,now:now+200});
test("grant rejects unauthenticated, remote, revoked, expired, wrong device and sibling",()=>{
 assert.equal(access.ok,true);
 for(const patch of [{principal:null},{grant:null},{grant:{...grant,state:"revoked"}},{now:grant.endsAt},{deviceId:"device-b"},{principal:{...principal,studentId:"fixture-b"}},{membership:{...membership,id:"period-b"}},{level:2}])assert.equal(authorizeLearning({...input,...patch}).ok,false);
 assert.equal(authorizeLearning({...input,grant:{...grant,startsAt:null}}).code,"POLICY_PENDING");
});
test("quiz selection is five unique items with no private fields before submit",()=>{
 const q=selectQuiz(bank,n=>n-1).questions;
 assert.equal(new Set(q.map(x=>x.id)).size,5);
 assert.deepEqual(Object.keys(quizQuestions(q)[0]).sort(),["choices","id","prompt"]);
 assert.equal(selectQuiz([...bank,bank[0]]).ok,false);
});
test("4/5 passes, 3/5 fails, explanations only after grading and extra answers rejected",()=>{
 const q=selectQuiz(bank,()=>0).questions,a=Object.fromEntries(q.map(x=>[x.id,0]));
 a[q[0].id]=1;const result=gradeQuiz(q,a);
 assert.equal(result.correctCount,4);assert.equal(result.passed,true);assert.equal(result.review[0].explanation,"Explanation");
 a[q[1].id]=1;assert.equal(gradeQuiz(q,a).passed,false);
 assert.equal(gradeQuiz(q,{...a,extra:0}).ok,false);
 assert.equal(gradeQuiz(q,{}).ok,false);
});
test("checkpoint is scoped to student, resource and version and never regresses",()=>{
 const record={studentId:"fixture-a",resourceId:"robot-1",position:7,version:"v1"};
 const change={resourceId:"robot-1",position:3,maxPosition:10,expectedVersion:"v1"};
 assert.equal(checkpoint(access,record,change).position,7);
 assert.equal(checkpoint(access,record,{...change,expectedVersion:"v0"}).code,"CONFLICT");
 assert.equal(checkpoint(access,{...record,studentId:"fixture-b"},change).ok,false);
 assert.equal(checkpoint(access,record,{...change,position:11}).ok,false);
});
test("Final Build selects only registered variant and uses authoritative 15 minute deadline",()=>{
 assert.equal(beginFinalBuild({access,variants,level:1,now,attemptId:"a"}).code,"PREREQUISITES_REQUIRED");
 assert.equal(beginFinalBuild({access,variants,level:2,now,attemptId:"a",prerequisitesVerified:true}).code,"FORBIDDEN");
 const a=begin();assert.equal(a.variantId,"robot-2");assert.equal(a.deadlineAt,now+FINAL_BUILD_MS);
 assert.equal(beginFinalBuild({access,variants:[{...variants[0],registered:false}],level:1,now,attemptId:"a",prerequisitesVerified:true}).ok,false);
 assert.equal(submit(a,now+FINAL_BUILD_MS+1).code,"TIME_EXPIRED");
 assert.equal(submit({...a,deadlineAt:a.deadlineAt+1}).code,"TIME_EXPIRED");
 assert.equal(submit(a,now+FINAL_BUILD_MS).attempt.state,"awaiting-inspection");
});
test("student cannot approve, physical admin decision is mandatory and versioned",()=>{
 const a=submit().attempt;assert.equal(approve(a,"pass",principal).ok,false);
 assert.equal(approve(a,"pass",{...admin,canApproveFinalBuild:false}).ok,false);
 const passed=approve(a).attempt;assert.equal(passed.state,"passed");assert.equal(passed.decision.actorId,admin.actorId);
 assert.equal(approve(passed).code,"CONFLICT");
 assert.equal(approve(a,"fail").attempt.state,"failed");
});
test("required activity evidence and approved same-student Final Build gate level completion",()=>{
 const data={studentId:"fixture-a",level:1,requiredIds:["learn","build","quiz"],completed:["learn","build","quiz"].map(resourceId=>({studentId:"fixture-a",level:1,resourceId,verified:true})),attempts:[approve().attempt]};
 assert.equal(levelCompleted(data),true);
 assert.equal(levelCompleted({...data,attempts:[submit().attempt]}),false);
 assert.equal(levelCompleted({...data,attempts:[{...approve().attempt,studentId:"fixture-b"}]}),false);
 assert.equal(levelCompleted({...data,completed:data.completed.slice(1)}),false);
});
test("unapproved rewards disabled; repeated source has stable unique key across policy versions",()=>{
 const data={studentId:"fixture-a",sourceRef:"activity-1",awardKey:"completion"};
 assert.equal(awardIntent(data).code,"POLICY_PENDING");
 const a=awardIntent({...data,policy:{status:"approved",version:"fixture-1",points:{completion:3}}});
 const b=awardIntent({...data,policy:{status:"approved",version:"fixture-2",points:{completion:5}}});
 assert.equal(a.event.idempotencyKey,b.event.idempotencyKey);
 assert.notEqual(a.event.idempotencyKey,awardIntent({...data,studentId:"fixture-b",policy:{status:"approved",version:"fixture-1",points:{completion:3}}}).event.idempotencyKey);
});
