import {dispatchAdminAttendance} from "../src/backend/m1/admin-attendance.js";
import {dispatchAdminClassroom} from "../src/backend/m1/admin-classroom.js";
import {createAuthCrypto} from "../src/backend/m1/parent-auth/secure-auth-transport.js";
import {initialMembershipEnd} from "../src/backend/m1/initial-membership.js";
import {test} from "node:test";import assert from "node:assert/strict";import {registerStudent} from "../src/backend/m1/student-registration.js";import {createNicknameIdentity as realNicknameIdentity} from "../src/backend/m1/student-nickname-auth.js";
import {dispatchAdminCheckins} from "../src/backend/m1/admin-checkins.js";
import {dispatchAdminLearning} from "../src/backend/m1/learning-session.js";
import {createSchedulingRepository} from "../src/backend/m1/booking/repository.js";
// Legacy academic persistence unit tests isolate admission; A7 integration below uses the real default.
const createNicknameIdentity=f=>realNicknameIdentity({...f,academicAdmission:async()=>({ok:true,status:"LEARNING_RUNNING"}),projectAdmission:async()=>({ok:true,status:"PROJECT_ACCESS_GRANTED"})});import {createStudentAuthCrypto} from "../src/backend/m1/student-auth/crypto.js";
const setup=()=>{const rows=new Map(),time={value:1700000000000},clock={now:()=>time.value},crypto=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),rate={reserve:async()=>true,reserveWithReceipt:async()=>({}),releaseSuccessful:async()=>{}};const db={get:async(c,id)=>rows.get(c+"/"+id)??null,insert:async(c,id,row)=>{const k=c+"/"+id;if(rows.has(k))return false;rows.set(k,row);return true;},replaceIfVersion:async(c,id,v,row)=>{const k=c+"/"+id;if(rows.get(k)?.stateVersion!==v)return false;rows.set(k,row);return true;}};const membershipCrypto=createAuthCrypto({VERCEL_ENV:"preview",PARENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});return {rows,time,clock,crypto,rate,db,membershipCrypto,membershipCryptoFor:async()=>membershipCrypto};};
function grantTestMembership(f){for(const [key,a] of f.rows){if(!key.startsWith("M1StudentAccounts/"))continue;const accountId=key.split("/")[1],c=f.membershipCrypto,studentId=a.studentId,parentId="qa-j2-"+"a".repeat(64),paymentId="test-"+studentId.slice(6),providerId=paymentId,reference="p5-"+studentId.slice(6,38),activatedAt=f.time.value;const put=(id,r)=>f.rows.set("SandboxBillingState/"+id,{environment:"sandbox-qa",stateVersion:c.newVersion(),stateJson:JSON.stringify(r)});put("p6-"+c.identityDigest("m1-p6-payment-binding",paymentId),{scope:"m1-p6-payment-binding",parentId,reference,providerId,paymentId,amountMinor:36000,currency:"MYR"});put("membership-m1-"+c.identityDigest("m1-initial-membership-v1",studentId),{scope:"m1-initial-membership-v1",environment:"sandbox",studentId,parentId,accountId,paymentId,providerId,reference,course:"robot",amountMinor:36000,currency:"MYR",status:"active",activatedAt,expiresAt:initialMembershipEnd(activatedAt)});}}
const registration=(nickname,pin)=>({action:"register",nickname,pin,confirmPin:pin});
const login=(nickname,pin)=>({action:"nickname-login",nickname,pin});
test("S1 account login is case insensitive, session confirmed and token not persisted",async()=>{const f=setup();assert.equal((await registerStudent({...f,input:registration("Student01","394827")})).http,201);const auth=createNicknameIdentity(f);const r=await auth.dispatch(login("student01","394827"));assert.equal(r.body.status,"VERIFIED");const t=r.body.studentToken;assert.match(t,/^[A-Za-z0-9_-]{43}$/);assert.equal(JSON.stringify([...f.rows]).includes(t),false);assert.equal((await auth.dispatch({action:"nickname-status"},t)).body.student.id,r.body.student.id);assert.equal((await auth.dispatch({action:"nickname-status"},"A".repeat(43))).body.status,"NOT_VERIFIED");f.time.value+=14400000;assert.equal((await auth.dispatch({action:"nickname-status"},t)).body.status,"NOT_VERIFIED");});
test("wrong PIN, unknown nickname, invalid inputs and exhausted limits fail",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});const auth=createNicknameIdentity(f);assert.deepEqual(await auth.dispatch(login("Student01","394828")),await auth.dispatch(login("unknown","394828")));assert.equal((await auth.dispatch({...login("Student01","394827"),studentId:"injected"})).http,400);f.rate.reserve=async()=>false;assert.equal((await auth.dispatch(login("Student01","394827"))).http,429);assert.equal([...f.rows.keys()].filter(k=>k.startsWith("M1StudentSessions/")).length,0);});
test("separate identities, account switch invalidates old session, explicit revoke invalidates current",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});await registerStudent({...f,input:registration("Student02","739482")});const auth=createNicknameIdentity(f);const a=(await auth.dispatch(login("Student01","394827"))).body,b=(await auth.dispatch(login("Student02","739482"),a.studentToken)).body;assert.notEqual(a.student.id,b.student.id);assert.equal((await auth.dispatch({action:"nickname-status"},a.studentToken)).body.status,"NOT_VERIFIED");assert.equal((await auth.dispatch({action:"nickname-status"},b.studentToken)).body.student.name,"Student02");assert.equal((await auth.dispatch({action:"nickname-logout"},b.studentToken)).body.status,"SIGNED_OUT");assert.equal((await auth.dispatch({action:"nickname-status"},b.studentToken)).body.status,"NOT_VERIFIED");});
test("failed session readback cannot authenticate",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});const get=f.db.get;f.db.get=async(c,id)=>c==="M1StudentSessions"?null:get(c,id);assert.equal((await createNicknameIdentity(f).dispatch(login("Student01","394827"))).http,503);});

test("S3 logout preserves account and progress, is idempotent and does not revoke another device",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("Student01","394827"))).body,b=(await auth.dispatch(login("Student01","394827"))).body;const progressKey="M1StudentProgress/m1-"+a.student.id+"-robot";f.rows.set(progressKey,{studentId:a.student.id,completedLessonIds:["lesson1"]});const before=JSON.stringify([...f.rows].filter(([k])=>!k.startsWith("M1StudentSessions/")));assert.equal((await auth.dispatch({action:"nickname-logout"},a.studentToken)).body.status,"SIGNED_OUT");assert.equal((await auth.dispatch({action:"nickname-logout"},a.studentToken)).body.status,"SIGNED_OUT");assert.equal((await auth.dispatch({action:"nickname-status"},a.studentToken)).body.status,"NOT_VERIFIED");assert.equal((await auth.dispatch({action:"nickname-status"},b.studentToken)).body.status,"VERIFIED");assert.equal(JSON.stringify([...f.rows].filter(([k])=>!k.startsWith("M1StudentSessions/"))),before);});
test("S3 write uncertainty never reports a successful logout",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("Student01","394827"))).body;f.db.replaceIfVersion=async()=>false;assert.equal((await auth.dispatch({action:"nickname-logout"},a.studentToken)).http,503);});
test("S3 concurrent revocation during account lookup is not returned as verified",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("Student01","394827"))).body;const get=f.db.get;let once=true;f.db.get=async(c,id)=>{if(c==="M1StudentAccounts"&&once){once=false;await auth.revoke(a.studentToken);}return get(c,id);};assert.equal((await auth.dispatch({action:"nickname-status"},a.studentToken)).body.status,"NOT_VERIFIED");});

