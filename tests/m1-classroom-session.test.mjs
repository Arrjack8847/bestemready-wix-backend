import {test} from "node:test";
import assert from "node:assert/strict";
import {activeClassroom,createClassroomEngine,validateClassroomSessions} from "../src/backend/m1/booking/classroom-session.js";
import {classroomCodeFor,classroomCodeMatches,createClassroomCodeEngine} from "../src/backend/m1/booking/classroom-code.js";
import {validateSchedule} from "../src/backend/m1/booking/repository.js";
const start=Date.parse("2026-12-04T10:00:00+08:00"),hour=3600000;
function fixture(auto=false){
 let now=start+1000,version=0,state={scope:"combined-scheduling-preview-v1",bookings:[],commands:[]},serial=0,commits=0,mode="";
 const actor={staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]};
 const repository={read:async()=>({version,state:structuredClone(state)}),compareAndSet:async(v,s)=>{commits++;if(mode==="conflict"){mode="";return {status:"conflict"};}if(mode==="unconfirmed")return {status:"unconfirmed"};if(v!==version)return {status:"conflict"};validateSchedule(s);state=structuredClone(s);version++;return {status:"committed"};}};
 const secret="ab".repeat(32),common={repository,clock:()=>now,resolveStaff:async a=>a};
 const e=createClassroomEngine({...common,newId:()=>("classroom-session-"+(++serial)),...(auto?{codeFor:(id,h)=>classroomCodeFor(secret,id,h)}:{})});
 const codeEngine=createClassroomCodeEngine({...common,secret});
 return {actor,e,codeEngine,secret,at:v=>now=v,mode:v=>mode=v,state:()=>state,commits:()=>commits};
}
test("opens once, persists in canonical scheduling state and expires at slot end",async()=>{const f=fixture(),a=await f.e.open(f.actor,start);assert.equal(a.status,"CLASSROOM_OPEN");assert.equal(activeClassroom(f.state(),start+1000).id,a.session.id);assert.deepEqual(await f.e.open(f.actor,start),a);assert.equal(f.commits(),1);assert.equal(activeClassroom(f.state(),start+hour),null);});
test("rejects unauthenticated or read-only staff and out-of-window slots",async()=>{const f=fixture();assert.equal((await f.e.open(null,start)).status,"STAFF_REQUIRED");assert.equal((await f.e.open({...f.actor,permissions:[]},start)).status,"STAFF_REQUIRED");assert.equal((await f.e.open(f.actor,start+hour)).status,"CLASSROOM_NOT_CURRENT");f.at(start+hour);assert.equal((await f.e.open(f.actor,start)).status,"CLASSROOM_NOT_CURRENT");assert.equal(f.commits(),0);});
test("close is idempotent; reopening creates a distinct session; stale close cannot affect it",async()=>{const f=fixture(),a=await f.e.open(f.actor,start);const c=await f.e.close(f.actor,a.session.id);assert.equal(c.status,"CLASSROOM_CLOSED");assert.deepEqual(await f.e.close(f.actor,a.session.id),c);assert.equal(activeClassroom(f.state(),start+1000),null);const b=await f.e.open(f.actor,start);assert.notEqual(b.session.id,a.session.id);assert.equal((await f.e.close(f.actor,a.session.id)).status,"CLASSROOM_CHANGED");assert.equal(activeClassroom(f.state(),start+1000).id,b.session.id);});
test("retries a known conflict; does not retry or assert success for uncertain writes",async()=>{const f=fixture();f.mode("conflict");assert.equal((await f.e.open(f.actor,start)).status,"CLASSROOM_OPEN");assert.equal(f.commits(),2);f.mode("unconfirmed");const a=activeClassroom(f.state(),start+1000);assert.equal((await f.e.close(f.actor,a.id)).status,"COMMIT_UNCONFIRMED");assert.equal(f.commits(),3);});
test("rejects malformed or duplicate sessions and future timestamps",async()=>{const f=fixture();await f.e.open(f.actor,start);const s=f.state(),r=s.classroomSessions[0];assert.throws(()=>validateClassroomSessions({...s,classroomSessions:[r,r]}));assert.throws(()=>validateClassroomSessions({...s,classroomSessions:[{...r,code:"123456"}]}));assert.throws(()=>validateClassroomSessions(s,start));assert.doesNotThrow(()=>validateSchedule({scope:s.scope,bookings:[],commands:[]}));});

