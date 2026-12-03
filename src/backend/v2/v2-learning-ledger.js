// V2.1 learning ledger. Server only; no route, storage or competing grant lifecycle.
// authority.run(actor, operation, callback, selector) MUST resolve fresh principal/permissions,
// membership, attendance, device, grant, content and server time, then atomically
// commit the returned ledger with the same authority fence. No separate precheck/CAS.
// For reads it must also fence the returned projection. Unknown commit => reconcile.
// Selector is an untrusted locator only, never a principal or permission. For admin
// decisions resolve the target attempt via a verified unique index, then recheck its
// owning ledger within the same fence. Resolve evidence by evidenceId server-side.
// Authority must block unresolved command effects until a durable receipt is found.
// Supply the immutable curriculum assigned to this student, not a mutable latest pointer.
// Catalog and ledger are private immutable snapshots; never pass raw context to client.
import {selectQuiz,quizQuestions,gradeQuiz,FINAL_BUILD_MS} from "./v2-learning-rules.js";
import {randomUUID,randomInt} from "crypto";
import {safeWixReference} from "./v2-wix-document-policy.js";
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=code=>({ok:false,code});
const ok=value=>({ok:true,value});
const token=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const level=x=>Number.isInteger(x)&&x>=1&&x<=6;
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const keys={"learning/checkpoint":["resourceId","position"],"quiz/begin":["activityId"],"quiz/submit":["attemptId","answers"],"final-build/begin":["level"],"final-build/submit":["attemptId"],"admin/final-build/decide":["attemptId","decision","reason"]};
const withDiagram=(q,original)=>["large-to-small","small-to-large"].includes(original?.diagram)?{...q,diagram:original.diagram}:q;
const safeQuestions=questions=>quizQuestions(questions).map((q,i)=>withDiagram(q,questions[i]));
const safeQuiz=a=>({id:a.id,activityId:a.activityId,level:a.level,version:a.version,state:a.state,...(a.state==="started"?{questions:safeQuestions(a.questions),...(a.draftAnswers?{answers:clone(a.draftAnswers)}:{})}:{result:clone(a.result)})});
const legacyReference=v=>v&&typeof v.title==="string"&&/^\/api\/dev\/j5\/pdf\/pdf-\d{4}$/.test(v.reference?.url)&&Number.isInteger(v.reference.page)&&v.reference.page>0&&v.reference.crop?{title:v.title,reference:{url:v.reference.url,page:v.reference.page,crop:{...v.reference.crop},sourceLimited:v.reference.sourceLimited===true}}:{};
const safeReference=v=>{const ref=safeWixReference(v?.reference);return ref&&typeof v.title==="string"?{title:v.title,reference:ref}:legacyReference(v);};
const safeBuild=a=>({id:a.id,level:a.level,variantId:a.variantId,version:a.version,state:a.state,startedAt:a.startedAt,deadlineAt:a.deadlineAt,submittedAt:a.submittedAt??null,...(a.state==="started"?safeReference(a):{})});
export function createLearningLedger(studentId,version){
 if(!token(studentId)||!token(version)||version==="absent")throw Error("INVALID_LEDGER");
 return {studentId,version,progress:[],quizzes:[],builds:[],completedLevels:[],commands:[],audit:[]};
}
// The assigned curriculum is an approved, immutable requirement snapshot per level.
// Require all three modes and exact activity IDs; do not infer missing requirements.
function requirements(catalog,l){
 const c=catalog?.levels?.find(x=>x.level===l);
 if(!c||c.approved!==true||!token(c.version)||!Array.isArray(c.activities)||!c.activities.length||c.activities.some(x=>!token(x.id)||!["learning","building","quiz"].includes(x.mode))||new Set(c.activities.map(x=>x.id)).size!==c.activities.length||!["learning","building","quiz"].every(m=>c.activities.some(x=>x.mode===m)))return null;
 return c;
}
function done(s,c,l){
 return c.activities.every(a=>s.progress.some(p=>p.activityId===a.id&&p.level===l&&p.contentVersion===c.version&&p.completed===true));
}
function current(s){
 let l=1;while(l<6&&s.completedLevels.some(x=>x.level===l))l++;return l;
}
function finishLevel(s,c,l,now){
 if(l!==current(s)||s.completedLevels.some(x=>x.level===l)||!done(s,c,l)||!s.builds.some(a=>a.level===l&&a.contentVersion===c.version&&a.state==="passed"&&token(a.approval?.actorId)))return;
 s.completedLevels.push({level:l,contentVersion:c.version,completedAt:now});
}
function mark(s,a,l,c,now,evidence,position=0){
 let p=s.progress.find(p=>p.level===l&&p.activityId===a.id&&p.contentVersion===c.version);
 if(!p){p={activityId:a.id,level:l,mode:a.mode,contentVersion:c.version,position:0,completed:false};s.progress.push(p);}
 p.position=Math.max(p.position,position);if(evidence&&!p.completed){p.completed=true;p.evidenceId=evidence;p.completedAt=now;}return p;
}
// Navigation hints are derived from the immutable assigned catalog and returned
// only by the active-grant read. They never authorize a route or PDF.
function navigation(s,cat,l,now,grantId){
 const route=a=>typeof a?.projectId==="string"&&/^[a-z0-9_-]{1,128}$/.test(a.projectId)?a.mode==="quiz"?"/quiz/"+a.projectId:"/practical/"+a.projectId+"?mode="+a.mode:null;
 const activities=(cat?.activities??[]).map(a=>{
  const p=s.progress.find(x=>x.level===l&&x.contentVersion===cat.version&&x.activityId===a.id);
  return {activityId:a.id,mode:a.mode,path:route(a),position:p?.position??0,completed:p?.completed===true};
 });
 const finalPath="/practical/level-"+l+"/final-build";
 const complete=s.completedLevels.some(x=>x.level===l);
 const ready=!!cat&&!complete&&done(s,cat,l);
 const active=s.builds.some(a=>a.level===l&&a.contentVersion===cat?.version&&(a.state==="awaiting-inspection"||a.grantId===grantId&&a.state==="started"&&now<=a.deadlineAt));
 const pendingQuiz=s.quizzes.find(a=>a.level===l&&a.contentVersion===cat?.version&&a.state==="started");
 const pendingPath=activities.find(a=>a.activityId===pendingQuiz?.activityId)?.path;
 const next=activities.find(a=>!a.completed&&a.path)?.path;
 return {activities,finalBuildPath:ready?finalPath:null,continuePath:complete?null:active?finalPath:pendingPath??next??(ready?finalPath:null)};
}
function projection(s,catalog){
 const unlocked=current(s);
 return {currentLevel:unlocked,levels:Array.from({length:6},(_,i)=>{const l=i+1,c=requirements(catalog,l),completed=s.completedLevels.find(x=>x.level===l);return {level:l,title:c?.title??"Level "+l,status:completed?"complete":l<=unlocked?"unlocked":"locked",completed:c?c.activities.filter(a=>s.progress.some(p=>p.level===l&&p.contentVersion===c.version&&p.activityId===a.id&&p.completed)).length:0,required:c?.activities.length??0};}),resume:s.progress.filter(p=>!p.completed).map(({activityId,level,position})=>({activityId,level,position})),quizHistory:s.quizzes.filter(a=>a.state==="submitted").map(a=>({attemptId:a.id,activityId:a.activityId,level:a.level,score:a.result.correctCount,passed:a.result.passed,submittedAt:a.submittedAt})),buildHistory:s.builds.map(a=>({level:a.level,variantId:a.variantId,state:a.state,submittedAt:a.submittedAt??null})),completedRobots:s.builds.filter(a=>a.state==="passed").map(a=>({level:a.level,variantId:a.variantId})).filter((a,i,all)=>all.findIndex(b=>b.level===a.level&&b.variantId===a.variantId)===i),achievements:[],progress:s.progress.map(({activityId,level,mode,contentVersion,position,completed})=>({activityId,level,mode,contentVersion,position,completed})),milestones:s.completedLevels.map(({level,contentVersion,completedAt})=>({level,contentVersion,completedAt}))};
}
export function createLearningService({authority,boundary,isCommand,principalScope,newId=randomUUID,pick=randomInt,draftCheckpointApproved=false}){
 if(typeof authority?.run!=="function"||typeof boundary!=="function"||typeof isCommand!=="function"||typeof principalScope!=="function")throw Error("AUTHORITY_REQUIRED");
 const access=c=>boundary({principal:c.principal,membership:c.membership,grant:c.grant,deviceId:c.deviceId,now:c.now})==="active"&&token(c.grant.attendanceId)&&c.attendanceVerified===true&&token(c.membership.version);
 const validContext=c=>integer(c?.now)&&token(c?.ledger?.studentId)&&token(c.ledger.version)&&c.ledger.version!=="absent";
 const version=()=>{const v=newId();if(!token(v)||v==="absent")throw Error("INVALID_VERSION");return v;};
 async function run(actor,op,fn,selector=null){
  try{const out=await authority.run(actor,op,fn,selector);return out?.status==="committed"||out?.status==="read"?out.result:out?.status==="conflict"?fail("CONFLICT"):fail("RECONCILIATION_REQUIRED");}catch{return fail("UNAVAILABLE");}
 }
 async function command(actor,op,cmd){
  const fields=op==="quiz/checkpoint"&&draftCheckpointApproved===true?["attemptId","questionId","choice"]:Object.hasOwn(keys,op)?keys[op]:null;
  if(!fields||!isCommand(cmd)||!exact(cmd.input,fields))return fail(op==="quiz/checkpoint"?"POLICY_PENDING":"INVALID_INPUT");
  return run(actor,op,c=>{
   if(!validContext(c))return {result:fail("UNAVAILABLE")};
   const admin=op==="admin/final-build/decide",p=principalScope(c.principal,admin?"admin":"student"),s=clone(c.ledger),i=cmd.input;
   if(!p||(!admin&&(p.studentId!==s.studentId||!access(c)))||(admin&&c.canApproveFinalBuild!==true))return {result:fail("FORBIDDEN")};
   const fingerprint=stable([cmd.expectedVersion,i]),scope=admin?p.actorId:p.studentId;
   const prior=s.commands.find(x=>x.scope===scope&&x.role===p.role&&x.op===op&&x.requestId===cmd.requestId);
   if(prior)return {result:prior.fingerprint===fingerprint?clone(prior.result):fail("CONFLICT")};
   let result,a,l,cat,activity;
   if(op==="learning/checkpoint"||op==="quiz/begin"){
    const resource=op==="quiz/begin"?i.activityId:i.resourceId;
    l=current(s);cat=requirements(c.catalog,l);activity=cat?.activities.find(x=>x.id===resource);
    if(!activity)return {result:fail("CONTENT_UNAVAILABLE")};
    if(cmd.expectedVersion!==s.version)return {result:fail("CONFLICT")};
    if(op==="learning/checkpoint"){
     if(!["learning","building"].includes(activity.mode)||!integer(i.position)||!integer(activity.maxPosition)||i.position>activity.maxPosition)return {result:fail("INVALID_INPUT")};
     const row=mark(s,activity,l,cat,c.now,null,i.position);result=ok({position:row.position});
    }else{
     if(activity.mode!=="quiz")return {result:fail("INVALID_INPUT")};
     if(s.quizzes.some(x=>x.activityId===activity.id&&x.state==="started"))return {result:fail("CONFLICT")};
     const selected=selectQuiz(activity.questions,pick);if(!selected.ok)return {result:fail("CONTENT_UNAVAILABLE")};
     a={id:version(),version:version(),activityId:activity.id,level:l,contentVersion:cat.version,questions:selected.questions,state:"started",startedAt:c.now};s.quizzes.push(a);result=ok(safeQuiz(a));
    }
   }else if(op==="quiz/submit"||op==="quiz/checkpoint"){
    a=s.quizzes.find(x=>x.id===i.attemptId);if(!a||a.state!=="started"||a.version!==cmd.expectedVersion||a.level!==current(s))return {result:fail("CONFLICT")};
    cat=requirements(c.catalog,a.level);activity=cat?.activities.find(x=>x.id===a.activityId&&x.mode==="quiz");
    if(!activity||cat.version!==a.contentVersion)return {result:fail("CONTENT_UNAVAILABLE")};
    if(op==="quiz/checkpoint"){
     if(!token(i.questionId)||!a.questions.some(q=>q.id===i.questionId)||!Number.isInteger(i.choice)||i.choice<0||i.choice>3)return {result:fail("INVALID_INPUT")};
     a.draftAnswers={...a.draftAnswers,[i.questionId]:i.choice};a.version=version();result=ok(safeQuiz(a));
    }else{
    const grade=gradeQuiz(a.questions,i.answers);if(!grade.ok)return {result:fail("INVALID_INPUT")};
    grade.review=grade.review.map((q,i)=>({...withDiagram(q,a.questions[i]),...(Number.isSafeInteger(a.questions[i].learningSlide)&&a.questions[i].learningSlide>0?{learningSlide:a.questions[i].learningSlide}:{})}));
    Object.assign(a,{state:"submitted",result:grade,submittedAt:c.now,version:version()});if(grade.passed)mark(s,activity,a.level,cat,c.now,a.id);
    result=ok(safeQuiz(a));
    }
   }else if(op==="final-build/begin"){
    l=i.level;cat=requirements(c.catalog,l);
    if(!level(l)||l!==current(s)||!cat||!done(s,cat,l))return {result:fail("LEVEL_LOCKED")};
    if(cmd.expectedVersion!==s.version||s.builds.some(x=>x.level===l&&((x.state==="started"&&c.now<=x.deadlineAt)||x.state==="awaiting-inspection")))return {result:fail("CONFLICT")};
    if(Math.min(c.grant.endsAt,c.membership.endAtExclusive)-c.now<FINAL_BUILD_MS)return {result:fail("POLICY_PENDING")};
    const pool=cat.variants;if(!Array.isArray(pool)||!pool.length||pool.some(v=>!token(v.id)||v.registered!==true)||new Set(pool.map(v=>v.id)).size!==pool.length)return {result:fail("CONTENT_UNAVAILABLE")};
    const n=pick(pool.length);if(!integer(n)||n>=pool.length)return {result:fail("UNAVAILABLE")};
    for(const old of s.builds.filter(x=>x.level===l&&x.state==="started")){old.state="expired";old.version=version();}
    a={id:version(),version:version(),level:l,contentVersion:cat.version,variantId:pool[n].id,...safeReference(pool[n]),grantId:c.grant.id,state:"started",startedAt:c.now,deadlineAt:c.now+FINAL_BUILD_MS};s.builds.push(a);result=ok(safeBuild(a));
   }else{
    a=s.builds.find(x=>x.id===i.attemptId);if(!a||a.version!==cmd.expectedVersion)return {result:fail("CONFLICT")};
    if(op==="final-build/submit"){
     if(a.state!=="started"||a.grantId!==c.grant.id||a.deadlineAt!==a.startedAt+FINAL_BUILD_MS||c.now<a.startedAt||c.now>a.deadlineAt)return {result:fail("CONFLICT")};
     Object.assign(a,{state:"awaiting-inspection",submittedAt:c.now,version:version()});
    }else{
     if(a.state!=="awaiting-inspection"||!["pass","fail"].includes(i.decision)||typeof i.reason!=="string"||!i.reason.trim()||i.reason.length>500||!integer(a.submittedAt)||a.submittedAt<a.startedAt||a.submittedAt>a.deadlineAt||c.now<a.submittedAt)return {result:fail("INVALID_INPUT")};
     cat=requirements(c.catalog,a.level);if(!cat||cat.version!==a.contentVersion)return {result:fail("CONTENT_UNAVAILABLE")};
     Object.assign(a,{state:i.decision==="pass"?"passed":"failed",approval:{actorId:p.actorId,reason:i.reason,at:c.now},version:version()});finishLevel(s,cat,a.level,c.now);
    }result=ok(safeBuild(a));
   }
   s.version=version();result.version=s.version;
   s.commands.push({scope,role:p.role,op,requestId:cmd.requestId,fingerprint,result:clone(result)});
   s.audit.push({id:randomUUID(),scope,role:p.role,op,requestId:cmd.requestId,at:c.now,version:s.version});
   return {result,ledger:s};
  },op==="admin/final-build/decide"?{attemptId:cmd.input.attemptId}:null);
 }
 // Read-only receipt recovery through the same authenticated ledger authority.
 async function commandStatus(actor,op,requestId,expectedCommand){
  if(!token(requestId)||requestId==="absent"||!(Object.hasOwn(keys,op)&&op!=="admin/final-build/decide"||op==="quiz/checkpoint"))return {status:"unconfirmed"};
  const receipt=await run(actor,"history",c=>{
   const p=principalScope(c.principal,"student");
   if(!validContext(c)||p?.studentId!==c.ledger.studentId)return {result:fail("FORBIDDEN")};
   const matches=c.ledger.commands.filter(x=>x.scope===p.studentId&&x.role===p.role&&x.op===op&&x.requestId===requestId);
   const record=matches.length===1?matches[0]:null;
   const audits=c.ledger.audit.filter(x=>x.scope===p.studentId&&x.role===p.role&&x.op===op&&x.requestId===requestId);
   const audit=audits.length===1?audits[0]:null;
   if(expectedCommand!==undefined&&(!isCommand(expectedCommand)||expectedCommand.requestId!==requestId||record?.fingerprint!==stable([expectedCommand.expectedVersion,expectedCommand.input])))return {result:fail('CONFLICT')};
   if(record?.result?.ok!==true||!token(record.result.version)||!token(audit?.id)||audit.version!==record.result.version)return {result:fail("UNAVAILABLE")};
   return {result:ok({status:"committed",version:audit.version,auditRef:audit.id})};
  });
  return receipt?.ok===true?receipt.value:{status:"unconfirmed"};
 }
 // Called only by an authorized server evidence producer, never a browser command.
 async function recordVerifiedActivity(actor,evidenceId,expectedVersion){
  if(!token(evidenceId)||!token(expectedVersion))return fail("INVALID_INPUT");
  return run(actor,"internal/verified-activity",c=>{
   if(!validContext(c)||!access(c)||c.principal.studentId!==c.ledger.studentId)return {result:fail("FORBIDDEN")};
   const s=clone(c.ledger),e=c.verifiedEvidence,l=current(s),cat=requirements(c.catalog,l),a=cat?.activities.find(x=>x.id===e?.activityId);
   if(!e||e.id!==evidenceId||e.studentId!==s.studentId||e.level!==l||e.contentVersion!==cat?.version||e.verified!==true||!a||!["learning","building"].includes(a.mode)||e.mode!==a.mode)return {result:fail("FORBIDDEN")};
   if(s.progress.some(x=>x.level===l&&x.activityId===a.id&&x.contentVersion===cat.version&&x.completed))return {result:ok({completed:true})};
   if(s.version!==expectedVersion)return {result:fail("CONFLICT")};
   mark(s,a,l,cat,c.now,e.id);s.version=version();s.audit.push({op:"internal/verified-activity",evidenceId:e.id,at:c.now});return {result:ok({completed:true,version:s.version}),ledger:s};
  },{evidenceId});
 }
 async function history(actor){return run(actor,"history",c=>{const p=principalScope(c.principal,"student");return {result:validContext(c)&&p?.studentId===c.ledger.studentId?{...ok(projection(c.ledger,c.catalog)),version:c.ledger.version,serverNow:c.now}:fail("FORBIDDEN")};});}
 async function readDashboard(actor){
  return run(actor,"history",c=>{
   const p=principalScope(c.principal,"student"),s=c.ledger,student=c.student,catalog=c.catalog;
   if(!validContext(c)||p?.studentId!==s.studentId||student?.id!==s.studentId||typeof student.fullName!=="string"||!Array.isArray(catalog?.levels)||catalog.levels.length!==6)return {result:fail("FORBIDDEN")};
   const levelRows=Array.from({length:6},(_,index)=>{
    const n=index+1,assigned=catalog.levels.find(x=>x.level===n),activities=assigned?.activities??[];
    if(!assigned||assigned.approved!==true||!token(assigned.version)||!Array.isArray(activities))return null;
    const ids=new Set(activities.map(x=>x.id));
    const progress=s.progress.filter(x=>x.level===n&&x.contentVersion===assigned.version&&ids.has(x.activityId)&&x.completed===true);
    const learningCompleted=progress.filter(x=>x.mode==="learning").length;
    const buildingCompleted=progress.filter(x=>x.mode==="building").length;
    const quizActivities=activities.filter(x=>x.mode==="quiz");
    const quizPassed=s.quizzes.some(q=>q.level===n&&q.contentVersion===assigned.version&&quizActivities.some(a=>a.id===q.activityId)&&q.state==="submitted"&&q.result?.passed===true);
    const completed=s.completedLevels.some(x=>x.level===n&&x.contentVersion===assigned.version);
    const status=completed?"Completed":n>current(s)?"Locked":progress.length?"In progress":"Unlocked";
    return {level:n,status,learningCompleted,buildingCompleted,quizPassed,challengePassed:null};
   });
   if(levelRows.some(x=>x===null))return {result:fail("CONTENT_UNAVAILABLE")};
   const recentQuizzes=s.quizzes.filter(q=>q.state==="submitted"&&q.result&&token(q.activityId)&&Number.isInteger(q.level)&&q.level>=1&&q.level<=6&&Number.isSafeInteger(q.submittedAt)&&q.submittedAt>0)
    .sort((a,b)=>b.submittedAt-a.submittedAt).slice(0,50).map(q=>{
     const activity=catalog.levels.find(x=>x.level===q.level)?.activities.find(x=>x.id===q.activityId);
     return {projectId:typeof activity?.projectId==="string"?activity.projectId:q.activityId,level:q.level,passed:q.result.passed===true,submittedAt:new Date(q.submittedAt).toISOString(),scorePercent:Number.isFinite(q.result.scorePercent)?q.result.scorePercent:q.result.correctCount*20};
    });
   const recentFinalBuilds=s.builds.filter(a=>Number.isInteger(a.level)&&a.level>=1&&a.level<=6&&token(a.variantId)&&Number.isSafeInteger(a.startedAt)&&a.startedAt>0&&Number.isSafeInteger(a.deadlineAt)&&a.deadlineAt>=a.startedAt)
    .sort((a,b)=>(b.submittedAt??b.startedAt)-(a.submittedAt??a.startedAt)).slice(0,50)
    .map(a=>({level:a.level,variantId:a.variantId,state:a.state,startedAt:new Date(a.startedAt).toISOString(),deadlineAt:new Date(a.deadlineAt).toISOString(),submittedAt:Number.isSafeInteger(a.submittedAt)?new Date(a.submittedAt).toISOString():null,passed:a.state==="passed"}));
   const enrolledAt=typeof student.enrolledAt==="string"&&Number.isFinite(Date.parse(student.enrolledAt))?student.enrolledAt:null;
   const studentCode=typeof student.studentCode==="string"&&token(student.studentCode)?student.studentCode:null;
   const curriculumVersion=token(catalog.version)?catalog.version:null;
   const curriculumAssignment={levels:Array.from({length:6},(_,index)=>catalog.levels.find(x=>x.level===index+1)).map(x=>({level:x.level,version:x.version,activities:x.activities.map(a=>({id:a.id,mode:a.mode,...(token(a.projectId)?{projectId:a.projectId}:{})}))}))};
   const value={
    studentId:s.studentId,serverNow:c.now,
    profile:{studentCode,displayName:student.fullName,accountStatus:"active",enrolledAt,progressVersion:s.version},
    curriculumVersion,curriculumAssignment,capabilities:{challenges:"unavailable",achievements:"unavailable"},
    levels:levelRows,
    totals:{learningCompleted:s.progress.filter(x=>x.mode==="learning"&&x.completed===true).length,buildingCompleted:s.progress.filter(x=>x.mode==="building"&&x.completed===true).length,quizAttempts:s.quizzes.filter(x=>x.state==="submitted").length,finalBuildAttempts:s.builds.length,buildChallenges:0,achievements:0},
    achievements:[],hasMoreAchievements:false,recentQuizzes,recentFinalBuilds,recentChallenges:[],
    membership:c.membership?{id:c.membership.id,status:c.membership.status,startAt:c.membership.startAt,endAtExclusive:c.membership.endAtExclusive,version:c.membership.version}:null,
    grantStatus:c.grant?"active":c.membership?"policy-pending":"none"
   };
   return {result:{...ok(value),version:s.version,serverNow:c.now}};
  });
 }
 async function quizReview(actor,attemptId){if(!token(attemptId))return fail("INVALID_INPUT");return run(actor,"history",c=>{const p=principalScope(c.principal,"student");if(!validContext(c)||p?.studentId!==c.ledger.studentId)return {result:fail("FORBIDDEN")};const a=c.ledger.quizzes.find(x=>x.id===attemptId&&x.state==="submitted");return {result:a?{...ok(safeQuiz(a)),version:c.ledger.version,serverNow:c.now}:fail("CONTENT_UNAVAILABLE")};});}
 async function resume(actor,requestedLevel){return run(actor,"resume",c=>{const p=principalScope(c.principal,"student");if(!validContext(c)||p?.studentId!==c.ledger.studentId||!access(c))return {result:fail("FORBIDDEN")};const s=c.ledger,l=current(s),cat=requirements(c.catalog,l);if(requestedLevel!==undefined&&requestedLevel!==l)return {result:fail("LEVEL_LOCKED")};return {result:{version:s.version,serverNow:c.now,...ok({level:l,currentLevel:l,version:s.version,serverNow:c.now,endsAt:Math.min(c.grant.endsAt,c.membership.endAtExclusive),navigation:navigation(s,cat,l,c.now,c.grant.id),quizzes:s.quizzes.filter(a=>a.state==="started"&&a.level===l&&a.contentVersion===cat?.version).map(safeQuiz),builds:s.builds.filter(a=>a.level===l&&a.contentVersion===cat?.version&&(a.state==="awaiting-inspection"||a.grantId===c.grant.id&&a.state==="started"&&c.now<=a.deadlineAt)).map(safeBuild)})}};});}
 // Existing course route and PDF transport consume this decision, never a browser clock.
 async function authorizeCourse(actor,resource,resolveResource){
  return run(actor,"course/read",c=>{
   const p=principalScope(c.principal,"student");
   if(!validContext(c)||p?.studentId!==c.ledger.studentId||!access(c))return {result:fail("FORBIDDEN")};
   const route=resolveResource(resource);
   if(!route||!level(route.level)||route.level>current(c.ledger))return {result:fail("LEVEL_LOCKED")};
   const cat=requirements(c.catalog,route.level);
   if(!cat)return {result:fail("CONTENT_UNAVAILABLE")};
   return {result:{...ok({validUntil:Math.min(c.grant.endsAt,c.membership.endAtExclusive),serverNow:c.now}),version:c.ledger.version,serverNow:c.now}};
  });
 }
 return {command,commandStatus,recordVerifiedActivity,history,readDashboard,quizReview,resume,authorizeCourse};
}
