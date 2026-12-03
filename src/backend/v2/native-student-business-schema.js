// Native student operation schemas. No identity, clock, price, role or raw record from browser.
import {safeWixReference} from './v2-wix-document-policy.js';
import {isCommand} from './contracts.js';
export const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const time=x=>Number.isSafeInteger(x)&&x>=0;
const instant=time;
const level=x=>Number.isInteger(x)&&x>=1&&x<=6;
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=10000;
const rows=(x,check)=>Array.isArray(x)&&x.length<=2048&&x.every(check);
const modes=['learning','building','quiz'];
const path=x=>x===null||typeof x==='string'&&(/^\/(?:projects|quiz)\/[a-z0-9_-]{1,128}$/.test(x)||/^\/practical\/[a-z0-9_-]{1,128}\?mode=(?:learning|building)$/.test(x)||/^\/practical\/level-[1-6]\/final-build$/.test(x));
const bookingKeys={'booking/create':'slotId','booking/cancel':'bookingId','booking/waitlist/join':'slotId','booking/waitlist/accept':'offerId','learning/start':'grantId'};
const academic=['learning/checkpoint','quiz/begin','quiz/submit','final-build/begin','final-build/submit'];
export const studentDomainCommand=op=>Object.hasOwn(bookingKeys,op)||academic.includes(op);
export const academicDomainCommand=op=>academic.includes(op);
const reads=['student/dashboard','booking/slots','learning/grant','learning/history','learning/resume','learning/quiz-review','commands/status'];
export const studentBusinessOperation=(method,op)=>method==='POST'?studentDomainCommand(op):method==='GET'&&reads.includes(op);
function validInput(op,i){
 if(Object.hasOwn(bookingKeys,op))return exact(i,[bookingKeys[op]])&&token(i[bookingKeys[op]]);
 if(op==='learning/checkpoint')return exact(i,['resourceId','position'])&&token(i.resourceId)&&time(i.position);
 if(op==='quiz/begin')return exact(i,['activityId'])&&token(i.activityId);
 if(op==='quiz/submit')return exact(i,['attemptId','answers'])&&token(i.attemptId)&&i.answers&&Object.getPrototypeOf(i.answers)===Object.prototype&&Object.keys(i.answers).length===5&&Object.entries(i.answers).every(([k,v])=>token(k)&&Number.isInteger(v)&&v>=0&&v<4);
 if(op==='final-build/begin')return exact(i,['level'])&&level(i.level);
 return op==='final-build/submit'&&exact(i,['attemptId'])&&token(i.attemptId);
}
export function nativeStudentBusinessInput(e){
 if(!studentBusinessOperation(e?.method,e.operation)||typeof e.sessionCookie!=='string'||!/^__Host-bsr-v2-student=[A-Za-z0-9_-]{43}$/.test(e.sessionCookie))return null;
 const actor=e.sessionCookie.slice('__Host-bsr-v2-student='.length);
 if(e.method==='POST'){
  const b=e.payload?.body;
  return isCommand(b)&&token(b.expectedVersion)&&b.requestId===e.requestId&&validInput(e.operation,b.input)?{actor,command:b}:null;
 }
 const q=e.payload?.query;
 if(e.operation==='commands/status')return exact(q,['operation','requestId'])&&studentDomainCommand(q.operation)&&token(q.requestId)?{actor,query:q}:null;
 if(e.operation==='learning/resume')return exact(q,['level'])&&/^[1-6]$/.test(q.level)?{actor,query:q}:null;
 if(e.operation==='learning/quiz-review')return exact(q,['attemptId'])&&token(q.attemptId)?{actor,query:q}:null;
 return exact(q,[])?{actor,query:q}:null;
}
const statusReceipt=(v,version)=>exact(v,['status','version','auditRef'])&&v.status==='committed'&&v.version===version&&token(v.auditRef);
const slot=v=>exact(v,['id','day','activity','startAt','endAt','capacity','remaining','settingsVersion','version'])&&token(v.id)&&token(v.version)&&token(v.settingsVersion)&&/^\d{4}-\d{2}-\d{2}$/.test(v.day)&&['robotics','drone'].includes(v.activity)&&time(v.startAt)&&v.endAt-v.startAt===3600000&&v.capacity===5&&time(v.remaining)&&v.remaining<=v.capacity;
const grant=(v,now)=>exact(v,['status','grant'])&&['active','authorized','membership-required','check-in-required','unavailable','expired','other-device','policy-pending'].includes(v.status)&&(['active','authorized'].includes(v.status)?exact(v.grant,['id','version','startsAt','endsAt'])&&token(v.grant.id)&&token(v.grant.version)&&time(v.grant.startsAt)&&time(v.grant.endsAt)&&v.grant.startsAt<=now&&v.grant.endsAt>now:v.grant===null);
const question=(q,graded)=>exact(q,['id','prompt','choices',...(graded?['selectedIndex','correctIndex','explanation']:[]),...(Object.hasOwn(q??{},'diagram')?['diagram']:[]),...(graded&&Object.hasOwn(q??{},'learningSlide')?['learningSlide']:[])])&&token(q.id)&&text(q.prompt)&&Array.isArray(q.choices)&&q.choices.length===4&&q.choices.every(text)&&(!Object.hasOwn(q,'diagram')||['large-to-small','small-to-large'].includes(q.diagram))&&(!graded||[q.selectedIndex,q.correctIndex].every(i=>Number.isInteger(i)&&i>=0&&i<4)&&text(q.explanation)&&(!Object.hasOwn(q,'learningSlide')||Number.isSafeInteger(q.learningSlide)&&q.learningSlide>0));
const quiz=(v,graded)=>exact(v,['id','activityId','level','version','state',...(graded?['result']:['questions',...(Object.hasOwn(v??{},'answers')?['answers']:[])])])&&token(v.id)&&token(v.activityId)&&level(v.level)&&token(v.version)&&v.state===(graded?'submitted':'started')&&(graded?exact(v.result,['ok','correctCount','passed','review'])&&v.result.ok===true&&Array.isArray(v.result.review)&&v.result.review.length===5&&v.result.review.every(q=>question(q,true))&&new Set(v.result.review.map(q=>q.id)).size===5&&v.result.correctCount===v.result.review.filter(q=>q.selectedIndex===q.correctIndex).length&&v.result.passed===(v.result.correctCount>=4):Array.isArray(v.questions)&&v.questions.length===5&&v.questions.every(q=>question(q,false))&&new Set(v.questions.map(q=>q.id)).size===5&&(!Object.hasOwn(v,'answers')||v.answers&&Object.getPrototypeOf(v.answers)===Object.prototype&&Object.entries(v.answers).every(([k,n])=>v.questions.some(q=>q.id===k)&&Number.isInteger(n)&&n>=0&&n<4)));
const buildState=x=>['started','awaiting-inspection','passed','failed','expired'].includes(x);
const build=v=>exact(v,['id','level','variantId','version','state','startedAt','deadlineAt','submittedAt',...(Object.hasOwn(v??{},'reference')?['title','reference']:[])])&&token(v.id)&&level(v.level)&&token(v.variantId)&&token(v.version)&&buildState(v.state)&&time(v.startedAt)&&v.deadlineAt===v.startedAt+900000&&(v.submittedAt===null||time(v.submittedAt))&&(!Object.hasOwn(v,'reference')||v.state==='started'&&text(v.title)&&JSON.stringify(safeWixReference(v.reference))===JSON.stringify(v.reference));
const history=v=>exact(v,['currentLevel','levels','resume','quizHistory','buildHistory','completedRobots','achievements','progress','milestones'])&&level(v.currentLevel)&&Array.isArray(v.levels)&&v.levels.length===6&&v.levels.every((x,i)=>exact(x,['level','title','status','completed','required'])&&x.level===i+1&&text(x.title)&&['complete','unlocked','locked'].includes(x.status)&&time(x.completed)&&time(x.required)&&x.completed<=x.required)&&rows(v.resume,x=>exact(x,['activityId','level','position'])&&token(x.activityId)&&level(x.level)&&time(x.position))&&rows(v.quizHistory,x=>exact(x,['attemptId','activityId','level','score','passed','submittedAt'])&&token(x.attemptId)&&token(x.activityId)&&level(x.level)&&time(x.score)&&x.score<=5&&x.passed===(x.score>=4)&&time(x.submittedAt))&&rows(v.buildHistory,x=>exact(x,['level','variantId','state','submittedAt'])&&level(x.level)&&token(x.variantId)&&buildState(x.state)&&(x.submittedAt===null||time(x.submittedAt)))&&rows(v.completedRobots,x=>exact(x,['level','variantId'])&&level(x.level)&&token(x.variantId))&&Array.isArray(v.achievements)&&v.achievements.length===0&&rows(v.progress,x=>exact(x,['activityId','level','mode','contentVersion','position','completed'])&&token(x.activityId)&&level(x.level)&&modes.includes(x.mode)&&token(x.contentVersion)&&time(x.position)&&typeof x.completed==='boolean')&&rows(v.milestones,x=>exact(x,['level','contentVersion','completedAt'])&&level(x.level)&&token(x.contentVersion)&&time(x.completedAt));
const resume=(v,version,now)=>exact(v,['level','currentLevel','version','serverNow','endsAt','navigation','quizzes','builds'])&&level(v.level)&&v.level===v.currentLevel&&v.version===version&&v.serverNow===now&&time(v.endsAt)&&v.endsAt>now&&exact(v.navigation,['activities','finalBuildPath','continuePath'])&&rows(v.navigation.activities,x=>exact(x,['activityId','mode','path','position','completed'])&&token(x.activityId)&&modes.includes(x.mode)&&path(x.path)&&time(x.position)&&typeof x.completed==='boolean')&&path(v.navigation.finalBuildPath)&&path(v.navigation.continuePath)&&rows(v.quizzes,x=>quiz(x,false))&&rows(v.builds,build);
// The dashboard validator is ported verbatim from the existing P2.3 client.
export function validNativeDashboard(value,serverNow){
  const integer=n=>Number.isSafeInteger(n)&&n>=0, date=s=>typeof s==="string"&&Number.isFinite(Date.parse(s));
  const keysExact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
  if(!keysExact(value,["studentId","serverNow","profile","curriculumVersion","curriculumAssignment","capabilities","levels","totals","achievements","hasMoreAchievements","recentQuizzes","recentFinalBuilds","recentChallenges","grantStatus",...(Object.hasOwn(value??{},"membership")?["membership"]:[])])||!token(value.studentId)||value.serverNow!==serverNow||!(value.curriculumVersion===null||token(value.curriculumVersion))||typeof value.hasMoreAchievements!=="boolean"||!["none","authorized","active","expired","other-device","policy-pending"].includes(value.grantStatus))return false;
  if(Object.hasOwn(value,"membership")&&value.membership!==null){const m=value.membership;if(!keysExact(m,["id","status","startAt","endAtExclusive","version"])||!token(m.id)||m.status!=="active"||!instant(m.startAt)||!instant(m.endAtExclusive)||m.startAt>serverNow||m.endAtExclusive<=serverNow||!token(m.version))return false;}
  if(!keysExact(value.profile,["studentCode","displayName","accountStatus","enrolledAt","progressVersion"])||!(value.profile.studentCode===null||token(value.profile.studentCode))||typeof value.profile.displayName!=="string"||!value.profile.displayName.trim()||typeof value.profile.accountStatus!=="string"||!(value.profile.enrolledAt===null||date(value.profile.enrolledAt))||!token(value.profile.progressVersion))return false;
  if(!keysExact(value.curriculumAssignment,["levels"])||!Array.isArray(value.curriculumAssignment.levels)||value.curriculumAssignment.levels.length!==6||!value.curriculumAssignment.levels.every((x,i)=>keysExact(x,["level","version","activities"])&&x.level===i+1&&token(x.version)&&Array.isArray(x.activities)&&x.activities.length>0&&x.activities.every(a=>(keysExact(a,["id","mode"])||keysExact(a,["id","mode","projectId"]))&&token(a.id)&&["learning","building","quiz"].includes(a.mode)&&(!Object.hasOwn(a,"projectId")||token(a.projectId)))))return false;
  if(!keysExact(value.capabilities,["challenges","achievements"])||value.capabilities.challenges!=="unavailable"||value.capabilities.achievements!=="unavailable")return false;
  if(!Array.isArray(value.levels)||value.levels.length!==6||new Set(value.levels.map(x=>x?.level)).size!==6||!value.levels.every(x=>keysExact(x,["level","status","learningCompleted","buildingCompleted","quizPassed","challengePassed"])&&Number.isInteger(x.level)&&x.level>=1&&x.level<=6&&typeof x.status==="string"&&integer(x.learningCompleted)&&integer(x.buildingCompleted)&&typeof x.quizPassed==="boolean"&&(typeof x.challengePassed==="boolean"||x.challengePassed===null)))return false;
  if(!keysExact(value.totals,["learningCompleted","buildingCompleted","quizAttempts","finalBuildAttempts","buildChallenges","achievements"])||!Object.values(value.totals).every(integer))return false;
  if(!Array.isArray(value.achievements)||value.achievements.length>50||!value.achievements.every(x=>keysExact(x,["achievementId","level","awardedAt"])&&typeof x.achievementId==="string"&&integer(x.level)&&date(x.awardedAt)))return false;
  const attempt=x=>typeof x?.projectId==="string"&&integer(x.level)&&x.level>=1&&x.level<=6&&typeof x.passed==="boolean"&&date(x.submittedAt);
  if(!Array.isArray(value.recentQuizzes)||value.recentQuizzes.length>50||!value.recentQuizzes.every(x=>attempt(x)&&keysExact(x,["projectId","level","passed","submittedAt","scorePercent"])&&Number.isFinite(x.scorePercent)&&x.scorePercent>=0&&x.scorePercent<=100))return false;
  if(!Array.isArray(value.recentFinalBuilds)||value.recentFinalBuilds.length>50||!value.recentFinalBuilds.every(x=>keysExact(x,["level","variantId","state","startedAt","deadlineAt","submittedAt","passed"])&&integer(x.level)&&x.level>=1&&x.level<=6&&token(x.variantId)&&["started","awaiting-inspection","passed","failed","expired"].includes(x.state)&&date(x.startedAt)&&date(x.deadlineAt)&&(x.submittedAt===null||date(x.submittedAt))&&typeof x.passed==="boolean"))return false;
  if(!Array.isArray(value.recentChallenges)||value.recentChallenges.length>50||!value.recentChallenges.every(x=>attempt(x)&&keysExact(x,["projectId","level","passed","submittedAt","criteriaMet","elapsedSeconds","overtimeSeconds"])&&integer(x.criteriaMet)&&integer(x.elapsedSeconds)&&integer(x.overtimeSeconds)))return false;
  return true;
 }
export function validStudentBusinessResult(e,result,now){
 const v=result.value,version=result.version;
 if(!studentBusinessOperation(e.method,e.operation)||!token(version)||!time(now))return false;
 if(e.method==='POST'||e.operation==='commands/status')return statusReceipt(v,version);
 switch(e.operation){
  case 'booking/slots':return rows(v,x=>slot(x)&&x.version===version);
  case 'learning/grant':return grant(v,now);
  case 'student/dashboard':return validNativeDashboard(v,now);
  case 'learning/history':return history(v);
  case 'learning/resume':return resume(v,version,now)&&v.level===Number(e.payload.query.level);
  case 'learning/quiz-review':return quiz(v,true)&&v.id===e.payload.query.attemptId;
  default:return false;
 }
}
