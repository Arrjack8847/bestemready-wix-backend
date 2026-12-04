import {extensionSeats,extensionOverlap} from "./learning-extensions.js";
import {capacityFor} from "./centre-capacity.js";
import {withinCentreHours} from "./centre-hours.js";
// B7: Robotics-only FIFO waitlist, same canonical CAS item, no penalty for expiry.
import {randomUUID} from "node:crypto";
import {createSchedulingRepository} from "./repository.js";
import {POLICY,slot,canBookSlot} from "./policy.js";
import {bookingConflict,overlaps,occupying} from "./booking-rules.js";
import {n4,emptyN4,digest,effectiveEligibility,reservedOffers,hasQueue,queueNotice} from "./automation-state.js";
import {readInitialMembership} from "../membership-status.js";
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const exact=(x,ks)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const owns=(w,o)=>w.childId===o.studentId&&w.parentId===o.parentId&&w.activity==="robotics";
const same=(a,b)=>a.activity===b.activity&&a.startAt===b.startAt;
const active=w=>["queued","offered"].includes(w.status);
const capacity=(s,w)=>s.bookings.filter(b=>occupying(b)&&same(b,w)).length+reservedOffers(s,w)+extensionSeats(s,w);
const copy=s=>({...structuredClone(s),n4:structuredClone(s.n4??emptyN4())});
const show=w=>({id:w.id,day:w.day,startAt:w.startAt,endAt:w.endAt,status:w.status,expiresAt:w.expiresAt});
const limitConflict=(s,w,now)=>extensionOverlap(s,w,w.childId)||s.bookings.some(b=>occupying(b)&&b.childId===w.childId&&overlaps(b,w))?"OVERLAPPING_BOOKING":s.bookings.filter(b=>b.childId===w.childId&&["booked","held-unpaid"].includes(b.bookingStatus)&&b.startAt>now).length>=POLICY.maxUpcoming?"UPCOMING_LIMIT":null;
async function owner({db,studentId,parentId,accountId}){
 const [c,a]=await Promise.all([db.get("Children",studentId),db.get("M1StudentAccounts",accountId)]);
 return c?.childId===studentId&&c.accountStatus==="preview-test"&&ref(c.parentId)===parentId&&a?.studentId===studentId&&a.accountStatus==="preview-test";
}
async function eligibility({db,crypto,clock},s,w,accountId){
 const m=await readInitialMembership({db,crypto,clock,studentId:w.childId,accountId}),at=clock.now();
 const e=effectiveEligibility(s,w,{membership:m.status==="active"&&at<m.expiresAt&&w.endAt<=m.expiresAt?"active":"inactive",deposit:"clear"},at);
 return e.membership!=="active"?"MEMBERSHIP_REQUIRED":e.deposit!=="clear"?"DEPOSIT_REQUIRED":limitConflict(s,w,at);
}
// Resolve other queued students from the authoritative initial grant and family records, never caller data.
async function candidateAccount({db,crypto,clock},w){
 const [p,c]=await Promise.all([db.get("Parents",w.parentId),db.get("PrivacyConsents",w.parentId+"-consent")]);
 if(p?.parentId!==w.parentId||p.accountStatus!=="preview-test"||p.emailVerified!==true||p.email!==w.parentId+"@example.invalid"||ref(c?.parentId)!==w.parentId||c.noticeVersion!=="preview-fictional-v1")return null;
 const consent=Date.parse(typeof c.acceptedAt==="string"?c.acceptedAt:c.acceptedAt?.$date);
 if(!Number.isFinite(consent)||consent>clock.now())return null;
 const row=await db.get("SandboxBillingState","membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",w.childId));
 if(!row||row.environment!=="sandbox-qa")return null;
 const m=JSON.parse(row.stateJson);
 if(m.parentId!==w.parentId||m.studentId!==w.childId||!/^s1-[a-f0-9]{64}$/.test(m.accountId??""))return null;
 return await owner({db,studentId:w.childId,parentId:w.parentId,accountId:m.accountId})?m.accountId:null;
}
async function promote(args,s){
 const {clock}=args,now=clock.now(),a=s.n4;
 for(const w of a.waitlist)if(w.activity==="robotics"&&(w.status==="offered"&&now>=w.expiresAt||w.status==="queued"&&now>=w.startAt))w.status="expired";
 // Stable sort preserves CAS insertion order for equal timestamps.
 const queue=a.waitlist.filter(w=>w.activity==="robotics"&&w.status==="queued").sort((a,b)=>a.joinedAt-b.joinedAt);
 const blocked=new Set();let checked=0;
 for(const w of queue){
  if(blocked.has(w.startAt)||capacity(s,w)>=capacityFor(s,w))continue;
  if((!canBookSlot(w,clock.now())||!withinCentreHours(s,w))){w.status="expired";continue;}
  if(checked++>=16)break;
  try{
   const accountId=await candidateAccount(args,w);
   if(!accountId){blocked.add(w.startAt);continue;}
   if(await eligibility(args,s,w,accountId)){w.status="ineligible";continue;}
   const at=clock.now();if(at<now||(!canBookSlot(w,at)||!withinCentreHours(s,w))){w.status="expired";continue;}
   if(!await owner({db:args.db,studentId:w.childId,parentId:w.parentId,accountId})){blocked.add(w.startAt);continue;}
   const offeredAt=clock.now();if(offeredAt<at||offeredAt>=w.startAt){w.status="expired";continue;}
   w.status="offered";w.offeredAt=offeredAt;w.expiresAt=Math.min(offeredAt+POLICY.offerMs,w.startAt);
   queueNotice(a,"waitlist-offer",w,w.id,offeredAt);
  }catch{blocked.add(w.startAt);} // unresolved first candidate cannot be skipped
 }
}
export async function advanceWaitlist(args){
 const repo=createSchedulingRepository({db:args.db,clock:args.clock.now});
 for(let i=0;i<8;i++){
  const snap=await repo.read(),s=copy(snap.state),before=digest(s);
  await promote(args,s);
  if(digest(s)===before)return true;
  const r=await repo.compareAndSet(snap.version,s);
  if(r.status==="committed")return true;
  if(r.status!=="conflict")return false;
 }return false;
}
export async function dispatchWaitlist(args){
 const {input,db,crypto,clock,parentId,studentId,accountId,authority}=args,action=input?.action;
 const join=action==="parent-waitlist-join",view=action==="parent-waitlist-view",accept=action==="parent-waitlist-accept",decline=action==="parent-waitlist-decline";
 if(!(join||view||accept||decline)||!exact(input,view?["action"]:join?["action","day","hour","requestId"]:["action","offerId"])||(join&&!id(input.requestId))||((accept||decline)&&!id(input.offerId)))return reply(400,"INVALID_INPUT");
 let target;if(join)try{target=slot(input.day,input.hour,"robotics");}catch{return reply(400,"INVALID_SLOT");}
 const authorized=async()=>await authority()===parentId&&await owner(args)&&await authority()===parentId;
 const repo=createSchedulingRepository({db,clock:clock.now}),requestKey=join?digest([parentId,input.requestId]):null;
 const result=(s,status)=>reply(200,status,{waitlist:{serverNow:clock.now(),entries:n4(s).waitlist.filter(w=>owns(w,args)).slice(-100).map(show)}});
 try{
  if(!await authorized())return reply(401,"NOT_AUTHORIZED");
  // Refresh expires old offers and promotes FIFO candidates. No booking is created by a refresh.
  if(!await advanceWaitlist(args))return reply(409,"COMMIT_UNCONFIRMED");
  for(let i=0;i<8;i++){
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   const snap=await repo.read(),s=copy(snap.state),a=s.n4;
   const now=clock.now();
   if(view)return await authorized()?result(s,"WAITLIST_READY"):reply(401,"NOT_AUTHORIZED");
   let w,status;
   if(join){
    const prior=a.waitlist.find(x=>x.requestKey===requestKey);
    if(prior)return owns(prior,args)&&same(prior,target)?result(s,"ALREADY_COMMITTED"):reply(409,"REQUEST_ID_CONFLICT");
    const old=a.waitlist.find(x=>owns(x,args)&&same(x,target)&&active(x));
    if(old)return result(s,"ALREADY_JOINED");
    if((!canBookSlot(target,now)||!withinCentreHours(s,target)))return reply(400,"INVALID_SLOT");
    if(capacity(s,target)<capacityFor(s,target)&&!hasQueue(s,target))return reply(409,"SLOT_AVAILABLE");
    w={...target,id:randomUUID(),childId:studentId,parentId,joinedAt:now,status:"queued",offeredAt:null,expiresAt:null,requestKey};
    const e=await eligibility(args,s,w,accountId);if(e)return reply(409,e);
    if(!await authorized())return reply(401,"NOT_AUTHORIZED");
    w.joinedAt=clock.now();if((!canBookSlot(w,w.joinedAt)||!withinCentreHours(s,w)))return reply(409,"OFFER_CLOSED");
    a.waitlist.push(w);status="JOINED";
   }else{
    w=a.waitlist.find(x=>x.id===input.offerId&&owns(x,args));
    if(!w)return reply(409,"OFFER_CLOSED");
    if(decline&&w.status==="declined"||accept&&w.status==="accepted")return result(s,"ALREADY_COMMITTED");
    if(decline){
     if(!active(w))return reply(409,"OFFER_CLOSED");
     w.status="declined";status="DECLINED";
    }else{
     if(w.status!=="offered"||now>=w.expiresAt||(!canBookSlot(w,now)||!withinCentreHours(s,w)))return reply(409,"OFFER_CLOSED");
     const e=await eligibility(args,s,w,accountId);if(e)return reply(409,e);
     if(!await authorized())return reply(401,"NOT_AUTHORIZED");
     const at=clock.now();if(at<now||at>=w.expiresAt||(!canBookSlot(w,at)||!withinCentreHours(s,w)))return reply(409,"OFFER_CLOSED");
     if(capacity(s,w)>capacityFor(s,w)||s.bookings.some(b=>b.bookingId===w.id))return reply(409,"COMMIT_UNCONFIRMED");
     w.status="accepted";s.bookings.push({bookingId:w.id,childId:studentId,parentId,day:w.day,activity:w.activity,startAt:w.startAt,endAt:w.endAt,bookingStatus:"booked",revision:randomUUID(),createdAt:at,updatedAt:at});status="ACCEPTED";queueNotice(a,"waitlist-accepted",w,w.id,at);
    }
   }
   if(!await authorized())return reply(401,"NOT_AUTHORIZED");
   if(accept&&clock.now()>=w.expiresAt)return reply(409,"OFFER_CLOSED");
   const saved=await repo.compareAndSet(snap.version,s);
   if(saved.status==="conflict")continue;
   const fresh=await repo.read(),confirmed=n4(fresh.state).waitlist.find(x=>x.id===w.id&&owns(x,args));
   if(!confirmed||!await authorized()||(join?confirmed.requestKey!==requestKey:confirmed.status!==w.status))return reply(409,"COMMIT_UNCONFIRMED");
   if(decline)try{await advanceWaitlist(args);}catch{}
   return result(fresh.state,status);
  }
  return reply(409,"BOOKING_BUSY");
 }catch{return reply(503,"SCHEDULING_UNAVAILABLE");}
}
