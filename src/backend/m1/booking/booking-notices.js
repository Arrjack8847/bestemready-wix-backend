// B8: atomic in-app notices and read-only history. No raw recipient or email send.
import {createSchedulingRepository} from "./repository.js";
import {isChildId} from "./contract.js";
import {n4,emptyN4,queueNotice,digest} from "./automation-state.js";
const kinds=new Set(["booking-confirmed","booking-cancelled","booking-rescheduled","waitlist-accepted","waitlist-offer","reminder"]);
import {DAY,POLICY} from "./policy.js";
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
export function withBookingNotice(s,kind,b,at){
 const a=structuredClone(s.n4??emptyN4());queueNotice(a,kind,b,b.bookingId,at);return {...s,n4:a};
}
// A server-only bounded tick, also invoked on authenticated parent dashboard reads.
// Does not infer attendance, send mail, or alter membership or payment records.
export async function processBookingReminders({db,clock}){
 const repo=createSchedulingRepository({db,clock:clock.now});
 for(let i=0;i<8;i++){
  const snap=await repo.read(),s={...snap.state,n4:structuredClone(snap.state.n4??emptyN4())},now=clock.now(),before=digest(s.n4);
  for(const b of s.bookings)if(b.activity==="robotics"&&b.bookingStatus==="booked"&&b.startAt>now&&b.startAt-now<=DAY)queueNotice(s.n4,"reminder",b,b.revision,now);
  if(digest(s.n4)===before)return true;
  const r=await repo.compareAndSet(snap.version,s);
  if(r.status==="committed")return true;
  if(r.status!=="conflict")return false;
 }
 return false;
}
// N1: show only currently confirmed future reservations with their committed notice.
export function bookingConfirmations(bookings,notices,now){
 const validKinds=new Set(["booking-confirmed","booking-rescheduled","waitlist-accepted"]);
 return bookings.filter(b=>b.activity==="robotics"&&b.bookingStatus==="booked"&&b.startAt>now).flatMap(b=>{
  const matches=notices.filter(n=>validKinds.has(n.kind)&&n.reference===b.bookingId&&n.childId===b.childId&&n.parentId===b.parentId&&n.at===b.createdAt&&n.at<=now);
  if(matches.length>1)throw Error("AMBIGUOUS_CONFIRMATION");
  const n=matches[0];return n?[{id:n.id,bookingId:b.bookingId,kind:n.kind,at:n.at,startAt:b.startAt,endAt:b.endAt}]:[];
 }).sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id));
}
// N2: read-time reminders work without a scheduler or outbound delivery.
// A stable ID is scoped to the current booking revision; do not manufacture a sent timestamp.
export function upcomingReminders(bookings,now){
 const due=bookings.filter(b=>b.activity==="robotics"&&b.bookingStatus==="booked"&&b.startAt>now&&b.startAt-now<=DAY);
 if(due.length>POLICY.maxUpcoming)throw Error("INVALID_UPCOMING_LIMIT");
 return due.map(b=>({id:digest(["reminder",b.childId,b.revision]),bookingId:b.bookingId,startAt:b.startAt,endAt:b.endAt,eligibleAt:Math.max(b.updatedAt,b.startAt-DAY)})).sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id));
}
export async function readBookingHistory({db,clock,studentId,accountId,parentId}){
 if(!isChildId(studentId)||!/^s1-[a-f0-9]{64}$/.test(accountId??"")||(parentId!==undefined&&!isChildId(parentId)))throw Error("INVALID_BOOKING_IDENTITY");
 async function owner(){
  const a=await db.get("M1StudentAccounts",accountId),c=await db.get("Children",studentId);
  if(a?.studentId!==studentId||a.accountStatus!=="preview-test"||typeof a.stateVersion!=="string")throw Error("INVALID_ACCOUNT");
  if(c&&(c.childId!==studentId||c.accountStatus!=="preview-test"||typeof c.stateVersion!=="string"||!isChildId(ref(c.parentId))))throw Error("INVALID_CHILD");
  const p=c?ref(c.parentId):null;if(parentId!==undefined&&p!==parentId)throw Error("INVALID_PARENT");
  return {parentId:p,accountVersion:a.stateVersion,childVersion:c?.stateVersion??null};
 }
 const first=await owner(),repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read(),freshOwner=await owner(),fresh=await repo.read();
 if(JSON.stringify(first)!==JSON.stringify(freshOwner)||snap.version!==fresh.version||digest(snap.state)!==digest(fresh.state))throw Error("BOOKINGS_CHANGED");
 const now=clock.now(),s=snap.state,owned=s.bookings.filter(b=>b.childId===studentId),wait=n4(s).waitlist.filter(w=>w.childId===studentId),notices=n4(s).notices.filter(n=>n.childId===studentId);
 if([...owned,...wait,...notices].some(x=>x.parentId!==first.parentId)||notices.some(n=>n.at>now))throw Error("INVALID_BOOKING_OWNER");
 const robotics=owned.filter(b=>b.activity==="robotics");
 const entries=robotics.sort((a,b)=>b.startAt-a.startAt||a.bookingId.localeCompare(b.bookingId)).map(b=>({bookingId:b.bookingId,day:b.day,startAt:b.startAt,endAt:b.endAt,bookingStatus:b.bookingStatus,updatedAt:b.updatedAt}));
 const messages=[];
 for(const n of notices){
  if(!kinds.has(n.kind))continue;
  const target=n.kind==="waitlist-offer"?wait.find(w=>w.id===n.reference):n.kind==="reminder"?robotics.find(b=>b.revision===n.reference):robotics.find(b=>b.bookingId===n.reference);
  if(!target||target.activity!=="robotics")continue;
  // Suppress stale reminders/offers rather than treating them as actionable.
  if(target.childId!==n.childId||target.parentId!==n.parentId)throw Error("INVALID_NOTICE_OWNER");
  if(n.kind==="reminder"&&(target.bookingStatus!=="booked"||target.startAt<=now||target.startAt-now>DAY||n.at<Math.max(target.updatedAt,target.startAt-DAY)||n.at>=target.startAt))continue;
  if(n.kind==="waitlist-offer"&&(target.status!=="offered"||target.expiresAt<=now))continue;
  messages.push({id:n.id,kind:n.kind,at:n.at,startAt:target.startAt,endAt:target.endAt,expiresAt:n.kind==="waitlist-offer"?target.expiresAt:null});
 }
 messages.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
 return {serverNow:now,total:entries.length,items:entries.slice(0,100),notices:messages.slice(0,50),confirmations:bookingConfirmations(robotics,notices,now),reminders:upcomingReminders(robotics,now)};
}