import {catalog} from "../src/backend/m1/student-progress-catalog.js";
test("S4 nickname dashboard is read only, scoped to authenticated student and rejects revoked sessions",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});await registerStudent({...f,input:registration("Student02","739482")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("Student01","394827"))).body,b=(await auth.dispatch(login("Student02","739482"))).body;f.rows.set("M1StudentProgress/m1-"+a.student.id+"-robot",{studentId:a.student.id,course:"robot",schemaVersion:1,stateVersion:"a".repeat(32),completedLessonIds:[catalog.learning[0]],completedProjectIds:[],currentLessonId:catalog.learning[0],quizResults:[],lastActivityAt:100});const before=JSON.stringify([...f.rows]);const input={action:"nickname-progress-read"};const ar=await auth.dispatch(input,a.studentToken),br=await auth.dispatch(input,b.studentToken);assert.equal(ar.http,200);assert.equal(ar.body.student.name,"Student01");assert.deepEqual(ar.body.courses[0].completedLessonIds,[catalog.learning[0]]);assert.equal(br.body.student.name,"Student02");assert.equal(br.body.courses[0].completionPercent,0);assert.equal(br.body.courses[1].available,false);assert.equal(JSON.stringify([...f.rows]),before);assert.equal((await auth.dispatch({...input,studentId:b.student.id},a.studentToken)).http,400);assert.equal((await auth.dispatch(input)).http,401);await auth.dispatch({action:"nickname-logout"},a.studentToken);assert.equal((await auth.dispatch(input,a.studentToken)).http,401);});

