// B4: read-only, consistent, owned upcoming Robotics reservations; no membership gate on history reads.
import {createSchedulingRepository} from "./repository.js";
import {isChildId} from "./contract.js";
import {POLICY,canCancel} from "./policy.js";
const ref=x=>typeof x==="string"?x:x?._id??x?.id;
export async function readUpcomingBookings({db,clock,studentId,accountId,parentId}){
 if(!isChildId(studentId)||!/^s1-[a-f0-9]{64}$/.test(accountId??"")||(parentId!==undefined&&!isChildId(parentId)))throw Error("INVALID_BOOKING_IDENTITY");
 async function owner(){
  const [account,child]=await Promise.all([db.get("M1StudentAccounts",accountId),db.get("Children",studentId)]);
  if(account?.studentId!==studentId||account.accountStatus!=="preview-test"||typeof account.stateVersion!=="string")throw Error("INVALID_ACCOUNT");
  if(child&&(child.childId!==studentId||child.accountStatus!=="preview-test"||typeof child.stateVersion!=="string"||!isChildId(ref(child.parentId))))throw Error("INVALID_CHILD");
  const p=child?ref(child.parentId):null;
  if(parentId!==undefined&&p!==parentId)throw Error("INVALID_PARENT");
  return {parentId:p,accountVersion:account.stateVersion,childVersion:child?.stateVersion??null};
 }
 const first=await owner(),repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read();
 const freshOwner=await owner(),fresh=await repo.read();
 if(JSON.stringify(first)!==JSON.stringify(freshOwner)||snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))throw Error("BOOKINGS_CHANGED");
 const now=clock.now();if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_CLOCK");
 const owned=snap.state.bookings.filter(b=>b.childId===studentId&&b.startAt>now&&["booked","held-unpaid"].includes(b.bookingStatus));
 if(owned.some(b=>b.parentId!==first.parentId)||owned.length>POLICY.maxUpcoming)throw Error("INVALID_BOOKING_OWNER_OR_LIMIT");
 const items=owned.filter(b=>b.activity==="robotics").sort((a,b)=>a.startAt-b.startAt).map(b=>({bookingId:b.bookingId,revision:b.revision,day:b.day,startAt:b.startAt,endAt:b.endAt,activity:"robotics",bookingStatus:b.bookingStatus,canModify:b.bookingStatus==="booked"&&canCancel(b.startAt,now)}));
 return {serverNow:now,maxUpcoming:POLICY.maxUpcoming,usedUpcoming:owned.length,items};
}
