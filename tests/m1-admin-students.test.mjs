import {test} from "node:test";import assert from "node:assert/strict";import {dispatchAdminStudents} from "../src/backend/m1/admin-students.js";import {nicknameRecordId} from "../src/backend/m1/student-registration.js";
const now=1700000000000,accountId=nicknameRecordId("QAStudent"),row={accountId,studentId:"qa-j2-"+"a".repeat(64),nickname:"QAStudent",nicknameKey:"qastudent",registeredAt:now-1000,stateVersion:"a".repeat(32),accountStatus:"preview-test",pinHash:"never-return"};
function setup(){let calls=0;const db={get:async(c,k)=>{calls++;return c==="M1StudentAccounts"&&k===accountId?row:null;},listPreviewStudents:async()=>{calls++;return {total:1,items:[row]};}};return {db,clock:{now:()=>now},resolveStaff:async()=>({staffId:"staff-preview-owner",version:"v"}),membershipCryptoFor:async()=>({identityDigest:()=>"b".repeat(64)}),calls:()=>calls};}
test("A2 exact nickname search and directory redact private fields; denied caller performs no read",async()=>{const f=setup(),input={action:"students",page:1,nickname:"QAStudent"};assert.equal((await dispatchAdminStudents({...f,input,resolveStaff:async()=>null})).status,"ADMIN_ACCESS_REQUIRED");assert.equal(f.calls(),0);const r=await dispatchAdminStudents({...f,input});assert.deepEqual(r.items,[{accountId,nickname:"QAStudent",registeredAt:now-1000}]);assert.equal((await dispatchAdminStudents({...f,input:{...input,nickname:"Missing"}})).total,0);assert.equal((await dispatchAdminStudents({...f,input:{...input,collection:"Parents"}})).status,"INVALID_INPUT");});
test("A2 individual Robotics progress and membership, no PIN, parent identity or quiz answers",async()=>{const f=setup(),input={action:"student-profile",accountId};const r=await dispatchAdminStudents({...f,input});assert.equal(r.status,"ADMIN_STUDENT_PROFILE");assert.equal(r.student.membershipStatus,"not_enrolled");assert.equal(r.student.completionPercent,0);assert.equal(r.student.completedLessons,0);assert.equal(JSON.stringify(r).includes("never-return"),false);let n=0;assert.equal((await dispatchAdminStudents({...f,input,resolveStaff:async()=>++n===1?{staffId:"staff-preview-owner",version:"v"}:null})).status,"ADMIN_ACCESS_REQUIRED");});

test("PF11 profile reads progress and membership concurrently, then independently confirms both account and progress",async()=>{
 const f=setup(),events=[],release={};let progressReads=0,accountReads=0;
 const gate=key=>new Promise(resolve=>{release[key]=resolve;});
 const db={get:async(c,k)=>{
  if(c==="M1StudentAccounts"){events.push("account-"+(++accountReads));if(accountReads===2)await gate("account-confirm");return row;}
  if(c==="M1StudentProgress"){events.push("progress-"+(++progressReads));await gate(progressReads===1?"progress":"progress-confirm");return null;}
  if(c==="SandboxBillingState"){events.push("membership");await gate("membership");return null;}
  throw Error("unexpected collection");
 }};
 const run=dispatchAdminStudents({...f,db,input:{action:"student-profile",accountId}});
 const flush=()=>new Promise(setImmediate);await flush();
 assert.deepEqual(events,["account-1","progress-1","membership"]);
 release.progress();await flush();assert.equal(accountReads,1);assert.equal(progressReads,1);
 release.membership();await flush();assert.deepEqual(events.slice(-2),["account-2","progress-2"]);
 release["account-confirm"]();release["progress-confirm"]();assert.equal((await run).status,"ADMIN_STUDENT_PROFILE");
});
test("PF11 profile refuses changed confirmation evidence",async()=>{
 const f=setup();let n=0;
 const db={get:async c=>c==="M1StudentAccounts"?{...row,stateVersion:(++n===1?"a":"b").repeat(32)}:null};
 assert.equal((await dispatchAdminStudents({...f,db,input:{action:"student-profile",accountId}})).status,"DIRECTORY_CHANGED");
});
