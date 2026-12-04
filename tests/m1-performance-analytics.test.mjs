import {test} from "node:test";import assert from "node:assert/strict";import {projectAnalytics,studentAnalytics,adminAnalytics} from "../src/backend/m1/performance-analytics.js";import {view} from "../src/backend/m1/student-progress-read.js";
const now=Date.parse("2026-12-04T00:15:00+08:00"),id="qa-j2-"+"a".repeat(64),p=view(null,id,"robot"),empty={attempts:[]},actor={role:"student",environment:"private-preview",studentId:id};
test("L5 no evidence means null averages, zero counts and 30 Malaysian calendar days",()=>{const a=projectAnalytics(p,empty,empty,now);assert.equal(a.quiz.averagePercent,null);assert.equal(a.practical.averagePercent,null);assert.equal(a.trend.length,30);assert.equal(a.trend.at(-1).day,"2026-12-04");assert.equal(a.completedLevels,0);assert.equal(a.recentResults.length,0);});
test("L5 counts verified attempts, unique passes and undated work independently",()=>{const q=(attemptId,score,verification="server-verified")=>({attemptId,projectId:"funny-cat",verification,score,total:5,scorePercent:score*20,status:score>=4?"passed":"failed",submittedAt:now-1800000});const a=projectAnalytics({...p,completedLessonIds:["funny-cat"],completedProjectIds:["funny-cat"],completionTimes:{"learning:funny-cat":now-1800000},quizResults:[q("a",2),q("b",4),q("c",5,"client-reported")]},empty,{attempts:[{attemptId:"p",projectId:"funny-cat",status:"passed",gradedAt:now,scores:{assembly:5,components:4,functionality:4,explanation:3}}]},now);assert.equal(a.quiz.attempts,2);assert.equal(a.quiz.projectsPassed,1);assert.equal(a.quiz.averagePercent,60);assert.equal(a.quiz.latestProjectAverage,80);assert.equal(a.undatedCompletions,1);assert.equal(a.trend.at(-2).learning,1);assert.equal(a.trend.at(-2).quizAttempts,2);assert.equal(a.practical.criteria[3].average,3);assert.equal(a.practical.averagePercent,80);});
test("L5 rejects unauthenticated access, identity switch and snapshot changes",async()=>{const db={get:async()=>null},clock={now:()=>now},input={action:"nickname-performance"};assert.equal((await studentAnalytics({input,db,clock,resolveStudent:async()=>actor})).status,"STUDENT_PERFORMANCE");let n=0;assert.equal((await studentAnalytics({input,db,clock,resolveStudent:async()=>++n===1?actor:null})).status,"STUDENT_AUTH_REQUIRED");assert.equal((await adminAnalytics({input:{action:"student-performance",accountId:"s1-"+"a".repeat(64)},db,clock,resolveStaff:async()=>null})).status,"ADMIN_ACCESS_REQUIRED");});

test("PF5 academic summaries read in two parallel rounds after authorization and before reauthorization",async()=>{
 const events=[],pending=[];
 const db={get:(collection,key)=>{events.push(key);return new Promise(resolve=>pending.push(resolve));}};
 const result=studentAnalytics({input:{action:"nickname-performance"},db,clock:{now:()=>now},resolveStudent:async()=>{events.push("auth");return actor;}});
 await new Promise(setImmediate);assert.equal(events.length,4);assert.equal(events[0],"auth");assert.equal(new Set(events.slice(1)).size,3);
 pending.shift()(null);await new Promise(setImmediate);assert.equal(events.length,4);
 for(const done of pending.splice(0))done(null);
 await new Promise(setImmediate);assert.deepEqual(events.slice(4),events.slice(1,4));
 for(const done of pending.splice(0))done(null);
 assert.equal((await result).status,"STUDENT_PERFORMANCE");assert.equal(events.at(-1),"auth");
});
test("PF5 academic summary refuses changed evidence or revoked authorization",async()=>{
 const clock={now:()=>now},input={action:"nickname-performance"};let progress=0;
 const db={get:async(c,k)=>{if(k==="m1-"+id+"-robot"&&++progress===2)return {stateVersion:"changed"};return null;}};
 assert.equal((await studentAnalytics({input,db,clock,resolveStudent:async()=>actor})).status,"ANALYTICS_CHANGED");
 let auth=0;assert.equal((await studentAnalytics({input,db:{get:async()=>null},clock,resolveStudent:async()=>++auth===1?actor:null})).status,"STUDENT_AUTH_REQUIRED");
});
