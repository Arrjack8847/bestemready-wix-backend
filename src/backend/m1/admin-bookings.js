import {capacityFor} from "./booking/centre-capacity.js";
import {withinCentreHours} from "./booking/centre-hours.js";
import {codes} from "./booking/checkin-state.js";
import {nicknameRecordId,normalizeNickname} from "./student-registration.js";
import {extensionSeats} from "./booking/learning-extensions.js";
// A4: protected, read-only Robotics schedule projection from the canonical Wix aggregate.
import {createSchedulingRepository} from "./booking/repository.js";
import {POLICY,dayStart,slot} from "./booking/policy.js";
import {n4} from "./booking/automation-state.js";
const statuses=["all","booked","cancelled","attended","no-show","excused","checked-out","held-unpaid"];
const fail=status=>({ok:false,status});
export async function dispatchAdminBookings({input,db,clock,resolveStaff,membershipCryptoFor}){
 const actor=await resolveStaff();if(!actor)return fail("ADMIN_ACCESS_REQUIRED");
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==4||input.action!=="bookings"||!statuses.includes(input.filter)||!Number.isInteger(input.page)||input.page<1||input.page>100||!Object.hasOwn(input,"day"))return fail("INVALID_INPUT");
 try{dayStart(input.day);}catch{return fail("INVALID_INPUT");}
 try{
  const repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read();
  const observedAt=clock.now();if(!Number.isSafeInteger(observedAt)||observedAt<=0)throw Error("INVALID_CLOCK");
  const bookings=snap.state.bookings.filter(b=>b.activity==="robotics"&&b.day===input.day),wait=n4(snap.state).waitlist.filter(w=>w.activity==="robotics"&&w.day===input.day);
  const slots=POLICY.openHours.map(hour=>{
   const {startAt,endAt}=slot(input.day,hour,"robotics"),occupied=bookings.filter(b=>b.startAt===startAt&&b.bookingStatus!=="cancelled").length+extensionSeats(snap.state,{activity:"robotics",startAt}),reserved=wait.filter(w=>w.startAt===startAt&&w.status==="offered").length;
   const capacity=capacityFor(snap.state,{day:input.day,activity:"robotics",startAt}),open=withinCentreHours(snap.state,{day:input.day,startAt,activity:"robotics"});
   return {startAt,endAt,capacity,occupied,reserved,remaining:Math.max(0,capacity-occupied-reserved),open,queued:wait.filter(w=>w.startAt===startAt&&w.status==="queued").length};
  });
  const matched=bookings.filter(b=>input.filter==="all"||b.bookingStatus===input.filter).sort((a,b)=>a.startAt-b.startAt||a.bookingId.localeCompare(b.bookingId));
  const page=matched.slice((input.page-1)*10,input.page*10),identity=new Map();
  const crypto=membershipCryptoFor&&page.length?await membershipCryptoFor():null;
  const ref=x=>typeof x==="string"?x:x?._id??x?.id;
  const nicknameFor=async b=>{
   if(!crypto)return null;
   try{
    const [child,grant]=await Promise.all([db.get("Children",b.childId),db.get("SandboxBillingState","membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",b.childId))]);
    if(child?.childId!==b.childId||child.accountStatus!=="preview-test"||ref(child.parentId)!==b.parentId||grant?.environment!=="sandbox-qa")return null;
    const m=JSON.parse(grant.stateJson);
    if(m.scope!=="m1-initial-membership-v1"||m.studentId!==b.childId||m.parentId!==b.parentId||!/^s1-[a-f0-9]{64}$/.test(m.accountId??""))return null;
    const a=await db.get("M1StudentAccounts",m.accountId);
    return a?.studentId===b.childId&&a.accountStatus==="preview-test"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(a.nickname??"")&&a.nicknameKey===normalizeNickname(a.nickname)&&nicknameRecordId(a.nicknameKey)===m.accountId?a.nickname:null;
   }catch{return null;}
  };
  for(const b of page){const key=b.childId+"/"+b.parentId;if(!identity.has(key))identity.set(key,nicknameFor(b));}
  const items=await Promise.all(page.map(async b=>{
   const c=codes(snap.state).find(c=>c.bookingId===b.bookingId&&c.status!=="revoked");
   return {bookingId:b.bookingId,studentId:b.childId,startAt:b.startAt,endAt:b.endAt,status:b.bookingStatus,nickname:await identity.get(b.childId+"/"+b.parentId),checkinStatus:c?(c.status==="issued"&&observedAt>=c.expiresAt?"expired":c.status):null};
  }));
  const fresh=await repo.read(),again=await resolveStaff();
  if(!again||again.staffId!==actor.staffId||again.version!==actor.version)return fail("ADMIN_ACCESS_REQUIRED");
  if(snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))return fail("BOOKINGS_CHANGED");
  return {ok:true,status:"ADMIN_BOOKINGS",day:input.day,page:input.page,observedAt,total:matched.length,slots,items};
 }catch{return fail("BOOKINGS_UNAVAILABLE");}
}