test("SC1 opens empty session and creates fixed recoverable code in one commit",async()=>{
 const f=fixture(true),a=await f.e.open(f.actor,start);
 assert.equal(a.status,"CLASSROOM_OPEN");assert.equal(a.session.codeGeneration,1);assert.match(a.code,/^\d{6}$/);
 assert.equal(a.expiresAt,start+hour);assert.equal(f.state().bookings.length,0);assert.equal(f.commits(),1);
 assert.equal(f.state().classroomSessions[0].codeState.digests[0],classroomCodeFor(f.secret,a.session.id,[]).digest);
 assert.equal(a.session.codeState,undefined);
 f.at(start+180000);assert.deepEqual(await f.e.open(f.actor,start),a);assert.equal(f.commits(),1);
 assert.equal(classroomCodeMatches({state:f.state(),now:start+180000,sessionId:a.session.id,plain:a.code,secret:f.secret}),true);
 f.at(start+hour);assert.equal(classroomCodeMatches({state:f.state(),now:start+hour,sessionId:a.session.id,plain:a.code,secret:f.secret}),false);
});
test("SC1 explicit replacement is recoverable and old code stops working",async()=>{
 const f=fixture(true),a=await f.e.open(f.actor,start),b=await f.codeEngine.issue(f.actor,{sessionId:a.session.id,expectedGeneration:1});
 assert.equal(b.status,"CLASSROOM_CODE_ISSUED");assert.notEqual(b.code,a.code);assert.equal((await f.e.open(f.actor,start)).code,b.code);assert.equal(f.commits(),2);
 assert.equal(classroomCodeMatches({state:f.state(),now:start+1000,sessionId:a.session.id,plain:a.code,secret:f.secret}),false);
});
test("SC1 never discloses code after an unconfirmed write",async()=>{
 const f=fixture(true);f.mode("unconfirmed");assert.deepEqual(await f.e.open(f.actor,start),{ok:false,status:"COMMIT_UNCONFIRMED"});assert.equal(f.state().classroomSessions,undefined);
});

test("SC5 automatic expiry requires no write and later opening preserves recent receipt",async()=>{
 const f=fixture(true),a=await f.e.open(f.actor,start);
 f.at(start+hour);assert.equal(activeClassroom(f.state(),start+hour),null);assert.equal(f.commits(),1);
 assert.equal(classroomCodeMatches({state:f.state(),now:start+hour,sessionId:a.session.id,plain:a.code,secret:f.secret}),false);
 assert.equal((await f.codeEngine.issue(f.actor,{sessionId:a.session.id,expectedGeneration:1})).status,"CLASSROOM_NOT_CURRENT");
 const b=await f.e.open(f.actor,start+hour);assert.equal(b.status,"CLASSROOM_OPEN");assert.equal(f.state().classroomSessions.length,2);
 assert.equal(activeClassroom(f.state(),start+hour).id,b.session.id);
 assert.equal(classroomCodeMatches({state:f.state(),now:start+hour,sessionId:a.session.id,plain:a.code,secret:f.secret}),false);
});
test("SC5 early close immediately invalidates code without touching attendance",async()=>{
 const f=fixture(true),a=await f.e.open(f.actor,start);f.at(start+60000);
 const before=f.state().bookings;const closed=await f.e.close(f.actor,a.session.id);assert.equal(closed.session.closedAt,start+60000);
 assert.deepEqual(f.state().bookings,before);assert.equal(classroomCodeMatches({state:f.state(),now:start+60000,sessionId:a.session.id,plain:a.code,secret:f.secret}),false);
 assert.deepEqual(await f.e.close(f.actor,a.session.id),closed);assert.equal(f.commits(),2);
});
