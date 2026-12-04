import {withBookingNotice} from "./booking-notices.js";
// B5: release capacity and retain cancellation/replay evidence in the canonical CAS aggregate.
import {createHash,randomUUID} from "node:crypto";
import {createSchedulingRepository} from "./repository.js";
import {canCancel} from "./policy.js";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
const projection=b=>({bookingId:b.bookingId,day:b.day,startAt:b.startAt,endAt:b.endAt,activity:b.activity,bookingStatus:b.bookingStatus});
export async function cancelParentBooking({input,db,clock,parentId,studentId,accountId,authority}){
 if(!exact(input,["action","bookingId","revision","requestId"])||input.action!=="parent-booking-cancel"||![input.bookingId,input.revision,input.requestId].every(id))return reply(400,"INVALID_INPUT");
 const repo=createSchedulingRepository({db,clock:clock.now});
 const key=hash([parentId,input.requestId]),fingerprint=hash(["cancel",studentId,input.bookingId,input.revision,null,null,null]);
 async function owns(){
  if(await authority()!==parentId)return false;
  const [child,account]=await Promise.all([db.get("Children",studentId),db.get("M1StudentAccounts",accountId)]);
  return child?.childId===studentId&&ref(child.parentId)===parentId&&child.accountStatus==="preview-test"&&account?.studentId===studentId&&account.accountStatus==="preview-test"&&await authority()===parentId;
 }
 const find=s=>s.bookings.find(b=>b.bookingId===input.bookingId&&b.childId===studentId&&b.parentId===parentId&&b.activity==="robotics");
 async function replay(s){
  const cmd=s.commands?.find(c=>c.key===key);
  if(!cmd)return null;
  if(cmd.fingerprint!==fingerprint)return reply(409,"REQUEST_ID_CONFLICT");
  const b=find(s);
  if(!b||cmd.bookingId!==b.bookingId||b.bookingStatus!=="cancelled"||!await owns())return reply(409,"COMMIT_UNCONFIRMED");
  return reply(200,"ALREADY_COMMITTED",{booking:projection(b)});
 }
 try{
  for(let i=0;i<8;i++){
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const snap=await repo.read(),s=snap.state;
   const prior=await replay(s);if(prior)return prior;
   const b=find(s);
   if(!b||b.revision!==input.revision||b.bookingStatus!=="booked")return reply(409,"BOOKING_CHANGED");
   const now=clock.now();if(!canCancel(b.startAt,now))return reply(409,"CANCELLATION_CLOSED");
   if(!await owns())return reply(401,"NOT_AUTHORIZED");
   const at=clock.now();if(at<now||!canCancel(b.startAt,at))return reply(409,"CANCELLATION_CLOSED");
   const next={...b,bookingStatus:"cancelled",revision:randomUUID(),updatedAt:at};
   const result=await repo.compareAndSet(snap.version,withBookingNotice({...s,bookings:s.bookings.map(x=>x.bookingId===b.bookingId?next:x),commands:[...(s.commands??[]),{key,fingerprint,bookingId:b.bookingId,at}]},"booking-cancelled",next,at));
   if(result.status==="conflict")continue;
   return await replay((await repo.read()).state)??reply(409,"COMMIT_UNCONFIRMED");
  }
  return reply(409,"BOOKING_BUSY");
 }catch{return reply(503,"SCHEDULING_UNAVAILABLE");}
}
