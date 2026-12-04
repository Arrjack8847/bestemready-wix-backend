import {validateLearningAudit,learningAudit} from "./learning-audit.js";
import {validateExtensions,extensions,reservedExtensionSlots} from "./learning-extensions.js";
import {validateManualActions,manualActions} from "./manual-actions.js";
import {validateRefundExecutions} from "../admin-refund-execution.js";
import {validateRefundReviews,reviews} from "./refund-review.js";
import {validateEquipment,equipmentConflict} from "./equipment.js";
import {validateInstructors,instructorConflict} from "./instructors.js";
import {validateClosures,conflictsWithClosures,closures} from "./centre-closures.js";
import {validateCentreCapacity,conflictsWithCapacity,capacityWeek,validateCapacityOverrides,capacityOverrideFor} from "./centre-capacity.js";
import {validateCentreHours} from "./centre-hours.js";
import {validateLearning} from "./learning-state.js";
// Bounded private test aggregate; no automatic migration or production capability.
// Conditional replacement is atomic at one Wix item; never split capacity and child limits into separate writes.
import {randomUUID} from "node:crypto";
import {COLLECTION,validateBooking} from "./contract.js";
import {POLICY,MAX_ROBOTICS_CAPACITY} from "./policy.js";
import {validateN4} from "./automation-state.js";
import {validateN5} from "./staff-state.js";
import {validateCheckins} from "./checkin-state.js";
import {validateClassroomSessions} from "./classroom-session.js";
import {validateDeposits} from "./deposit-state.js";
import {validateDeliveries} from "./notice-delivery.js";
const COMBINED_RECORD="combined-scheduling-preview-v1",COMBINED_SCOPE=COMBINED_RECORD;
const MAX_BYTES=200000,MAX_ROWS=1000;
const empty=scope=>({scope,bookings:[],commands:[]});
const occupying=b=>["booked","attended","checked-out","held-unpaid","no-show","excused"].includes(b.bookingStatus);
export function validateSchedule(s,scope=COMBINED_SCOPE){
 if(s?.scope!==scope||Object.keys(s).some(k=>!["scope","bookings","commands","n4","n5","checkins","noticeDelivery","deposits","closedDeposits","refunds","learning","centreHours","centreCapacity","capacityOverrides","centreClosures","instructors","equipment","refundReviews","refundExecutions","manualBookingActions","learningExtensions","learningAudit","classroomSessions"].includes(k))||!Array.isArray(s.bookings)||s.bookings.length>MAX_ROWS||s.bookings.some(b=>!validateBooking(b)))throw Error("INVALID_SCHEDULE");
 const commands=s.commands??[];
 if(!Array.isArray(commands)||commands.length>2000||commands.some(c=>!c||Object.keys(c).length!==4||!["key","fingerprint","bookingId","at"].every(k=>Object.hasOwn(c,k))||! /^[a-f0-9]{64}$/.test(c.key??"")||! /^[a-f0-9]{64}$/.test(c.fingerprint??"")||typeof c.bookingId!=="string"||!Number.isSafeInteger(c.at)||c.at<=0)||new Set(commands.map(c=>c.key)).size!==commands.length)throw Error("INVALID_COMMANDS");
 const ids=new Set(),intervals=new Map(),slots=new Map();
 for(const b of s.bookings){
  if(ids.has(b.bookingId))throw Error("DUPLICATE_BOOKING");ids.add(b.bookingId);
  if(!occupying(b))continue;
  // validateBooking already enforces hour-aligned, exactly one-hour slots.
  // The same child and numeric start time therefore uniquely identify an overlap,
  // including across activities. Keep cancelled bookings outside this index.
  const key=b.activity+"/"+b.startAt,prior=intervals.get(b.childId)??new Set(),start=Number(b.startAt);
  if(prior.has(start))throw Error("OVERLAPPING_BOOKING");prior.add(start);intervals.set(b.childId,prior);
  const count=(slots.get(key)??0)+1;if(count>(b.activity==="robotics"&&(s.centreCapacity||capacityOverrideFor(s,b))?MAX_ROBOTICS_CAPACITY:POLICY.capacityPerActivity))throw Error("CAPACITY");slots.set(key,count);
 }
 if(commands.some(c=>!ids.has(c.bookingId)))throw Error("ORPHAN_COMMAND");
 validateCentreHours(s);validateCentreCapacity(s);validateCapacityOverrides(s);validateClosures(s);validateInstructors(s);validateEquipment(s);validateN4(s);validateN5(s);validateCheckins(s);validateDeliveries(s);validateDeposits(s);validateRefundReviews(s);validateRefundExecutions(s);validateManualActions(s);validateLearning(s);validateExtensions(s);validateLearningAudit(s);validateClassroomSessions(s);
 const json=JSON.stringify(s);if(Buffer.byteLength(json)>MAX_BYTES)throw Error("SCHEDULE_LIMIT");
 return json;
}
export function createSchedulingRepository({db,newId=randomUUID,clock=Date.now}){
 const scope=COMBINED_SCOPE,recordId=COMBINED_RECORD;
 const storage=db;
 async function read(){
  const row=await storage.get(COLLECTION,recordId);
  if(!row)return {version:null,state:empty(scope)};
  if(row.environment!=="private-preview"||typeof row.stateVersion!=="string"||!row.stateVersion||typeof row.stateJson!=="string"||Buffer.byteLength(row.stateJson)>MAX_BYTES)throw Error("INVALID_SCHEDULE_ROW");
  const state=JSON.parse(row.stateJson);validateSchedule(state,scope);
  const now=clock();if(!Number.isSafeInteger(now)||now<=0||(state.equipment?.updatedAt??0)>now||(state.instructors?.updatedAt??0)>now||(state.centreClosures?.updatedAt??0)>now||(state.centreCapacity?.updatedAt??0)>now||(state.centreHours?.updatedAt??0)>now||(state.refundExecutions??[]).some(x=>x.startedAt>now)||learningAudit(state).some(e=>e.at>now)||extensions(state).some(e=>e.at>now)||manualActions(state).some(a=>a.at>now)||reviews(state).some(r=>r.at>now)||state.bookings.some(b=>b.createdAt>now||b.updatedAt>now)||(state.learning??[]).some(r=>r.authorizedAt>now||r.startedAt>now||r.endedAt>now)||(state.commands??[]).some(c=>c.at>now)||(state.n4?.waitlist??[]).some(w=>w.joinedAt>now||(w.offeredAt!==null&&w.offeredAt>now)))throw Error("FUTURE_RECORD");
  validateClassroomSessions(state,now);validateCapacityOverrides(state,now);
  if(conflictsWithCapacity(state,capacityWeek(state),now))throw Error("ACTIVE_CAPACITY");
  if(conflictsWithClosures(state,closures(state),now))throw Error("ACTIVE_CLOSURE");
  if(instructorConflict(state,now))throw Error("ACTIVE_INSTRUCTOR_CONFLICT");
  if(equipmentConflict(state,now))throw Error("ACTIVE_EQUIPMENT_CONFLICT");
  return {version:row.stateVersion,state};
 }
 return {read,async compareAndSet(expected,state){
  const stateJson=validateSchedule(state,scope),stateVersion=newId(),now=clock();
  if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_CLOCK");
  validateClassroomSessions(state,now);validateCapacityOverrides(state,now);
  if((state.centreCapacity?.updatedAt??0)>now||conflictsWithCapacity(state,capacityWeek(state),now))throw Error("ACTIVE_CAPACITY");
  if((state.centreClosures?.updatedAt??0)>now||conflictsWithClosures(state,closures(state),now))throw Error("ACTIVE_CLOSURE");
  if((state.instructors?.updatedAt??0)>now||instructorConflict(state,now))throw Error("ACTIVE_INSTRUCTOR_CONFLICT");
  if((state.equipment?.updatedAt??0)>now||equipmentConflict(state,now))throw Error("ACTIVE_EQUIPMENT_CONFLICT");
  if(reviews(state).some(r=>r.at>now))throw Error("FUTURE_REFUND_REVIEW");
  if(extensions(state).some(e=>e.at>now))throw Error("FUTURE_EXTENSION");
  const upcoming=new Map();
  for(const b of state.bookings){
   if(b.createdAt>now||b.updatedAt>now)throw Error("FUTURE_RECORD");
   if(!["booked","held-unpaid"].includes(b.bookingStatus)||b.startAt<=now)continue;
   const count=(upcoming.get(b.childId)??0)+1;
   if(count>POLICY.maxUpcoming)throw Error("UPCOMING_LIMIT");
   upcoming.set(b.childId,count);
  }
  if(typeof stateVersion!=="string"||!stateVersion||stateVersion===expected)throw Error("INVALID_VERSION");
  const next={environment:"private-preview",stateVersion,stateJson};
  let won,saved;
  try{won=expected===null?await storage.insert(COLLECTION,recordId,next):await storage.replaceIfVersion(COLLECTION,recordId,expected,next);
   if(won===false)return {status:"conflict"};
   if(won!==true)return {status:"unconfirmed"};
   saved=await storage.get(COLLECTION,recordId);
  }catch{return {status:"unconfirmed"};}
  // Another writer may supersede the revision before readback. Never report an uncertain write as failure or retry it blindly.
  if(saved?.stateVersion!==stateVersion||saved.stateJson!==stateJson)return {status:"unconfirmed"};
  return {status:"committed",version:stateVersion};
 }};
}
