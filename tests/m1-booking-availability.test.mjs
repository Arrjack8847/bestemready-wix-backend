import {createAvailabilitySeatReader,remainingSeats} from "../src/backend/m1/booking/booking-rules.js";
import {defaultCapacityWeek} from "../src/backend/m1/booking/centre-capacity.js";
import {test} from "node:test";import assert from "node:assert/strict";import {projectAvailability,readBookingAvailability} from "../src/backend/m1/booking-availability.js";import {emptyN4} from "../src/backend/m1/booking/automation-state.js";
import {slot,businessDay} from "../src/backend/m1/booking/policy.js";
const now=Date.parse("2026-12-04T09:00:00+08:00"),day=businessDay(now),child="qa-j2-"+"a".repeat(64),parent="qa-j2-"+"b".repeat(64),scope="combined-scheduling-preview-v1";
const make=(i,activity="robotics",status="booked")=>({...slot(day,10,activity),bookingId:"booking-"+String(i).padStart(12,"0"),revision:"revision-0000000000",childId:"qa-j2-"+i.toString(16).padStart(64,"0"),parentId:parent,bookingStatus:status,createdAt:now-1000,updatedAt:now-500});
const active={status:"active",expiresAt:now+86400000};
test("B1 existing operating hours, Robotics-only capacity, queued and offered seats",()=>{const state={scope,bookings:[make(1),make(2,"drone"),make(3,"robotics","cancelled")]};let a=projectAvailability(state,now,active);assert.equal(a.days.length,8);assert.equal(a.days[0].slots[0].remaining,4);assert.equal(a.days[0].slots[0].withinMembership,true);assert.equal(a.days[2].slots[0].withinMembership,false);assert.deepEqual(a.days[0].slots.map(x=>x.hour),[10,11,13,14,15,16,17,19,20,21]);assert.equal(JSON.stringify(a).includes(child),false);const w={...slot(day,10,"robotics"),id:"waitlist-0000000001",childId:child,parentId:parent,joinedAt:now-10000,offeredAt:now-5000,expiresAt:now-5000+1800000,status:"offered",requestKey:"a".repeat(64)};state.n4={...emptyN4(),waitlist:[w]};assert.equal(projectAvailability(state,now,active).days[0].slots[0].remaining,3);state.n4.waitlist[0]={...w,status:"queued",offeredAt:null,expiresAt:null};assert.equal(projectAvailability(state,now,active).days[0].slots[0].remaining,0);assert.equal(projectAvailability({scope,bookings:[]},now,{status:"expired",expiresAt:now}).days[0].slots[0].withinMembership,false);assert.throws(()=>projectAvailability({scope,bookings:[1,2,3,4,5,6].map(i=>make(i))},now,active));});
test("B1 only future slots; malformed schedule fails instead of empty fallback",()=>{const a=projectAvailability({scope,bookings:[]},now+3600000,active);assert.equal(a.days[0].slots[0].hour,11);assert.throws(()=>projectAvailability({scope:"wrong",bookings:[]},now,active));});
test("B1 read-only canonical collection and consistent snapshot",async()=>{let calls=0;const db={get:async(c,id)=>{if(c==="NizarSchedulingPreview"){assert.equal(id,scope);calls++;return null;}assert.equal(c,"SandboxBillingState");return null;}};const a=await readBookingAvailability({db,crypto:{identityDigest:()=>"a".repeat(64)},clock:{now:()=>now},studentId:child,accountId:"s1-"+"a".repeat(64)});assert.equal(calls,2);assert.equal(a.membershipStatus,"not_enrolled");assert.equal(a.days[0].slots[0].remaining,5);});

test("PF5 indexed availability matches canonical seat rules for bookings, offers, queues, extensions and custom capacity",()=>{
 const target=slot(day,11,"robotics"),queued=slot(day,13,"robotics"),other=slot(day,10,"drone"),week=defaultCapacityWeek();
 for(const d of week)d[1]=3;
 const b={...make(1,"robotics","attended")};
 const state={scope,bookings:[b,{...make(2),...target},{...make(3,"robotics","cancelled"),...target},make(4,"drone")],
  n4:{...emptyN4(),waitlist:[{...target,id:"offer",status:"offered"},{...queued,id:"queued",status:"queued"}]},
  learningExtensions:[{bookingId:b.bookingId,previousEnd:b.endAt}],centreCapacity:{week}};
 const indexed=createAvailabilitySeatReader(state);
 for(const s of [slot(day,10,"robotics"),target,queued,other,slot(day,14,"robotics")])assert.equal(indexed(s),remainingSeats(state,s));
 assert.equal(indexed(target),0);assert.equal(indexed(queued),0);
});
test("PF5 indexed projection preserves over-capacity rejection and queued-slot precedence",()=>{
 const target=slot(day,10,"robotics"),state={scope,bookings:Array.from({length:6},(_,i)=>make(i+1))};
 assert.throws(()=>createAvailabilitySeatReader(state)(target),/INVALID_CAPACITY/);
 state.n4={...emptyN4(),waitlist:[{...target,status:"queued"}]};
 assert.equal(createAvailabilitySeatReader(state)(target),0);assert.equal(remainingSeats(state,target),0);
});
test("PF5 booking records are indexed once rather than scanned for every visible slot",()=>{
 let iterations=0;
 const bookings=[make(1),make(2,"drone"),make(3,"robotics","cancelled")];
 const state={scope,bookings:{*[Symbol.iterator](){for(const b of bookings){iterations++;yield b;}}}};
 const seats=createAvailabilitySeatReader(state);
 for(let i=0;i<100;i++)assert.equal(seats(slot(day,10,"robotics")),4);
 assert.equal(iterations,bookings.length);
});
test("PF5 live availability still refuses a changed scheduling version",async()=>{
 let calls=0;const db={get:async(c)=>c==="NizarSchedulingPreview"?{environment:"private-preview",stateVersion:"v"+(++calls),stateJson:JSON.stringify({scope,bookings:[],commands:[]})}:null};
 await assert.rejects(readBookingAvailability({db,crypto:{identityDigest:()=>"a".repeat(64)},clock:{now:()=>now},studentId:child,accountId:"s1-"+"a".repeat(64)}),/SCHEDULE_CHANGED/);
 assert.equal(calls,2);
});