test("S5/S6: independent course records and durable lesson completion timestamps, no quiz or foreign account writes",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});await registerStudent({...f,input:registration("Student02","739482")});grantTestMembership(f);const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("Student01","394827"))).body,b=(await auth.dispatch(login("Student02","739482"))).body;assert.equal((await auth.dispatch({action:"nickname-course-select",course:"robot"},a.studentToken)).http,200);assert.equal((await auth.dispatch({action:"nickname-course-select",course:"drone"},a.studentToken)).http,400);const projectId=catalog.learning[0],cmd={action:"nickname-progress-save",course:"robot",event:{kind:"finish",projectId,mode:"learning"}};assert.equal((await auth.dispatch(cmd,a.studentToken)).http,200);const first=f.time.value;f.time.value+=1000;assert.equal((await auth.dispatch(cmd,a.studentToken)).http,200);const snap=(await auth.dispatch({action:"nickname-progress-read"},a.studentToken)).body;assert.deepEqual(snap.courses[0].completedLessonIds,[projectId]);assert.equal(snap.courses[0].completionTimes["learning:"+projectId],first);assert.deepEqual(snap.courses[1].completedLessonIds,[]);assert.equal((await auth.dispatch({action:"nickname-progress-read"},b.studentToken)).body.courses[0].completedLessonIds.length,0);assert.equal((await auth.dispatch({...cmd,course:"drone"},a.studentToken)).http,400);assert.equal((await auth.dispatch({...cmd,studentId:b.student.id},a.studentToken)).http,400);assert.equal((await auth.dispatch({...cmd,event:{kind:"quiz",projectId,attemptId:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",score:5}},a.studentToken)).http,400);await auth.dispatch({action:"nickname-logout"},a.studentToken);assert.equal((await auth.dispatch(cmd,a.studentToken)).http,401);});

test("S7 restores exact activity and mode after login on another session, preserves completion, rejects logged-out identity",async()=>{const f=setup();await registerStudent({...f,input:registration("Student01","394827")});grantTestMembership(f);const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("Student01","394827"))).body,projectId=catalog.learning[0],nextId=catalog.learning[1];const save=(token,id,kind)=>auth.dispatch({action:"nickname-progress-save",course:"robot",event:{kind,projectId:id,mode:"learning"}},token);assert.equal((await save(a.studentToken,projectId,"finish")).http,200);assert.equal((await save(a.studentToken,nextId,"visit")).http,200);await auth.dispatch({action:"nickname-logout"},a.studentToken);const b=(await auth.dispatch(login("Student01","394827"))).body;assert.notEqual(a.studentToken,b.studentToken);const snap=(await auth.dispatch({action:"nickname-progress-read"},b.studentToken)).body.courses[0];assert.deepEqual(snap.resumeActivity,{projectId:nextId,mode:"learning",kind:"visit"});assert.deepEqual(snap.completedLessonIds,[projectId]);assert.equal((await auth.dispatch({action:"nickname-progress-read"},a.studentToken)).http,401);});

import {getQuizBank} from "../src/backend/m1/quiz-bank-data.js";
test("S10 independent devices share durable Robotics progress, resume and graded quiz history; logout only revokes its own token",async()=>{
 const f=setup();await registerStudent({...f,input:registration("DeviceStudent","394827")});await registerStudent({...f,input:registration("OtherStudent","739482")});
 grantTestMembership(f);const deviceA=createNicknameIdentity(f),deviceB=createNicknameIdentity(f),other=createNicknameIdentity(f);
 const a=(await deviceA.dispatch(login("DeviceStudent","394827"))).body,b=(await deviceB.dispatch(login("devicestudent","394827"))).body,c=(await other.dispatch(login("OtherStudent","739482"))).body;
 assert.equal(a.student.id,b.student.id);assert.notEqual(a.studentToken,b.studentToken);assert.notEqual(a.student.id,c.student.id);
 const cmd=id=>({action:"nickname-progress-save",course:"robot",event:{kind:"finish",projectId:id,mode:"learning"}}),read={action:"nickname-progress-read"};
 const [first,second]=catalog.learning.slice(0,2);
 assert.equal((await deviceA.dispatch(cmd(first),a.studentToken)).http,200);
 assert.deepEqual((await deviceB.dispatch(read,b.studentToken)).body.courses[0].completedLessonIds,[first]);
 f.time.value+=1000;
 assert.equal((await deviceB.dispatch(cmd(second),b.studentToken)).http,200);
 const projectId="funny-cat",attemptId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
 const start=await deviceA.dispatch({action:"nickname-quiz-start",projectId,attemptId},a.studentToken);
 assert.equal(start.http,200);
 const bank=getQuizBank(projectId),answers=Object.fromEntries(start.body.questions.map(q=>[q.id,bank.questions.find(x=>x.id===q.id).correctIndex]));
 const submit={action:"nickname-quiz-submit",projectId,attemptId,answers};
 assert.equal((await other.dispatch(submit,c.studentToken)).http,404);
 assert.equal((await deviceB.dispatch(submit,b.studentToken)).body.result.correctCount,5);
 const view=(await deviceA.dispatch(read,a.studentToken)).body.courses[0];
 assert.deepEqual(view.completedLessonIds,[first,second]);assert.equal(view.resumeActivity.projectId,second);assert.equal(view.completionTimes["learning:"+first],1700000000000);assert.equal(view.quizResults.length,1);assert.equal(view.quizResults[0].verification,"server-verified");
 assert.equal((await other.dispatch(read,c.studentToken)).body.courses[0].quizResults.length,0);
 assert.equal((await deviceA.dispatch({action:"nickname-logout"},a.studentToken)).http,200);
 assert.equal((await deviceA.dispatch(read,a.studentToken)).http,401);
 assert.deepEqual((await deviceB.dispatch(read,b.studentToken)).body.courses[0],view);
 f.time.value+=14400000;assert.equal((await deviceB.dispatch(read,b.studentToken)).http,401);
 const restarted=createNicknameIdentity(f),fresh=(await restarted.dispatch(login("DeviceStudent","394827"))).body;
 assert.deepEqual((await restarted.dispatch(read,fresh.studentToken)).body.courses[0],view);
});
test("S10 simultaneous completions on two sessions preserve both activities through conditional writes",async()=>{
 const f=setup();await registerStudent({...f,input:registration("DeviceStudent","394827")});grantTestMembership(f);const x=createNicknameIdentity(f),y=createNicknameIdentity(f),a=(await x.dispatch(login("DeviceStudent","394827"))).body,b=(await y.dispatch(login("DeviceStudent","394827"))).body;
 const ids=catalog.learning.slice(0,2),cmd=id=>({action:"nickname-progress-save",course:"robot",event:{kind:"finish",projectId:id,mode:"learning"}});
 const results=await Promise.all([x.dispatch(cmd(ids[0]),a.studentToken),y.dispatch(cmd(ids[1]),b.studentToken)]);
 for(let i=0;i<2;i++){assert.ok([200,409].includes(results[i].http));if(results[i].http===409)assert.equal((await (i?y:x).dispatch(cmd(ids[i]),i?b.studentToken:a.studentToken)).http,200);}
 const r=await x.dispatch({action:"nickname-progress-read"},a.studentToken);assert.deepEqual([...r.body.courses[0].completedLessonIds].sort(),[...ids].sort());
});

import {createStudentRateLimit} from "../src/backend/m1/student-auth/rate-limit.js";
test("repeated successful logins do not consume failed PIN allowance",async()=>{const f=setup();await registerStudent({...f,input:registration("RateStudent","394827")});f.rate=createStudentRateLimit(f);const auth=createNicknameIdentity(f);for(let i=0;i<7;i++)assert.equal((await auth.dispatch(login("RateStudent","394827"))).http,200);for(let i=0;i<4;i++)assert.equal((await auth.dispatch(login("RateStudent","394828"))).http,401);assert.equal((await auth.dispatch(login("RateStudent","394827"))).http,200);assert.equal((await auth.dispatch(login("RateStudent","394828"))).http,401);assert.equal((await auth.dispatch(login("RateStudent","394827"))).http,429);f.time.value+=900000;assert.equal((await auth.dispatch(login("RateStudent","394827"))).http,200);});
test("successful reservation release is single-use and does not erase concurrent failures",async()=>{const f=setup(),rate=createStudentRateLimit(f);const receipt=await rate.reserveWithReceipt("payer","test",5,900000);assert.ok(receipt);assert.equal(await rate.reserve("payer","test",5,900000),true);await rate.releaseSuccessful({...receipt});await rate.releaseSuccessful(receipt);await rate.releaseSuccessful(receipt);for(let i=0;i<4;i++)assert.equal(await rate.reserve("payer","test",5,900000),true);assert.equal(await rate.reserve("payer","test",5,900000),false);});

// Real Wix REST responses include fresh object-valued system timestamps on each read.
test("Wix system metadata does not invalidate independently deserialized sessions or logout readback",async()=>{const f=setup();await registerStudent({...f,input:registration("MetadataStudent","394827")});const originalGet=f.db.get,originalReplace=f.db.replaceIfVersion;f.db.get=async(c,id)=>{const row=await originalGet(c,id);return row&&c==="M1StudentSessions"?{...row,_id:id,_createdDate:{$date:"2026-12-03T15:58:52.998Z"},_updatedDate:{$date:"2026-12-03T15:58:53.000Z"}}:row;};f.db.replaceIfVersion=async(c,id,v,row)=>{if(c==="M1StudentSessions")assert.equal(Object.keys(row).some(k=>k.startsWith("_")),false);return originalReplace(c,id,v,row);};const auth=createNicknameIdentity(f);const a=await auth.dispatch(login("MetadataStudent","394827"));assert.equal(a.http,200);const t=a.body.studentToken;assert.equal((await auth.dispatch({action:"nickname-status"},t)).body.status,"VERIFIED");assert.equal((await auth.dispatch({action:"nickname-logout"},t)).body.status,"SIGNED_OUT");assert.equal((await auth.dispatch({action:"nickname-status"},t)).body.status,"NOT_VERIFIED");});
test("metadata normalization still rejects changes to authoritative session fields",async()=>{const f=setup();await registerStudent({...f,input:registration("MetadataStudent","394827")});const auth=createNicknameIdentity(f),a=await auth.dispatch(login("MetadataStudent","394827"));assert.equal(a.http,200);const originalGet=f.db.get;let reads=0;f.db.get=async(c,id)=>{const row=await originalGet(c,id);return c==="M1StudentSessions"&&row&&++reads===2?{...row,revokedAt:f.time.value}:row;};assert.equal((await auth.dispatch({action:"nickname-status"},a.body.studentToken)).body.status,"NOT_VERIFIED");});

test("M5 unpaid or expired students cannot mutate learning but retain dashboard and login",async()=>{const f=setup();await registerStudent({...f,input:registration("MemberStudent","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("MemberStudent","394827"))).body;const cmds=[{action:"nickname-course-select",course:"robot"},{action:"nickname-progress-save",course:"robot",event:{kind:"finish",projectId:catalog.learning[0],mode:"learning"}},{action:"nickname-quiz-start",projectId:"funny-cat",attemptId:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"},{action:"nickname-quiz-submit",projectId:"funny-cat",attemptId:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",answers:{}}];for(const cmd of cmds.slice(0,3))assert.equal((await auth.dispatch(cmd,a.studentToken)).body.status,"MEMBERSHIP_REQUIRED");grantTestMembership(f);assert.equal((await auth.dispatch(cmds[0],a.studentToken)).http,200);assert.equal((await auth.dispatch(cmds[1],a.studentToken)).http,200);const started=await auth.dispatch(cmds[2],a.studentToken);assert.equal(started.http,200);const answers=Object.fromEntries(started.body.questions.map(q=>[q.id,0]));f.time.value=initialMembershipEnd(f.time.value);const fresh=(await auth.dispatch(login("MemberStudent","394827"))).body;for(const cmd of [...cmds.slice(0,3),{...cmds[3],answers}]){const result=await auth.dispatch(cmd,fresh.studentToken);assert.equal(result.http,403);assert.equal(result.body.status,"MEMBERSHIP_EXPIRED");}assert.equal((await auth.dispatch({action:"nickname-status"},fresh.studentToken)).body.status,"VERIFIED");assert.deepEqual((await auth.dispatch({action:"nickname-progress-read"},fresh.studentToken)).body.courses[0].completedLessonIds,[catalog.learning[0]]);assert.equal((await auth.dispatch({action:"nickname-membership-status"},fresh.studentToken)).body.membership.status,"expired");const binding=[...f.rows.keys()].find(k=>k.startsWith("SandboxBillingState/p6-"));f.rows.delete(binding);assert.equal((await auth.dispatch(cmds[0],fresh.studentToken)).body.status,"MEMBERSHIP_UNAVAILABLE");});

 test("A7 real admission: verified check-in automatically starts learning; staff end closes writes",async()=>{
 const f=setup();f.time.value=Date.parse("2026-12-04T10:10:00+08:00");await registerStudent({...f,input:registration("SessionStudent","394827")});grantTestMembership(f);
 const auth=realNicknameIdentity(f),a=(await auth.dispatch(login("SessionStudent","394827"))).body,studentId=a.student.id,parentId="qa-j2-"+"a".repeat(64),bookingId="booking-fixture-0001",revision="revision-fixture-001";
 f.rows.set("Children/"+studentId,{childId:studentId,parentId,accountStatus:"preview-test",stateVersion:"a".repeat(32)});
 const startAt=Date.parse("2026-12-04T10:00:00+08:00"),endAt=startAt+3600000,repo=createSchedulingRepository({db:f.db,clock:f.clock.now});
 const b={bookingId,revision,childId:studentId,parentId,day:"2026-12-04",activity:"robotics",startAt,endAt,bookingStatus:"booked",createdAt:startAt-1000,updatedAt:startAt-1000};
 assert.equal((await repo.compareAndSet(null,{scope:"combined-scheduling-preview-v1",bookings:[b],commands:[]})).status,"committed");
 const token=a.studentToken,cmd={action:"nickname-course-select",course:"robot"},staff={staffId:"staff-preview-owner",version:"v",permissions:["schedule:attendance"]},admin={...f,resolveStaff:async()=>staff};
 assert.equal((await auth.dispatch(cmd,token)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId,revision}})).status,"CHECKIN_REQUIRED");
 const issued=await dispatchAdminCheckins({...admin,input:{action:"issue-checkin",bookingId,revision}});assert.equal(issued.status,"ISSUED");
 assert.equal((await auth.dispatch({action:"nickname-checkin-redeem",bookingId,code:issued.code},token)).body.status,"CHECKED_IN");
 let current=(await repo.read()).state.bookings[0].revision;
 assert.equal((await auth.dispatch(cmd,token)).body.status,"PROGRESS_READY");
 assert.equal((await auth.dispatch({action:"nickname-learning-status"},token)).body.status,"LEARNING_RUNNING");
 const beforeStart=(await repo.read()).state.learning[0];assert.equal(beforeStart.startedAt,f.time.value);assert.equal(beforeStart.endsAt,endAt);
 assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId,revision:current}})).status,"LEARNING_ALREADY_AUTHORIZED");
 const starts=await Promise.all(Array.from({length:4},()=>auth.dispatch({action:"nickname-learning-start"},token)));
 assert.ok(starts.some(x=>x.body.status==="LEARNING_RUNNING"));
 for(const x of starts.filter(x=>x.body.status==="LEARNING_RUNNING"))assert.equal(x.body.endsAt,endAt);
 const running=await auth.dispatch({action:"nickname-learning-status"},token);assert.equal(running.body.status,"LEARNING_RUNNING");assert.equal(running.body.endsAt,endAt);
 const persisted=(await repo.read()).state.learning[0];assert.equal(persisted.startedAt,f.time.value);assert.equal(persisted.endsAt,endAt);assert.ok(persisted.endsAt-persisted.startedAt<=3600000);
 assert.equal((await auth.dispatch(cmd,token)).http,200);
 assert.equal((await auth.dispatch({action:"nickname-project-access",target:{kind:"level",level:2}},token)).body.status,"LEVEL_LOCKED");
 assert.equal((await auth.dispatch({action:"nickname-progress-save",course:"robot",event:{kind:"finish",mode:"building",projectId:"funny-cat"}},token)).body.status,"LEARNING_PREREQUISITE_REQUIRED");
 assert.equal((await auth.dispatch({action:"nickname-progress-save",course:"robot",event:{kind:"finish",mode:"learning",projectId:"level-2-axe-robot"}},token)).body.status,"LEVEL_LOCKED");
 assert.equal((await auth.dispatch({action:"nickname-progress-save",course:"robot",event:{kind:"finish",mode:"learning",projectId:"funny-cat"}},token)).http,200);
 assert.equal((await auth.dispatch({action:"nickname-project-access",target:{kind:"building",projectId:"funny-cat"}},token)).body.status,"PROJECT_ACCESS_GRANTED");
 f.time.value+=60000;assert.equal((await auth.dispatch({action:"nickname-learning-start"},token)).body.endsAt,endAt);assert.equal((await repo.read()).state.learning[0].startedAt,persisted.startedAt);
 const second=(await auth.dispatch(login("SessionStudent","394827"))).body.studentToken;
 assert.equal((await auth.dispatch(cmd,second)).body.status,"LEARNING_SESSION_REQUIRED");
 const replacement=await dispatchAdminCheckins({...admin,input:{action:"issue-checkin",bookingId,revision:current}});assert.equal(replacement.status,"ISSUED");
 assert.equal((await auth.dispatch({action:"nickname-checkin-redeem",bookingId,code:replacement.code},second)).body.status,"CHECKED_IN");
 current=(await repo.read()).state.bookings[0].revision;
 assert.equal((await auth.dispatch(cmd,second)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId,revision:current}})).status,"LEARNING_AUTHORIZED");
 assert.equal((await auth.dispatch({action:"nickname-learning-status"},second)).body.endsAt,endAt);
 assert.equal((await auth.dispatch(cmd,token)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await auth.dispatch(cmd,second)).http,200);
 assert.equal((await dispatchAdminLearning({...admin,input:{action:"end-learning",bookingId,revision:current}})).status,"LEARNING_ENDED");
 assert.equal((await auth.dispatch(cmd,second)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await auth.dispatch(cmd,token)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await auth.dispatch({action:"nickname-progress-read"},token)).http,200);
 });

