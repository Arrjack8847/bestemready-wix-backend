import {test} from "node:test";import assert from "node:assert/strict";import {catalog} from "../src/backend/m1/student-progress-catalog.js";import {getQuizBank} from "../src/backend/m1/quiz-bank-data.js";import {levelOf,projectLevelProgress,readLevelProgress} from "../src/backend/m1/level-progression.js";
const blank={course:"robot",completedLessonIds:[],completedProjectIds:[],quizResults:[]},all={...blank,completedLessonIds:catalog.learning,completedProjectIds:catalog.building,quizResults:catalog.learning.filter(getQuizBank).map(projectId=>({projectId,verification:"server-verified",status:"passed",score:4,total:5}))};
test("L1 six-level mapping covers canonical activities and excludes references from build totals",()=>{const p=projectLevelProgress(blank);assert.equal(p.currentLevel,1);assert.equal(p.levels.length,6);assert.equal(p.levels[0].status,"unlocked");assert.ok(p.levels.slice(1).every(x=>x.status==="locked"));assert.equal(p.levels.reduce((n,r)=>n+r.learning.required,0),catalog.learning.length);assert.equal(p.levels.reduce((n,r)=>n+r.building.required,0),catalog.building.length);assert.equal(levelOf("not-a-project"),null);assert.equal(levelOf("marksmanship"),1);});
test("L1 complete coursework requires real final evidence; sequential advancement cannot skip a level",()=>{const p=projectLevelProgress(all);assert.equal(p.currentLevel,1);assert.equal(p.courseworkLevel,6);assert.equal(p.levels[0].status,"awaiting-final");assert.equal(p.courseCompleted,false);assert.equal(projectLevelProgress(all,{verifiedFinalLevels:[2]}).currentLevel,1);assert.equal(projectLevelProgress(all,{verifiedFinalLevels:[1]}).currentLevel,2);assert.equal(projectLevelProgress(all,{verifiedFinalLevels:[1,2,3,4,5,6]}).courseCompleted,true);});
test("L1 repeated and client-reported passes cannot inflate readiness",()=>{const q=all.quizResults[0];const r=projectLevelProgress({...blank,quizResults:[q,q,{...all.quizResults[1],verification:"client-reported"}]});assert.equal(r.levels.reduce((n,l)=>n+l.quizzes.completed,0),1);});
test("L1 authorized empty dashboard and fail-closed identity change",async()=>{const a={role:"student",environment:"private-preview",studentId:"qa-j2-"+"a".repeat(64)},db={get:async()=>null};assert.equal((await readLevelProgress({db,resolveStudent:async()=>a})).progression.currentLevel,1);let n=0;assert.equal((await readLevelProgress({db,resolveStudent:async()=>++n===1?a:null})).status,"STUDENT_AUTH_REQUIRED");});

test("PF5 level progress reads independent ledgers in two rounds, then reauthorizes",async()=>{
 const actor={role:"student",environment:"private-preview",studentId:"qa-j2-"+"a".repeat(64)},events=[],pending=[];
 const db={get:(c,key)=>{events.push(key);return new Promise(resolve=>pending.push(resolve));}};
 const result=readLevelProgress({db,resolveStudent:async()=>{events.push("auth");return actor;}});
 await new Promise(setImmediate);assert.equal(events.length,3);assert.equal(events[0],"auth");
 pending.shift()(null);await new Promise(setImmediate);assert.equal(events.length,3);
 pending.shift()(null);await new Promise(setImmediate);assert.deepEqual(events.slice(3),events.slice(1,3));
 for(const done of pending.splice(0))done(null);
 assert.equal((await result).status,"LEVEL_PROGRESS");assert.equal(events.at(-1),"auth");
});
