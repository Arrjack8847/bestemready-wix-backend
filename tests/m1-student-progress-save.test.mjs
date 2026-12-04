import {test} from "node:test";
import assert from "node:assert/strict";
import {saveLearningActivity} from "../src/backend/m1/student-progress-save.js";
import {catalog} from "../src/backend/m1/student-progress-catalog.js";
const A="qa-j2-"+"a".repeat(64),B="qa-j2-"+"b".repeat(64);
const rows=new Map();const db={get:async(c,id)=>rows.has(id)?structuredClone(rows.get(id)):null,insert:async(c,id,v)=>{if(rows.has(id))return false;rows.set(id,structuredClone(v));return true},replaceIfVersion:async(c,id,version,v)=>{if(rows.get(id)?.stateVersion!==version)return false;rows.set(id,structuredClone(v));return true}};
const call=(id,event,course="robot")=>saveLearningActivity({db,resolveStudent:async()=>({role:"student",environment:"private-preview",studentId:id}),course,event});
const record=id=>rows.get("m1-"+id+"-robot");
test("learning, building, reference, duplicate and account isolation",async()=>{
 assert.equal((await call(A,{kind:"finish",mode:"learning",projectId:catalog.learning[0]})).ok,true);
 assert.equal((await call(A,{kind:"finish",mode:"learning",projectId:catalog.learning[0]})).ok,true);
 assert.equal((await call(B,{kind:"visit",mode:"learning",projectId:catalog.learning[0]})).ok,true);
 assert.equal(record(A).completedLessonIds.length,1);assert.equal(record(B).completedLessonIds.length,0);
 assert.equal((await call(A,{kind:"finish",mode:"building",projectId:catalog.building[0]})).ok,true);
 assert.equal((await call(A,{kind:"finish",mode:"building",projectId:catalog.reference[0]})).ok,true);
 assert.deepEqual(record(A).completedProjectIds,[catalog.building[0]]);
 assert.equal(record(A).completionPercent,Math.round(200/(catalog.learning.length+catalog.building.length)));
 assert.equal((await call(A,{kind:"finish",mode:"learning",projectId:"invented"})).status,"INVALID_INPUT");
 assert.equal((await call(A,{kind:"finish",mode:"learning",projectId:catalog.learning[0]},"drone")).status,"INVALID_INPUT");
});
test("quiz outcomes are explicitly unverified and replay does not duplicate",async()=>{
 const e={kind:"quiz",projectId:catalog.learning[0],attemptId:"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",score:4};
 assert.equal((await call(A,e)).ok,true);assert.equal((await call(A,e)).ok,true);
 assert.equal(record(A).quizResults.length,1);assert.equal(record(A).quizResults[0].verification,"client-reported");
 assert.equal((await call(A,{...e,score:5})).status,"INVALID_INPUT");
});

test("LA8 position checkpoint resumes without awarding completion and cannot change another account",async()=>{const id="qa-j2-"+"d".repeat(64),projectId=catalog.learning[0],e={kind:"visit",mode:"learning",projectId,position:7};assert.equal((await call(id,e)).ok,true);assert.deepEqual(record(id).resumeActivity,{projectId,mode:"learning",kind:"visit",position:7});assert.equal(record(id).completedLessonIds.length,0);assert.equal((await call(id,{kind:"visit",mode:"learning",projectId})).ok,true);assert.equal(record(id).resumeActivity.position,7);assert.equal((await call(id,{...e,position:0})).status,"INVALID_INPUT");assert.equal((await call(id,{...e,kind:"finish"})).status,"INVALID_INPUT");assert.equal((await call(id,{kind:"finish",mode:"learning",projectId})).ok,true);assert.equal(record(id).resumeActivity.position,undefined);assert.deepEqual(record(id).completedLessonIds,[projectId]);});