import {adminPinRecovery,parentPinRecovery} from "../src/backend/m1/pin-recovery.js";
import {NOTICE_VERSION} from "../src/backend/m1/parent-auth/family-preview.js";
import {nicknameRecordId as recoveryAccountId} from "../src/backend/m1/student-registration.js";
test("A12 linked parent reset rotates credential version, revokes old sessions and preserves identity and progress",async()=>{
 const f=setup(),nickname="RecoverQA",accountId=recoveryAccountId(nickname),pin="394827",newPin="739482";await registerStudent({...f,input:registration(nickname,pin)});grantTestMembership(f);
 const a=f.rows.get("M1StudentAccounts/"+accountId),studentId=a.studentId,parentId="qa-j2-"+"a".repeat(64),consent={parentId,noticeVersion:NOTICE_VERSION,acceptedAt:new Date(f.time.value-1000).toISOString()};
 f.rows.set("Children/"+studentId,{childId:studentId,parentId,accountStatus:"preview-test",stateVersion:"child-version"});f.rows.set("Parents/"+parentId,{parentId,accountStatus:"preview-test",emailVerified:true,email:parentId+"@example.invalid"});f.rows.set("PrivacyConsents/"+parentId+"-consent",consent);
 const progressKey="M1StudentProgress/m1-"+studentId+"-robot",progress={fixture:"unchanged"};f.rows.set(progressKey,progress);const auth=realNicknameIdentity(f),old=(await auth.dispatch(login(nickname,pin))).body;
 const actor={staffId:"staff-reviewer-00001",version:"v",permissions:["accounts:recover"]},admin=(input,staff=actor)=>adminPinRecovery({...f,input,resolveStaff:async()=>staff}),approve={action:"pin-recovery-approve",accountId,reason:"Verified parent requested assistance"};
 const parent=(input,authority=async()=>parentId)=>parentPinRecovery({input,db:f.db,clock:f.clock,crypto:f.membershipCrypto,parentId,studentId,accountId,authority,studentCryptoFor:async()=>f.crypto});
 assert.equal((await admin(approve,{...actor,permissions:[]})).status,"ADMIN_ACCESS_REQUIRED");assert.equal((await parent({action:"parent-pin-recovery-status"})).body.recovery.status,"none");
 const approved=await admin(approve);assert.equal(approved.recovery.status,"approved");assert.equal((await admin(approve)).recovery.requestId,approved.recovery.requestId);
 const cmd={action:"parent-pin-recovery-reset",requestId:approved.recovery.requestId,pin:newPin,confirmPin:newPin};
 assert.equal((await parent(cmd,async()=>null)).http,401);assert.equal((await parent({...cmd,pin:"123456",confirmPin:"123456"})).body.status,"WEAK_PIN");
 assert.equal((await parent({...cmd,requestId:"0".repeat(32)})).body.status,"RECOVERY_NOT_APPROVED");
 f.time.value+=900000;assert.equal((await parent(cmd)).body.status,"RECOVERY_NOT_APPROVED");const renewed=await admin(approve);assert.notEqual(renewed.recovery.requestId,cmd.requestId);cmd.requestId=renewed.recovery.requestId;
 assert.equal((await parent(cmd)).body.status,"PIN_RESET");assert.equal((await parent(cmd)).body.status,"PIN_RESET");assert.equal((await parent({action:"parent-pin-recovery-status"})).body.recovery.status,"completed");assert.equal((await auth.dispatch({action:"nickname-status"},old.studentToken)).body.status,"NOT_VERIFIED");assert.equal((await auth.dispatch(login(nickname,pin))).body.status,"SIGN_IN_REFUSED");assert.equal((await auth.dispatch(login(nickname,newPin))).body.student.id,studentId);
 assert.deepEqual(f.rows.get(progressKey),progress);assert.equal(f.rows.get("M1StudentAccounts/"+accountId).registeredAt,a.registeredAt);assert.equal(JSON.stringify([...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/a12-"))).includes(newPin),false);
 const status=await admin({action:"pin-recovery-status",accountId});assert.equal(status.recovery.status,"completed");f.rows.delete("PrivacyConsents/"+parentId+"-consent");assert.equal((await admin(approve)).status,"FAMILY_LINK_REQUIRED");
});

 test("LA6 exact deadline closes course and progress writes without deleting saved work",async()=>{
 const f=setup();f.time.value=Date.parse("2026-12-04T10:10:00+08:00");await registerStudent({...f,input:registration("SessionStudent","394827")});grantTestMembership(f);
 const auth=realNicknameIdentity(f),a=(await auth.dispatch(login("SessionStudent","394827"))).body,studentId=a.student.id,parentId="qa-j2-"+"a".repeat(64),bookingId="booking-fixture-0001",revision="revision-fixture-001";
 f.rows.set("Children/"+studentId,{childId:studentId,parentId,accountStatus:"preview-test",stateVersion:"a".repeat(32)});
 const startAt=Date.parse("2026-12-04T10:00:00+08:00"),endAt=startAt+3600000,repo=createSchedulingRepository({db:f.db,clock:f.clock.now});
 const b={bookingId,revision,childId:studentId,parentId,day:"2026-12-04",activity:"robotics",startAt,endAt,bookingStatus:"booked",createdAt:startAt-1000,updatedAt:startAt-1000};
 assert.equal((await repo.compareAndSet(null,{scope:"combined-scheduling-preview-v1",bookings:[b],commands:[]})).status,"committed");
 const token=a.studentToken,cmd={action:"nickname-course-select",course:"robot"},staff={staffId:"staff-preview-owner",version:"v",permissions:["schedule:attendance"]},admin={...f,resolveStaff:async()=>staff};
 assert.equal((await auth.dispatch(cmd,token)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId,revision}})).status,"CHECKIN_REQUIRED");
 const issued=await dispatchAdminCheckins({...admin,input:{action:"issue-checkin",bookingId,revision}});assert.equal(issued.status,"ISSUED");
 assert.equal((await auth.dispatch({action:"nickname-checkin-redeem",bookingId,code:issued.code},token)).body.status,"CHECKED_IN");
 let current=(await repo.read()).state.bookings[0].revision;
 assert.equal((await auth.dispatch(cmd,token)).body.status,"PROGRESS_READY");
 assert.equal((await auth.dispatch({action:"nickname-learning-status"},token)).body.status,"LEARNING_RUNNING");
 const running=await auth.dispatch({action:"nickname-learning-start"},token);assert.equal(running.body.endsAt,endAt);
 assert.equal((await auth.dispatch(cmd,token)).http,200);
 const finish={action:"nickname-progress-save",course:"robot",event:{kind:"finish",mode:"learning",projectId:"funny-cat"}};
 assert.equal((await auth.dispatch(finish,token)).http,200);
 f.time.value=endAt-1;assert.equal((await auth.dispatch({action:"nickname-project-access",target:{kind:"level",level:1}},token)).http,200);
 f.time.value=endAt;
 for(const input of [cmd,finish,{action:"nickname-project-access",target:{kind:"level",level:1}}])assert.equal((await auth.dispatch(input,token)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await auth.dispatch({action:"nickname-learning-start"},token)).body.ok,false);
 const saved=await auth.dispatch({action:"nickname-progress-read"},token);assert.equal(saved.http,200);assert.ok(saved.body.courses[0].completedLessonIds.includes("funny-cat"));
 });

