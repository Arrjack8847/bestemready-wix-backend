// B2: same canonical aggregate, one CAS for booking and replay receipt. No new payment.
import {createHash,randomUUID} from "node:crypto";
import {createSchedulingRepository} from "./repository.js";
import {POLICY,slot,canBookSlot,businessDay} from "./policy.js";
import {effectiveEligibility,hasQueue,reservedOffers} from "./automation-state.js";
import {readInitialMembership} from "../membership-status.js";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const occupying=b=>b.bookingStatus!=="cancelled";
const projection=b=>({bookingId:b.bookingId,day:b.day,startAt:b.startAt,endAt:b.endAt,activity:b.activity,bookingStatus:b.bookingStatus});
export async function createParentBooking({input,db,crypto,clock,parentId,studentId,accountId,authority}){
 if(!exact(input,["action","day","hour","requestId"])||input.action!=="parent-booking-create"||typeof input.requestId!=="string"||! /^[a-zA-Z0-9_-]{16,128}$/.test(input.requestId))return reply(400,"INVALID_INPUT");
 let target;try{target=slot(input.day,input.hour,"robotics");}catch{return reply(400,"INVALID_SLOT");}
 const repo=createSchedulingRepository({db,clock:clock.now});
 const key=hash([parentId,input.requestId]),fingerprint=hash(["book",studentId,null,null,input.day,input.hour,"robotics"]);
 async function owns(){
  if(await authority()!==parentId)return false;
  const child=await db.get("Children",studentId),account=await db.get("M1StudentAccounts",accountId);
  return child?.childId===studentId&&ref(child.parentId)===parentId&&child.accountStatus==="preview-test"&&account?.studentId===studentId&&account.accountStatus==="preview-test"&&await authority()===parentId;
 }
 async function replay(state){
  const r=state.commands?.find(c=>c.key===key);
  if(!r)return null;
  if(r.fingerprint!==fingerprint)return reply(409,"REQUEST_ID_CONFLICT");
  const b=state.bookings.find(b=>b.bookingId===r.bookingId&&b.childId===studentId&&b.parentId===parentId);
  if(!b||!await owns())return reply(409,"COMMIT_UNCONFIRMED");
  return reply(200,"ALREADY_COMMITTED",{booking:projection(b)});
 }
 try{
  for(let i=0;i<8;i++){
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const snap=await repo.read(),s=snap.state;
   const prior=await replay(s);if(prior)return prior;
   const membership=await readInitialMembership({db,crypto,clock,studentId,accountId});
   const now=clock.now(),eligibility=effectiveEligibility(s,{childId:studentId,parentId},{membership:membership.status==="active"?"active":"inactive",deposit:"clear"},now);
   if(eligibility.membership!=="active"||target.endAt>membership.expiresAt)return reply(403,"MEMBERSHIP_REQUIRED");
   if(eligibility.deposit!=="clear")return reply(403,"DEPOSIT_REQUIRED");
   if(!canBookSlot(target,now))return reply(400,"INVALID_SLOT");
   const others=s.bookings.filter(occupying);
   if(others.some(b=>b.childId===studentId&&b.startAt<target.endAt&&target.startAt<b.endAt))return reply(409,"OVERLAPPING_BOOKING");
   if(others.filter(b=>b.childId===studentId&&["booked","held-unpaid"].includes(b.bookingStatus)&&b.startAt>now).length>=POLICY.maxUpcoming)return reply(409,"UPCOMING_LIMIT");
   if(hasQueue(s,target)||others.filter(b=>b.activity===target.activity&&b.startAt===target.startAt).length+reservedOffers(s,target)>=POLICY.capacityPerActivity)return reply(409,"SLOT_FULL");
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const final=await readInitialMembership({db,crypto,clock,studentId,accountId});
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const at=clock.now();
   if(final.status!=="active"||at>=final.expiresAt||target.endAt>final.expiresAt)return reply(403,"MEMBERSHIP_REQUIRED");
   if(at<now||businessDay(at)!==businessDay(now)||!canBookSlot(target,at))return reply(409,"SLOT_CHANGED");
   if(effectiveEligibility(s,{childId:studentId,parentId},{membership:"active",deposit:"clear"},at).deposit!=="clear")return reply(403,"DEPOSIT_REQUIRED");
   const b={...target,bookingId:randomUUID(),childId:studentId,parentId,revision:randomUUID(),bookingStatus:"booked",createdAt:at,updatedAt:at};
   const result=await repo.compareAndSet(snap.version,{...s,bookings:[...s.bookings,b],commands:[...(s.commands??[]),{key,fingerprint,bookingId:b.bookingId,at}]});
   if(result.status==="conflict")continue;
   const confirmed=await replay((await repo.read()).state);
   return confirmed??reply(409,"COMMIT_UNCONFIRMED");
  }
  return reply(409,"BOOKING_BUSY");
 }catch{return reply(503,"SCHEDULING_UNAVAILABLE");}
}
