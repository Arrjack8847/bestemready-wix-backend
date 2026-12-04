import {test} from "node:test";
import assert from "node:assert/strict";
import {validateSchedule} from "../src/backend/m1/booking/repository.js";
import {slot,POLICY} from "../src/backend/m1/booking/policy.js";
const child=n=>"qa-j2-"+n.toString(16).padStart(64,"0");
const scope="combined-scheduling-preview-v1";
const day="2026-12-04";
function booking(i,hour=10,activity="robotics",status="booked",owner=1,d=day){
 const s=slot(d,hour,activity);
 return {...s,bookingId:"booking-"+String(i).padStart(16,"0"),revision:"revision-"+String(i).padStart(16,"0"),childId:child(owner),parentId:child(owner+100),bookingStatus:status,createdAt:s.startAt-3600000,updatedAt:s.startAt-3600000};
}
const state=bookings=>({scope,bookings,commands:[]});
test("PF12.5 consecutive slots in either order and separate children remain valid",()=>{
 const rows=[booking(1,11),booking(2,10),booking(3,10,"drone","booked",2)];
 const s=state(rows);assert.equal(validateSchedule(s),JSON.stringify(s));
});
test("PF12.5 rejects cross-activity overlaps for every occupying status; cancelled slots do not occupy",()=>{
 for(const status of ["booked","attended","checked-out","held-unpaid","no-show","excused"]){
  const a=booking(1,10,"robotics",status),b=booking(2,10,"drone");
  assert.throws(()=>validateSchedule(state([a,b])),/OVERLAPPING_BOOKING/);
  assert.throws(()=>validateSchedule(state([b,a])),/OVERLAPPING_BOOKING/);
 }
 assert.doesNotThrow(()=>validateSchedule(state([booking(1,10,"robotics","cancelled"),booking(2,10,"drone")])));
});
test("PF12.5 capacity and duplicate booking IDs still reject independently",()=>{
 const rows=Array.from({length:POLICY.capacityPerActivity+1},(_,i)=>booking(i+1,10,"robotics","booked",i+1));
 assert.throws(()=>validateSchedule(state(rows)),/CAPACITY/);
 assert.throws(()=>validateSchedule(state([booking(1),booking(1,11)])),/DUPLICATE_BOOKING/);
});
test("PF12.5 validates unsorted multi-day historical bookings without changing serialization",()=>{
 const rows=[];
 for(let d=1;d<=12;d++)for(const h of POLICY.openHours)rows.push(booking(rows.length+1,h,"robotics","booked",1,"2026-11-"+String(d).padStart(2,"0")));
 rows.reverse();const s=state(rows);assert.equal(validateSchedule(s),JSON.stringify(s));
 assert.throws(()=>validateSchedule(state([...rows,booking(999,10,"drone","booked",1,"2026-11-01")])),/OVERLAPPING_BOOKING/);
});