test("Direct student booking: PIN session creates, retries, moves and cancels only its own booking, without email OTP",async()=>{
 const f=setup();await registerStudent({...f,input:registration("BookingStudent","394827")});await registerStudent({...f,input:registration("OtherBooking","739482")});
 grantTestMembership(f);const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("BookingStudent","394827"))).body,b=(await auth.dispatch(login("OtherBooking","739482"))).body;
 for(const s of [a,b])f.rows.set("Children/"+s.student.id,{childId:s.student.id,parentId:"qa-j2-"+"a".repeat(64),accountStatus:"preview-test"});
 const day=new Date(f.time.value+86400000+28800000).toISOString().slice(0,10),cmd={action:"nickname-booking-create",day,hour:13,requestId:"direct-booking-00001"};
 assert.equal((await auth.dispatch(cmd)).http,401);
 assert.equal((await auth.dispatch({...cmd,studentId:b.student.id},a.studentToken)).http,400);
 const r=await auth.dispatch(cmd,a.studentToken);assert.equal(r.http,200);assert.deepEqual((await auth.dispatch(cmd,a.studentToken)).body,r.body);
 const repo=createSchedulingRepository({db:f.db,clock:f.clock.now}),booking=(await repo.read()).state.bookings.find(x=>x.bookingId===r.body.booking.bookingId);
 assert.equal(booking.childId,a.student.id);
 const move={action:"nickname-booking-reschedule",bookingId:booking.bookingId,revision:booking.revision,day,hour:14,requestId:"direct-reschedule-0001"};
 assert.equal((await auth.dispatch(move,b.studentToken)).http,409);
 const moved=await auth.dispatch(move,a.studentToken);assert.equal(moved.http,200);
 const next=(await repo.read()).state.bookings.find(x=>x.bookingId===moved.body.booking.bookingId);
 const cancel={action:"nickname-booking-cancel",bookingId:next.bookingId,revision:next.revision,requestId:"direct-cancel-000001"};
 assert.equal((await auth.dispatch(cancel,b.studentToken)).http,409);
 assert.equal((await auth.dispatch({action:"nickname-waitlist-view"},a.studentToken)).http,200);
 assert.equal((await auth.dispatch(cancel,a.studentToken)).body.booking.bookingStatus,"cancelled");
 await auth.dispatch({action:"nickname-logout"},a.studentToken);assert.equal((await auth.dispatch(cmd,a.studentToken)).http,401);
});

test("PF2 nickname progress reuses initial verified profile and rechecks full session after reads",async()=>{
 const f=setup();await registerStudent({...f,input:registration("SpeedStudent","394827")});
 const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("SpeedStudent","394827"))).body;
 const get=f.db.get,reads=[];f.db.get=async(c,id)=>{reads.push(c);return get(c,id);};
 const input={action:"nickname-progress-read"},r=await auth.dispatch(input,a.studentToken);
 assert.equal(r.http,200);assert.equal(r.body.student.name,"SpeedStudent");
 assert.equal(reads.filter(c=>c==="M1StudentSessions").length,4);
 assert.equal(reads.filter(c=>c==="M1StudentAccounts").length,4);
 assert.equal(reads.filter(c=>c==="M1StudentProgress").length,2);
 assert.equal(reads.length,10);
 let revoked=false;f.db.get=async(c,id)=>{if(c==="M1StudentProgress"&&!revoked){revoked=true;await auth.revoke(a.studentToken);}return get(c,id);};
 const denied=await auth.dispatch(input,a.studentToken);assert.equal(denied.http,401);assert.equal(denied.body.student,undefined);
});
test("PF2 profile change during progress read cannot return stale identity",async()=>{
 const f=setup();await registerStudent({...f,input:registration("SpeedStudent","394827")});
 const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("SpeedStudent","394827"))).body;
 const get=f.db.get;let changed=false;
 f.db.get=async(c,id)=>{if(c==="M1StudentProgress"&&!changed){changed=true;const k=[...f.rows.keys()].find(k=>k.startsWith("M1StudentAccounts/"));f.rows.set(k,{...f.rows.get(k),stateVersion:f.crypto.newVersion()});}return get(c,id);};
 const r=await auth.dispatch({action:"nickname-progress-read"},a.studentToken);assert.equal(r.http,401);assert.equal(r.body.student,undefined);
});

