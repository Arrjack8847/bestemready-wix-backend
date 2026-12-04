import {test} from "node:test";import assert from "node:assert/strict";import {readUpcomingBookings} from "../src/backend/m1/booking/upcoming-bookings.js";import {slot} from "../src/backend/m1/booking/policy.js";
const day="2026-12-04",now=Date.parse(day+"T09:00:00+08:00"),studentId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),other="qa-j2-"+"c".repeat(64),accountId="s1-"+"d".repeat(64),scope="combined-scheduling-preview-v1";
const make=(i,h,status="booked",childId=studentId,p=parentId,activity="robotics")=>({...slot(day,h,activity),bookingId:"booking-"+String(i).padStart(12,"0"),revision:"revision-0000000001",childId,parentId:p,bookingStatus:status,createdAt:now-1000,updatedAt:now-1000});
test("B4 shows only owned future Robotics reservations, chronological and without identities",async()=>{
 const state={scope,bookings:[make(1,13,"held-unpaid"),make(2,10),make(3,14,"cancelled"),make(4,11,"booked",other,other),make(5,15,"booked",studentId,parentId,"drone")],commands:[]};
 const account={studentId,accountStatus:"preview-test",stateVersion:"account-v"},child={childId:studentId,parentId,accountStatus:"preview-test",stateVersion:"child-v"};
 const db={get:async(c,id)=>c==="Children"?child:c==="M1StudentAccounts"?account:{environment:"private-preview",stateVersion:"schedule-v",stateJson:JSON.stringify(state)}};
 const args={db,clock:{now:()=>now},studentId,accountId};
 const a=await readUpcomingBookings({...args,parentId});assert.equal(a.items.length,2);assert.equal(a.usedUpcoming,3);assert.equal(a.items[0].startAt,slot(day,10,"robotics").startAt);assert.equal(a.items[0].canModify,false);assert.equal(a.items[1].bookingStatus,"held-unpaid");assert.equal(JSON.stringify(a).includes(other),false);assert.equal(JSON.stringify(a).includes(parentId),false);
 assert.deepEqual(await readUpcomingBookings(args),a);await assert.rejects(()=>readUpcomingBookings({...args,parentId:other}));
 const later=await readUpcomingBookings({...args,clock:{now:()=>slot(day,10,"robotics").startAt}});assert.equal(later.items.length,1);
 state.bookings.push(make(6,16,"booked",studentId,other));await assert.rejects(()=>readUpcomingBookings(args));
});

test("PF11 upcoming bookings parallelize ownership reads while preserving both confirmation rounds",async()=>{
 const account={studentId,accountStatus:"preview-test",stateVersion:"account-v"},child={childId:studentId,parentId,accountStatus:"preview-test",stateVersion:"child-v"};
 const state={scope,bookings:[],commands:[]},events=[],release={};let a=0,b=0;
 const gate=key=>new Promise(resolve=>{release[key]=resolve;});
 const db={get:async c=>{
  if(c==="M1StudentAccounts"){const key="account-"+(++a);events.push(key);await gate(key);return account;}
  if(c==="Children"){const key="child-"+(++b);events.push(key);await gate(key);return child;}
  events.push("schedule");return {environment:"private-preview",stateVersion:"schedule-v",stateJson:JSON.stringify(state)};
 }};
 const run=readUpcomingBookings({db,clock:{now:()=>now},studentId,accountId,parentId});
 const flush=()=>new Promise(setImmediate);await flush();assert.deepEqual(events,["account-1","child-1"]);
 release["account-1"]();await flush();assert.equal(events.length,2);
 release["child-1"]();await flush();assert.deepEqual(events,["account-1","child-1","schedule","account-2","child-2"]);
 release["account-2"]();release["child-2"]();assert.equal((await run).items.length,0);assert.equal(events.at(-1),"schedule");
});
