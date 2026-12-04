import {test} from "node:test";import assert from "node:assert/strict";import {createHash} from "node:crypto";import {resolveOverviewStaff,readAdminOverview} from "../src/backend/m1/admin-overview.js";
const key=Buffer.from(Array.from({length:32},(_,i)=>i)).toString("hex"),staff={staffId:"staff-preview-owner",name:"QA Owner",enabled:true,keyDigest:createHash("sha256").update(key).digest("hex"),permissions:["schedule:read","finance:read","reports:export"]};
const resolve=(over={})=>resolveOverviewStaff({enabled:"1",roster:JSON.stringify([staff]),key,...over});
test("A1 rejects missing, disabled, wrong and insufficient staff capabilities",()=>{assert.equal(resolve().staffId,staff.staffId);for(const o of [{enabled:"0"},{key:"f".repeat(64)},{roster:JSON.stringify([{...staff,enabled:false}])},{roster:JSON.stringify([{...staff,permissions:["schedule:read"]}])},{roster:JSON.stringify([staff,staff])}])assert.equal(resolve(o),null);});
test("A1 aggregate requires authorization before database reads, rechecks it after reads",async()=>{let calls=0;const db={get:async()=>{calls++;return null;},countPreviewStudents:async()=>{calls++;return 3;}},clock={now:()=>Date.parse("2026-12-04T09:00:00+08:00")};assert.equal((await readAdminOverview({db,clock,resolveStaff:async()=>null})).status,"ADMIN_ACCESS_REQUIRED");assert.equal(calls,0);const r=await readAdminOverview({db,clock,resolveStaff:async()=>resolve()});assert.equal(r.metrics.registeredPreviewAccounts,3);assert.equal(r.metrics.roboticsBookingsToday,0);assert.equal(Object.keys(r.metrics).length,6);assert.ok(!JSON.stringify(r).includes(key));let auth=0;assert.equal((await readAdminOverview({db,clock,resolveStaff:async()=>++auth===1?resolve():null})).status,"ADMIN_ACCESS_REQUIRED");});
test("A1 refuses changed count instead of presenting false zero",async()=>{let count=0;const r=await readAdminOverview({db:{get:async()=>null,countPreviewStudents:async()=>++count},clock:{now:()=>Date.now()},resolveStaff:async()=>resolve()});assert.equal(r.status,"OVERVIEW_CHANGED");});

test("PF2 overview reads in two parallel rounds with final authorization",async()=>{
 const events=[],pending=[];
 const defer=label=>{events.push(label);return new Promise(resolve=>pending.push(resolve));};
 const db={get:()=>defer("schedule"),countPreviewStudents:()=>defer("count")};
 const resolveStaff=async()=>{events.push("auth");return resolve();};
 const result=readAdminOverview({db,clock:{now:()=>Date.now()},resolveStaff});
 await new Promise(setImmediate);assert.deepEqual(events,["auth","schedule","count"]);
 pending[1](3);await new Promise(setImmediate);assert.equal(events.length,3);
 pending[0](null);await new Promise(setImmediate);assert.deepEqual(events,["auth","schedule","count","count","schedule"]);
 pending[2](3);await new Promise(setImmediate);assert.equal(events.length,5);
 pending[3](null);assert.equal((await result).status,"ADMIN_OVERVIEW");
 assert.deepEqual(events,["auth","schedule","count","count","schedule","auth"]);
});