test("BI1 direct booking bounds ownership reads while preserving replay and live authorization",async()=>{
 const f=setup();await registerStudent({...f,input:registration("SpeedBooking","394827")});
 grantTestMembership(f);
 const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("SpeedBooking","394827"))).body;
 f.rows.set("Children/"+a.student.id,{childId:a.student.id,parentId:"qa-j2-"+"a".repeat(64),accountStatus:"preview-test"});
 const day=new Date(f.time.value+86400000+28800000).toISOString().slice(0,10),cmd={action:"nickname-booking-create",day,hour:13,requestId:"bi1-speed-booking-001"};
 const get=f.db.get,reads=[];
 f.db.get=async(c,id)=>{reads.push(c);return get(c,id);};
 const result=await auth.dispatch(cmd,a.studentToken);assert.equal(result.http,200);
 const count=reads.filter(c=>["M1StudentSessions","M1StudentAccounts","Children"].includes(c)).length;
 assert.ok(count<=53,"Unexpected booking ownership read count: "+count);
 assert.deepEqual((await auth.dispatch(cmd,a.studentToken)).body,result.body);
});
test("BI1 denies booking if session revoked or credential changed during child ownership check",async()=>{
 for(const change of ["revoke","credential"]){
  const f=setup();await registerStudent({...f,input:registration("RaceBooking","394827")});
  grantTestMembership(f);
  const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("RaceBooking","394827"))).body;
  f.rows.set("Children/"+a.student.id,{childId:a.student.id,parentId:"qa-j2-"+"a".repeat(64),accountStatus:"preview-test"});
  const get=f.db.get;let reads=0;
  f.db.get=async(c,id)=>{
   if(c==="Children"&&++reads===2){
    if(change==="revoke")await auth.revoke(a.studentToken);
    else {const k=[...f.rows.keys()].find(k=>k.startsWith("M1StudentAccounts/"));f.rows.set(k,{...f.rows.get(k),stateVersion:f.crypto.newVersion()});}
   }
   return get(c,id);
  };
  const day=new Date(f.time.value+86400000+28800000).toISOString().slice(0,10);
  const result=await auth.dispatch({action:"nickname-booking-create",day,hour:13,requestId:"bi1-race-booking-001"},a.studentToken);
  assert.equal(result.http,401);assert.equal((await createSchedulingRepository({db:f.db,clock:f.clock.now}).read()).state.bookings.length,0);
 }
});

test("PF7 combined dashboard is read-only, scoped to the live session and uses one authentication bracket",async()=>{
 const f=setup();await registerStudent({...f,input:registration("DashboardStudent","394827")});await registerStudent({...f,input:registration("DashboardOther","739482")});grantTestMembership(f);
 const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("DashboardStudent","394827"))).body,b=(await auth.dispatch(login("DashboardOther","739482"))).body;
 const input={action:"nickname-dashboard-read"},before=JSON.stringify([...f.rows]),get=f.db.get;let authReads=0;
 f.db.get=async(c,k)=>{if(c==="M1StudentAccounts"||c==="M1StudentSessions")authReads++;return get(c,k);};
 const r=await auth.dispatch(input,a.studentToken);assert.equal(r.http,200);assert.equal(r.body.status,"DASHBOARD_LOADED");assert.deepEqual(r.body.student,a.student);assert.equal(r.body.courses.length,2);assert.equal(r.body.membership.status,"active");assert.equal(r.body.membershipStatus,"ready");assert.equal(authReads,8);
 authReads=0;await auth.dispatch({action:"nickname-progress-read"},a.studentToken);await auth.dispatch({action:"nickname-membership-status"},a.studentToken);assert.equal(authReads,16);
 assert.equal((await auth.dispatch(input,b.studentToken)).body.student.id,b.student.id);assert.equal(JSON.stringify([...f.rows]),before);
 assert.equal((await auth.dispatch({...input,studentId:b.student.id},a.studentToken)).http,400);assert.equal((await auth.dispatch(input)).http,401);
});
test("PF7 membership failure does not hide valid progress or assert membership eligibility",async()=>{
 const f=setup();await registerStudent({...f,input:registration("DashboardStudent","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("DashboardStudent","394827"))).body;
 const get=f.db.get;f.db.get=async(c,k)=>{if(c==="SandboxBillingState")throw Error("unavailable");return get(c,k);};
 const r=await auth.dispatch({action:"nickname-dashboard-read"},a.studentToken);assert.equal(r.http,200);assert.equal(r.body.membership,null);assert.equal(r.body.membershipStatus,"unavailable");assert.equal(r.body.courses.length,2);
});
test("PF7 concurrent logout during combined reads returns no private data",async()=>{
 const f=setup();await registerStudent({...f,input:registration("DashboardStudent","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("DashboardStudent","394827"))).body;
 const get=f.db.get;let revoked=false;f.db.get=async(c,k)=>{if(c==="M1StudentProgress"&&!revoked){revoked=true;await auth.revoke(a.studentToken);}return get(c,k);};
 const r=await auth.dispatch({action:"nickname-dashboard-read"},a.studentToken);assert.equal(r.http,401);assert.deepEqual(r.body,{ok:false,status:"STUDENT_AUTH_REQUIRED"});
});
test("PF7 invalid progress fails closed even if membership is valid",async()=>{
 const f=setup();await registerStudent({...f,input:registration("DashboardStudent","394827")});grantTestMembership(f);const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("DashboardStudent","394827"))).body;
 f.rows.set("M1StudentProgress/m1-"+a.student.id+"-robot",{invalid:true});
 const r=await auth.dispatch({action:"nickname-dashboard-read"},a.studentToken);assert.equal(r.http,503);assert.deepEqual(r.body,{ok:false,status:"PROGRESS_UNAVAILABLE"});
});

test("PF7 academic summary matches all four independent projections with one evidence and authentication bracket",async()=>{
 const f=setup();await registerStudent({...f,input:registration("AcademicStudent","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("AcademicStudent","394827"))).body;
 const get=f.db.get,counts={auth:0,evidence:0};f.db.get=async(c,k)=>{if(c==="M1StudentAccounts"||c==="M1StudentSessions")counts.auth++;else counts.evidence++;return get(c,k);};
 const combined=await auth.dispatch({action:"nickname-academic-summary"},a.studentToken);
 assert.equal(combined.http,200);assert.equal(combined.body.status,"ACADEMIC_SUMMARY");assert.deepEqual(counts,{auth:8,evidence:6});
 counts.auth=0;counts.evidence=0;
 for(const [action,field] of [["xp","xp"],["badges","badges"],["performance","analytics"],["recommendations","recommendations"]]){
  const result=await auth.dispatch({action:"nickname-"+action},a.studentToken);assert.equal(result.http,200);assert.deepEqual(combined.body[field],result.body[field]);
 }
 assert.deepEqual(counts,{auth:32,evidence:24});
 assert.equal((await auth.dispatch({action:"nickname-academic-summary",studentId:a.student.id},a.studentToken)).http,400);
 assert.equal((await auth.dispatch({action:"nickname-academic-summary"})).http,401);
});
test("PF7 academic summary rejects logout during evidence reads without leaking projections",async()=>{
 const f=setup();await registerStudent({...f,input:registration("AcademicStudent","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("AcademicStudent","394827"))).body;
 const get=f.db.get;let revoked=false;f.db.get=async(c,k)=>{if(c==="M1StudentProgress"&&!revoked){revoked=true;await auth.revoke(a.studentToken);}return get(c,k);};
 const r=await auth.dispatch({action:"nickname-academic-summary"},a.studentToken);assert.equal(r.http,401);assert.deepEqual(r.body,{ok:false,status:"STUDENT_AUTH_REQUIRED"});
});
test("PF7 academic summary fails closed when evidence changes",async()=>{
 const f=setup();await registerStudent({...f,input:registration("AcademicStudent","394827")});const auth=createNicknameIdentity(f),a=(await auth.dispatch(login("AcademicStudent","394827"))).body;
 const get=f.db.get;let n=0;f.db.get=async(c,k)=>c==="M1StudentProgress"&&++n===2?{stateVersion:"changed"}:get(c,k);
 const r=await auth.dispatch({action:"nickname-academic-summary"},a.studentToken);assert.equal(r.http,503);assert.equal(r.body.ok,false);assert.equal(r.body.xp,undefined);
});

test("CI8 manual attendance and code check-in share the real learning authorization and timer gates",async()=>{
 for(const method of ["manual","code"]){
  const f=setup(),startAt=Date.parse("2026-12-04T10:00:00+08:00"),endAt=startAt+3600000;
  f.time.value=startAt+600000;
  await registerStudent({...f,input:registration("HybridStudent","394827")});grantTestMembership(f);
  const auth=realNicknameIdentity(f),a=(await auth.dispatch(login("HybridStudent","394827"))).body,token=a.studentToken;
  const studentId=a.student.id,parentId="qa-j2-"+"a".repeat(64),bookingId="booking-hybrid-0001",revision="revision-hybrid-001";
  f.rows.set("Children/"+studentId,{childId:studentId,parentId,accountStatus:"preview-test",stateVersion:"a".repeat(32)});
  const repo=createSchedulingRepository({db:f.db,clock:f.clock.now}),b={bookingId,revision,childId:studentId,parentId,day:"2026-12-04",activity:"robotics",startAt,endAt,bookingStatus:"booked",createdAt:startAt-1000,updatedAt:startAt-1000};
  assert.equal((await repo.compareAndSet(null,{scope:"combined-scheduling-preview-v1",bookings:[b],commands:[]})).status,"committed");
  const staff={staffId:"staff-preview-owner",version:"v",permissions:["schedule:attendance"]},admin={...f,resolveStaff:async()=>staff};
  const call=input=>auth.dispatch(input,token),level={action:"nickname-project-access",target:{kind:"level",level:1}},start={action:"nickname-learning-start"};
  assert.equal((await call(start)).body.ok,false);
  assert.equal((await call(level)).body.status,"LEARNING_SESSION_REQUIRED");
  if(method==="manual"){
   assert.equal((await call({action:"nickname-checkin-manual-claim",bookingId})).body.ok,false);
   const recorded=await dispatchAdminAttendance({...admin,input:{action:"mark-attendance",bookingId,revision,requestId:"request-hybrid-0001",reason:"Staff confirmed physical presence"}});
   assert.equal(recorded.status,"ATTENDANCE_RECORDED");
   assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId,revision:recorded.revision}})).status,"CHECKIN_REQUIRED");
   assert.equal((await call({action:"nickname-checkin-manual-claim",bookingId})).body.status,"CHECKED_IN");
  }else{
   const issued=await dispatchAdminCheckins({...admin,input:{action:"issue-checkin",bookingId,revision}});
   assert.equal(issued.status,"ISSUED");
   assert.equal((await call({action:"nickname-checkin-redeem",bookingId,code:issued.code})).body.status,"CHECKED_IN");
  }
  let snap=await repo.read();assert.equal(snap.state.n5.length,1);assert.equal(snap.state.learning,undefined);
  const current=snap.state.bookings[0].revision;
  assert.equal((await call(start)).body.status,"LEARNING_RUNNING");
  const list=await dispatchAdminLearning({...admin,input:{action:"learning-sessions",day:b.day,page:1}});
  assert.equal(list.items[0].canAuthorize,false);
  assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId,revision:current}})).status,"LEARNING_ALREADY_AUTHORIZED");
  snap=await repo.read();assert.equal(snap.state.learning[0].startedAt,f.time.value);
  assert.equal((await call(level)).body.status,"PROJECT_ACCESS_GRANTED");
  assert.equal((await call({action:"nickname-learning-status"})).body.status,"LEARNING_RUNNING");
  const running=await call(start);assert.equal(running.body.status,"LEARNING_RUNNING");assert.equal(running.body.endsAt,endAt);
  const startedAt=(await repo.read()).state.learning[0].startedAt;
  assert.equal((await call(level)).body.status,"PROJECT_ACCESS_GRANTED");
  const other=(await auth.dispatch(login("HybridStudent","394827"))).body.studentToken;
  assert.equal((await auth.dispatch(level,other)).body.status,"LEARNING_SESSION_REQUIRED");
  f.time.value+=60000;assert.equal((await call(start)).body.endsAt,endAt);assert.equal((await repo.read()).state.learning[0].startedAt,startedAt);
  f.time.value=endAt;assert.equal((await call(level)).body.status,"LEARNING_SESSION_REQUIRED");assert.equal((await call(start)).body.ok,false);
 }
});

