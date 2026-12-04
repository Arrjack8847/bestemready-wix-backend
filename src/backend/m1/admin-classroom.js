// CI-N5: private QA staff classroom control and live roster projection.
import {classroomContext} from "./admin-checkins.js";
import {activeClassroom,classroomSummary,classroomSessions} from "./booking/classroom-session.js";
import {createSchedulingRepository} from "./booking/repository.js";
import {businessDay,dayStart,HOUR,POLICY,slot,isQaNoonSlot,MAX_ROBOTICS_CAPACITY} from "./booking/policy.js";
import {staffAudit} from "./booking/staff-state.js";
import {capacityFor,capacityOverrides,capacityOverrideFor,occupiedCapacityKeys} from "./booking/centre-capacity.js";
import {randomUUID} from "node:crypto";
import {remainingSeats} from "./booking/booking-rules.js";
import {reservedOffers} from "./booking/automation-state.js";
import {extensionSeats} from "./booking/learning-extensions.js";
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=status=>({ok:false,status});
export async function dispatchAdminClassroom({input,db,clock,resolveStaff,membershipCryptoFor}){
 const action=input?.action;
 if(action==="classroom-capacity"?(!exact(input,["action","startAt","limit","expectedRevision","expectedLimit"])||!Number.isSafeInteger(input.startAt)||input.startAt<=0||![input.limit,input.expectedLimit].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_ROBOTICS_CAPACITY)||!(input.expectedRevision===null||id(input.expectedRevision))):action==="classroom-status"?!exact(input,["action"]):action==="classroom-open"?(!exact(input,["action","startAt"])||!Number.isSafeInteger(input.startAt)||input.startAt<=0):action==="classroom-close"?(!exact(input,["action","sessionId"])||!id(input.sessionId)):action==="classroom-issue"?(!exact(input,["action","sessionId","expectedGeneration"])||!id(input.sessionId)||!Number.isInteger(input.expectedGeneration)||input.expectedGeneration<0||input.expectedGeneration>20):true)return fail("INVALID_INPUT");
 try{
  const actor=await resolveStaff();
  if(!actor||!actor.permissions?.includes("schedule:attendance"))return fail("ADMIN_ACCESS_REQUIRED");
  const currentActor=async()=>{const fresh=await resolveStaff();return fresh?.staffId===actor.staffId&&fresh.version===actor.version&&fresh.permissions?.includes("schedule:attendance")?fresh:null;};
  if(action==="classroom-capacity"){
   const repository=createSchedulingRepository({db,clock:clock.now});
   for(let attempt=0;attempt<4;attempt++){
    const snap=await repository.read(),now=clock.now(),day=businessDay(now),hour=Math.floor((now-dayStart(day))/HOUR);
    if(!POLICY.openHours.includes(hour)&&!isQaNoonSlot(day,hour,"robotics"))return fail("CLASSROOM_NOT_CURRENT");
    const target=slot(day,hour,"robotics");
    if(target.startAt!==input.startAt)return fail("CLASSROOM_NOT_CURRENT");
    const prior=capacityOverrideFor(snap.state,target);
    if((prior?.revision??null)!==input.expectedRevision||capacityFor(snap.state,target)!==input.expectedLimit)return fail("CLASSROOM_CHANGED");
    const auth=await currentActor(),at=clock.now();
    if(!auth)return fail("ADMIN_ACCESS_REQUIRED");
    if(at<now||at>=target.endAt)return fail("CLASSROOM_NOT_CURRENT");
    if(capacityFor(snap.state,target)===input.limit)return {ok:true,status:"CLASSROOM_CAPACITY_SAVED",startAt:target.startAt,limit:input.limit,revision:prior?.revision??null};
    const grandfathered=occupiedCapacityKeys(snap.state,target);
    const row={startAt:target.startAt,limit:input.limit,revision:randomUUID(),staffId:auth.staffId,updatedAt:at,grandfathered:grandfathered.length>input.limit?grandfathered:[]};
    const next={...snap.state,capacityOverrides:[...capacityOverrides(snap.state).filter(x=>x.startAt!==target.startAt),row]};
    const saved=await repository.compareAndSet(snap.version,next);
    if(saved.status==="conflict")continue;
    if(saved.status!=="committed")return fail("COMMIT_UNCONFIRMED");
    if(!await currentActor())return fail("ADMIN_ACCESS_REQUIRED");
    return {ok:true,status:"CLASSROOM_CAPACITY_SAVED",startAt:target.startAt,limit:row.limit,revision:row.revision};
   }
   return fail("CLASSROOM_CHANGED");
  }
  if(action!=="classroom-status"){
   const ctx=classroomContext({db,clock,crypto:await membershipCryptoFor(),resolveStaff:currentActor});
   const result=action==="classroom-open"?await ctx.lifecycle.open(null,input.startAt):action==="classroom-close"?await ctx.lifecycle.close(null,input.sessionId):await ctx.codes.issue(null,{sessionId:input.sessionId,expectedGeneration:input.expectedGeneration});
   return result.status==="STAFF_REQUIRED"?fail("ADMIN_ACCESS_REQUIRED"):result;
  }
  const repository=createSchedulingRepository({db,clock:clock.now}),snap=await repository.read(),now=clock.now(),day=businessDay(now),hour=Math.floor((now-dayStart(day))/HOUR);
  const currentSlot=(POLICY.openHours.includes(hour)||isQaNoonSlot(day,hour,"robotics"))?slot(day,hour,"robotics"):null;
  const r=activeClassroom(snap.state,now);
  const audit=staffAudit(snap.state),releases=new Map(audit.filter(a=>a.kind==="reservation-released").map(a=>[a.bookingId,a]));
  const bookings=currentSlot?snap.state.bookings.filter(b=>b.activity==="robotics"&&b.startAt===currentSlot.startAt&&b.endAt===currentSlot.endAt&&(b.bookingStatus!=="cancelled"||releases.has(b.bookingId))):[];
  const active=bookings.filter(b=>b.bookingStatus!=="cancelled");
  const capacity=currentSlot?{limit:capacityFor(snap.state,currentSlot),occupied:active.length+reservedOffers(snap.state,currentSlot)+extensionSeats(snap.state,currentSlot),available:remainingSeats(snap.state,currentSlot),reserved:active.filter(b=>["booked","held-unpaid"].includes(b.bookingStatus)).length,present:active.filter(b=>b.bookingStatus==="attended").length,released:bookings.length-active.length,graceEndsAt:r?Math.min(r.endAt,Math.max(r.startAt,r.openedAt)+15*60000):null}:null;
  // SC5: reconciliation is a read-only projection, not a second attendance ledger.
  const ended=classroomSessions(snap.state).filter(x=>x.closedAt!==null||x.endAt<=now).sort((a,b)=>b.startAt-a.startAt)[0];
  let lastClosure=null;
  if(ended){
   const rows=snap.state.bookings.filter(b=>b.activity==="robotics"&&b.startAt===ended.startAt&&b.endAt===ended.endAt&&(b.bookingStatus!=="cancelled"||releases.has(b.bookingId)));
   const attendedIds=new Set(audit.filter(a=>["verified-check-in","manual-attendance"].includes(a.kind)).map(a=>a.bookingId));
   lastClosure={sessionId:ended.id,startAt:ended.startAt,endAt:ended.endAt,closedAt:ended.closedAt??ended.endAt,reason:ended.closedAt!==null&&ended.closedAt<ended.endAt?"manual":"expired",recorded:rows.filter(b=>attendedIds.has(b.bookingId)).length,unconfirmed:rows.filter(b=>["booked","held-unpaid"].includes(b.bookingStatus)).length,released:rows.filter(b=>releases.has(b.bookingId)).length,noShows:rows.filter(b=>b.bookingStatus==="no-show").length,excused:rows.filter(b=>b.bookingStatus==="excused").length};
  }
  const children=new Map();
  const items=await Promise.all(bookings.map(async b=>{
   if(!children.has(b.childId))children.set(b.childId,db.get("Children",b.childId));
   const child=await children.get(b.childId);
   const name=child?.childId===b.childId&&typeof child.name==="string"&&child.name.trim()&&child.name.length<=120?child.name.trim():null;
   const attended=audit.find(a=>a.bookingId===b.bookingId&&["manual-attendance","verified-check-in"].includes(a.kind));
   return {bookingId:b.bookingId,studentId:b.childId,name,status:releases.has(b.bookingId)?"reservation-released":b.bookingStatus,checkedInAt:attended?.at??null};
  }));
  // Independent final authority checks run concurrently; neither is removed.
  const [fresh,verifiedActor]=await Promise.all([repository.read(),currentActor()]);
  const observedAt=clock.now();
  if(!verifiedActor)return fail("ADMIN_ACCESS_REQUIRED");
  if(fresh.version!==snap.version||observedAt<now||businessDay(observedAt)!==day||Math.floor((observedAt-dayStart(day))/HOUR)!==hour)return fail("CLASSROOM_CHANGED");
  return {ok:true,status:"ADMIN_CLASSROOM",observedAt,slot:currentSlot?{startAt:currentSlot.startAt,endAt:currentSlot.endAt}:null,session:r?classroomSummary(r):null,items,capacity,lastClosure,capacityRevision:currentSlot?(capacityOverrideFor(snap.state,currentSlot)?.revision??null):null};
 }catch{return fail("CLASSROOM_UNAVAILABLE");}
}
