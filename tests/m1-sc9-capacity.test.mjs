import {test} from "node:test";
import assert from "node:assert/strict";
import {capacityFor,defaultCapacityWeek,validCapacityWeek,conflictsWithCapacity} from "../src/backend/m1/booking/centre-capacity.js";
import {remainingSeats,bookingConflict} from "../src/backend/m1/booking/booking-rules.js";
import {validateSchedule} from "../src/backend/m1/booking/repository.js";
import {slot} from "../src/backend/m1/booking/policy.js";
const now=Date.parse("2026-12-04T09:00:00+08:00"),target=slot("2026-12-04",10,"robotics");
const week=defaultCapacityWeek();week[4][0]=15;week[4][1]=0;
const b=i=>({...target,bookingId:"booking-"+String(i).padStart(16,"0"),revision:"revision-"+String(i).padStart(16,"0"),childId:"qa-j2-"+i.toString(16).padStart(64,"0"),parentId:"qa-j2-"+"f".repeat(64),bookingStatus:"booked",createdAt:now,updatedAt:now});
const state={scope:"combined-scheduling-preview-v1",commands:[],bookings:Array.from({length:8},(_,i)=>b(i+1)),centreCapacity:{revision:"revision-0000000001",staffId:"staff-reviewer-00001",updatedAt:now,week}};
test("SC9 accepts configured seats beyond five through schedule validation and admission",()=>{
 assert.equal(validCapacityWeek(week),true);assert.equal(capacityFor(state,target),15);assert.doesNotThrow(()=>validateSchedule(state));assert.equal(conflictsWithCapacity(state,week,now),false);assert.equal(remainingSeats(state,target),7);
 assert.equal(remainingSeats({...state,bookings:Array.from({length:15},(_,i)=>b(i+1))},target),0);
 assert.equal(remainingSeats(state,slot("2026-12-04",11,"robotics")),0);
 assert.equal(bookingConflict(state,slot("2026-12-04",11,"robotics"),"new",now),"SLOT_FULL");
 const lower=structuredClone(week);lower[4][0]=7;assert.equal(conflictsWithCapacity(state,lower,now),true);
 for(const invalid of [-1,1.5,1001]){const w=structuredClone(week);w[4][0]=invalid;assert.equal(validCapacityWeek(w),false);}
});