test("CI-N10 full classroom lifecycle: real PIN booking, shared code, automatic learning, checkout and expiry",async()=>{
 const f=setup(),day="2026-12-04",startAt=Date.parse(day+"T10:00:00+08:00"),endAt=startAt+3600000;
 f.time.value=startAt-1800000;
 const auth=realNicknameIdentity(f),students=[];
 for(const [nickname,pin] of [["ClassroomAlpha","394827"],["ClassroomBeta","739482"],["ClassroomGuest","628493"]]){
  assert.equal((await registerStudent({...f,input:registration(nickname,pin)})).http,201);
  const a=(await auth.dispatch(login(nickname,pin))).body;assert.equal(a.status,"VERIFIED");students.push(a);
  f.rows.set("Children/"+a.student.id,{childId:a.student.id,parentId:"qa-j2-"+"a".repeat(64),accountStatus:"preview-test",stateVersion:"a".repeat(32),name:nickname});
 }
 grantTestMembership(f);
 const [a,b,guest]=students,call=(s,input)=>auth.dispatch(input,s.studentToken),bookings=[];
 const repo=createSchedulingRepository({db:f.db,clock:f.clock.now});
 for(const [index,s] of [a,b].entries()){
  const cmd={action:"nickname-booking-create",day,hour:10,requestId:"ci-n10-booking-000"+index};
  const r=await call(s,cmd);assert.equal(r.http,200,JSON.stringify(r.body));assert.deepEqual((await call(s,cmd)).body,r.body);bookings.push(r.body.booking.bookingId);
 }
 assert.equal((await repo.read()).state.bookings.length,2);
 f.time.value=startAt+1000;
 const staff={staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]},admin={...f,resolveStaff:async()=>staff};
 const classroom=input=>dispatchAdminClassroom({...admin,input});
 const opened=await classroom({action:"classroom-open",startAt});assert.equal(opened.status,"CLASSROOM_OPEN");
 assert.equal(opened.session.codeGeneration,1);assert.match(opened.code,/^\d{6}$/);assert.equal(opened.expiresAt,endAt);
 assert.deepEqual(await classroom({action:"classroom-open",startAt}),opened);
 const join={action:"nickname-classroom-join",code:opened.code},level={action:"nickname-project-access",target:{kind:"level",level:1}},start={action:"nickname-learning-start"};
 // LS9.2: observe the actual single scheduling write, not just the HTTP receipt.
 const writes=[],replace=f.db.replaceIfVersion;
 f.db.replaceIfVersion=async(c,id,v,row)=>{const won=await replace(c,id,v,row);if(won&&id==="combined-scheduling-preview-v1")writes.push(JSON.parse(row.stateJson));return won;};
 const freshGuest=await call(guest,{...join,includeLab:true});assert.equal(freshGuest.http,200);assert.equal(freshGuest.body.labOverview.status,"LAB_OVERVIEW");
 const {labOverview:guestOverview,...guestReceipt}=freshGuest.body,guestJoin={...freshGuest,body:guestReceipt};
 assert.equal(guestJoin.body.status,"CHECKED_IN");assert.equal(writes.length,1);
 const atomic=writes[0],atomicBooking=atomic.bookings.find(x=>x.bookingId===guestReceipt.bookingId),atomicLearning=atomic.learning.find(x=>x.bookingId===guestReceipt.bookingId);
 assert.equal(atomicBooking.bookingStatus,"attended");assert.equal(atomicLearning.passRevision,atomicBooking.revision);assert.equal(atomicLearning.startedAt,f.time.value);assert.equal(atomicLearning.endsAt,endAt);
 assert.ok(atomic.checkins.some(x=>x.bookingId===guestReceipt.bookingId&&x.status==="redeemed"&&x.grantRevision===atomicBooking.revision));
 assert.ok(atomic.learningAudit.some(x=>x.bookingId===guestReceipt.bookingId&&x.kind==="authorize-learning"));
 assert.deepEqual((await call(guest,join)).body,guestJoin.body);assert.equal(writes.length,1);
 assert.equal((await call(guest,{...join,includeLab:true})).body.labOverview.endsAt,guestOverview.endsAt);assert.equal(writes.length,1);
 for(const [index,s] of [a,b].entries()){
  assert.equal((await call(s,level)).body.status,"LEARNING_SESSION_REQUIRED");
  const before=writes.length,r=await call(s,index===0?{...join,includeLab:true}:join);assert.equal(r.body.status,"CHECKED_IN",JSON.stringify(r.body));assert.equal(r.body.bookingId,bookings[index]);assert.equal(writes.length,before+1);
  const {labOverview,...receipt}=r.body;
  if(index===0){assert.equal(labOverview.endsAt,endAt);assert.ok(writes.at(-1).learning.some(x=>x.bookingId===receipt.bookingId&&x.endsAt===endAt));}
  assert.deepEqual((await call(s,join)).body,receipt);
 }
 const roster=await classroom({action:"classroom-status"});assert.equal(roster.status,"ADMIN_CLASSROOM");assert.equal(roster.items.length,3);assert.ok(roster.items.every(x=>x.status==="attended"&&x.checkedInAt!==null));
 const attendanceAudit=(await repo.read()).state.n5;
 assert.equal(attendanceAudit.length,4);
 assert.equal(attendanceAudit.filter(x=>x.kind==="verified-check-in").length,3);
 assert.deepEqual(attendanceAudit.filter(x=>x.kind==="walk-in").map(x=>x.bookingId),[guestJoin.body.bookingId]);
 // LS7: a replacement login may recover a verified shared-code pass, not duplicate attendance.
 const combined=await call(guest,{...join,includeLab:true});assert.equal(combined.http,200);assert.equal(combined.body.status,"CHECKED_IN");assert.equal(combined.body.bookingId,guestJoin.body.bookingId);
 assert.equal(combined.body.labOverview.status,"LAB_OVERVIEW");assert.equal(combined.body.labOverview.endsAt,endAt);assert.equal(combined.body.labOverview.progression.levels[0].status,"unlocked");assert.ok(combined.body.labOverview.progression.levels.slice(1).every(x=>x.status==="locked"));
 // LS9.3: real check-in verifier supplies its already verified aggregate.
 let schedulingReads=0;const originalGet=f.db.get;
 f.db.get=async(c,id)=>{if(id==="combined-scheduling-preview-v1")schedulingReads++;return originalGet(c,id);};
 const firstLearning=await call(guest,start);assert.equal(firstLearning.body.status,"LEARNING_RUNNING");assert.equal(schedulingReads,2,"one initial scheduling read and one final revision check");
 f.db.get=originalGet;
 const beforeRecovery=(await repo.read()).state;
 const guestAgain=(await auth.dispatch(login("ClassroomGuest","628493"))).body;
 assert.equal(guestAgain.status,"VERIFIED");
 const wrong=opened.code==="000000"?"000001":"000000";
 assert.equal((await call(guestAgain,{...join,code:wrong})).body.status,"CLASSROOM_CODE_REFUSED");
 assert.deepEqual((await repo.read()).state,beforeRecovery);
 assert.deepEqual((await call(guestAgain,join)).body,guestJoin.body);
 const afterRecovery=(await repo.read()).state;
 assert.deepEqual(afterRecovery.bookings,beforeRecovery.bookings);
 assert.deepEqual(afterRecovery.n5,beforeRecovery.n5);
 assert.deepEqual(afterRecovery.learning,beforeRecovery.learning);
 assert.equal(afterRecovery.checkins.length,beforeRecovery.checkins.length);
 assert.notEqual(afterRecovery.checkins.find(x=>x.bookingId===guestJoin.body.bookingId).sessionDigest,beforeRecovery.checkins.find(x=>x.bookingId===guestJoin.body.bookingId).sessionDigest);
 assert.equal((await call(guestAgain,start)).body.endsAt,firstLearning.body.endsAt);
 const deadlineAdmission=await call(guestAgain,{...level,includeDeadline:true});assert.equal(deadlineAdmission.http,200);assert.equal(deadlineAdmission.body.status,"PROJECT_ACCESS_GRANTED");assert.equal(deadlineAdmission.body.observedAt,f.time.value);assert.equal(deadlineAdmission.body.endsAt,firstLearning.body.endsAt);
 const lockedAdmission=await call(guestAgain,{action:"nickname-project-access",target:{kind:"level",level:2},includeDeadline:true});assert.equal(lockedAdmission.body.ok,false);assert.equal(lockedAdmission.body.status,"LEVEL_LOCKED");assert.equal(lockedAdmission.body.endsAt,undefined);
 assert.equal((await call(guest,{...level,includeDeadline:true})).body.ok,false);
 const overview=await call(guestAgain,{action:"nickname-lab-overview"});assert.equal(overview.http,200);assert.equal(overview.body.status,"LAB_OVERVIEW");assert.equal(overview.body.endsAt,firstLearning.body.endsAt);
 assert.equal((await call(guest,{action:"nickname-lab-overview"})).body.ok,false);
 assert.equal((await call(guest,level)).body.ok,false);
 assert.deepEqual((await call(guestAgain,join)).body,guestJoin.body);
 const guestBooking=afterRecovery.bookings.find(x=>x.bookingId===guestJoin.body.bookingId);
 assert.equal((await dispatchAdminLearning({...admin,input:{action:"end-learning",bookingId:guestBooking.bookingId,revision:guestBooking.revision}})).status,"LEARNING_ENDED");
 const guestThird=(await auth.dispatch(login("ClassroomGuest","628493"))).body;
 assert.equal((await call(guestThird,join)).body.status,"CLASSROOM_STAFF_REQUIRED");
 const endedOverview=await call(guestAgain,{action:"nickname-lab-overview"});assert.equal(endedOverview.body.ok,false);
 assert.equal((await call(guestAgain,start)).body.status,"LEARNING_NOT_AUTHORIZED");
 const endedAdmission=await call(guestAgain,{...level,includeDeadline:true});assert.equal(endedAdmission.body.ok,false);assert.equal(endedAdmission.body.endsAt,undefined);
 assert.equal((await classroom({action:"classroom-close",sessionId:opened.session.id})).status,"CLASSROOM_CLOSED");
 for(const [index,s] of [a,b].entries()){
  assert.equal((await call(s,start)).body.status,"LEARNING_RUNNING");
  const booking=(await repo.read()).state.bookings.find(x=>x.bookingId===bookings[index]);
  assert.equal((await dispatchAdminLearning({...admin,input:{action:"authorize-learning",bookingId:booking.bookingId,revision:booking.revision}})).status,"LEARNING_ALREADY_AUTHORIZED");
  assert.equal((await call(s,{action:"nickname-learning-status"})).body.status,"LEARNING_RUNNING");
  assert.equal((await call(s,level)).body.status,"PROJECT_ACCESS_GRANTED");
  const running=await call(s,start);assert.equal(running.body.status,"LEARNING_RUNNING");assert.equal(running.body.endsAt,endAt);
  assert.equal((await call(s,level)).body.status,"PROJECT_ACCESS_GRANTED");
 }
 const finish={action:"nickname-progress-save",course:"robot",event:{kind:"finish",mode:"learning",projectId:"funny-cat"}};
 assert.equal((await call(a,finish)).http,200);
 f.time.value+=60000;
 const ba=(await repo.read()).state.bookings.find(x=>x.bookingId===bookings[0]);
 const out={action:"check-out",bookingId:ba.bookingId,revision:ba.revision,requestId:"ci-n10-checkout-0001",reason:"Student left the classroom"};
 const checkedOut=await dispatchAdminAttendance({...admin,input:out});assert.equal(checkedOut.status,"ATTENDANCE_RECORDED");assert.deepEqual(await dispatchAdminAttendance({...admin,input:out}),checkedOut);
 assert.equal((await call(a,level)).body.status,"LEARNING_SESSION_REQUIRED");
 assert.equal((await call(a,start)).body.ok,false);
 assert.equal((await call(b,level)).body.status,"PROJECT_ACCESS_GRANTED");
 assert.equal((await call(b,start)).body.endsAt,endAt);
 f.time.value=endAt;
 assert.equal((await call(b,level)).body.status,"LEARNING_SESSION_REQUIRED");assert.equal((await call(b,start)).body.ok,false);
 const saved=await call(a,{action:"nickname-progress-read"});assert.equal(saved.http,200);assert.ok(saved.body.courses[0].completedLessonIds.includes("funny-cat"));
 const state=(await repo.read()).state;
 assert.equal(state.n5.filter(x=>x.kind==="verified-check-in").length,3);assert.equal(state.n5.filter(x=>x.kind==="checkout").length,1);
 assert.equal(state.learning.length,3);assert.equal(state.bookings.find(x=>x.bookingId===ba.bookingId).bookingStatus,"checked-out");
});
