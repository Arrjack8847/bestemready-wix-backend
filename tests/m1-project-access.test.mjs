import {test} from "node:test";import assert from "node:assert/strict";import {projectAccess,readProjectAccess,validAccessTarget} from "../src/backend/m1/project-access.js";
const p={course:"robot",completedLessonIds:[],completedProjectIds:[],quizResults:[]};
test("L2 first level and learning accessible, advanced direct project and level denied",()=>{assert.equal(projectAccess(p,{kind:"level",level:1}).ok,true);assert.equal(projectAccess(p,{kind:"learning",projectId:"funny-cat"}).ok,true);assert.equal(projectAccess(p,{kind:"level",level:2}).status,"LEVEL_LOCKED");assert.equal(projectAccess(p,{kind:"project",projectId:"level-2-axe-robot"}).status,"LEVEL_LOCKED");assert.equal(projectAccess(p,{kind:"challenge",level:1}).status,"COURSEWORK_REQUIRED");});
test("L2 same-project learning precedes building and quiz; building-only project remains possible",()=>{for(const kind of ["building","quiz"]){assert.equal(projectAccess(p,{kind,projectId:"funny-cat"}).status,"LEARNING_PREREQUISITE_REQUIRED");assert.equal(projectAccess({...p,completedLessonIds:["funny-cat"]},{kind,projectId:"funny-cat"}).ok,true);}assert.equal(projectAccess(p,{kind:"building",projectId:"marksmanship"}).ok,true);});
test("L2 rejects caller level override and unknown resource",()=>{assert.equal(validAccessTarget({kind:"learning",projectId:"level-2-axe-robot",level:1}),false);assert.equal(validAccessTarget({kind:"project",projectId:"unknown"}),false);});
test("L2 database reader fails closed on malformed stored progress",async()=>{const actor={role:"student",environment:"private-preview",studentId:"qa-j2-"+"a".repeat(64)};assert.equal((await readProjectAccess({actor,target:{kind:"level",level:2},db:{get:async()=>null}})).status,"LEVEL_LOCKED");assert.equal((await readProjectAccess({actor,target:{kind:"level",level:1},db:{get:async()=>({studentId:"foreign"})}})).status,"PROGRESSION_UNAVAILABLE");});

import {catalog} from "../src/backend/m1/student-progress-catalog.js";
import {getQuizBank} from "../src/backend/m1/quiz-bank-data.js";
import {levelOf} from "../src/backend/m1/level-progression.js";
test("LS3 every next level, category target, project and final challenge respects sequential verified completion",()=>{
 const complete={...p,completedLessonIds:catalog.learning,completedProjectIds:catalog.building,quizResults:catalog.learning.filter(getQuizBank).map(projectId=>({projectId,verification:"server-verified",status:"passed",score:4,total:5}))};
 for(let n=2;n<=6;n++){
  const earlier=Array.from({length:n-2},(_,i)=>i+1),passed=[...earlier,n-1],projectId=catalog.learning.find(x=>levelOf(x)===n);
  assert.ok(projectId);
  for(const target of [{kind:"level",level:n},{kind:"challenge",level:n},{kind:"project",projectId},{kind:"learning",projectId}]){
   assert.equal(projectAccess(complete,target,earlier).status,"LEVEL_LOCKED");
   assert.equal(projectAccess(complete,target,passed).status,"PROJECT_ACCESS_GRANTED");
   if(n<6)assert.equal(projectAccess(complete,{kind:"level",level:n+1},passed).status,"LEVEL_LOCKED");
  }
 }
});
