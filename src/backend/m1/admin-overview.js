// A1: read-only aggregate overview; existing individual staff capability format.
import {createHash,timingSafeEqual} from "node:crypto";
import {createSchedulingRepository} from "./booking/repository.js";
import {businessDay} from "./booking/policy.js";
import {n4} from "./booking/automation-state.js";
import {clean} from "./admin-students.js";
const digest=x=>createHash("sha256").update(x,"utf8").digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const known=["schedule:read","schedule:walk-in","schedule:attendance","schedule:excuse","finance:refund","finance:read","reports:export","accounts:recover"];
const required=["schedule:read","finance:read","reports:export"];
export function resolveOverviewStaff({enabled,roster,key}){
 if(enabled!=="1"||!hex(key)||new Set(Buffer.from(key,"hex")).size<16||typeof roster!=="string"||roster.length>16000)return null;
 try{
  const rows=JSON.parse(roster);if(!Array.isArray(rows)||!rows.length||rows.length>20)return null;
  const ids=new Set(),keys=new Set(),proof=Buffer.from(digest(key),"hex");let match=null;
  for(const r of rows){
   if(!r||Object.keys(r).length!==5||!/^staff-[a-z0-9-]{10,64}$/.test(r.staffId??"")||typeof r.name!=="string"||!r.name.trim()||r.name!==r.name.trim()||r.name.length>80||/[\x00-\x1f\x7f]/.test(r.name)||!hex(r.keyDigest)||typeof r.enabled!=="boolean"||!Array.isArray(r.permissions)||!r.permissions.includes("schedule:read")||r.permissions.some(p=>!known.includes(p))||new Set(r.permissions).size!==r.permissions.length||ids.has(r.staffId)||keys.has(r.keyDigest))return null;
   ids.add(r.staffId);keys.add(r.keyDigest);
   if(timingSafeEqual(proof,Buffer.from(r.keyDigest,"hex"))&&r.enabled&&required.every(p=>r.permissions.includes(p)))match={staffId:r.staffId,displayName:r.name,version:digest(JSON.stringify(r)),permissions:[...r.permissions]};
  }
  return match;
 }catch{return null;}
}
export async function readAdminOverview({db,clock,resolveStaff,includeDirectory=false}){
 const first=await resolveStaff();if(!first)return {ok:false,status:"ADMIN_ACCESS_REQUIRED"};
 const repository=createSchedulingRepository({db,clock:clock.now});
 const readStudents=()=>includeDirectory?db.listPreviewStudents(1):db.countPreviewStudents();
 const [snap,records]=await Promise.all([repository.read(),readStudents()]);
 const students=includeDirectory?records.total:records;
 if(!Number.isSafeInteger(students)||students<0)throw Error("COUNT_UNCONFIRMED");
 // Both first observations must finish before either confirmation begins.
 const [confirmed,fresh]=await Promise.all([readStudents(),repository.read()]);
 const again=includeDirectory?confirmed.total:confirmed;
 const actor=await resolveStaff();
 if(!actor||actor.staffId!==first.staffId||actor.version!==first.version)return {ok:false,status:"ADMIN_ACCESS_REQUIRED"};
 if(again!==students||(includeDirectory&&JSON.stringify(records)!==JSON.stringify(confirmed))||snap.version!==fresh.version||JSON.stringify(snap.state)!==JSON.stringify(fresh.state))return {ok:false,status:"OVERVIEW_CHANGED"};
 const now=clock.now();if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_CLOCK");
 const day=businessDay(now),b=snap.state.bookings.filter(x=>x.activity==="robotics"),wait=n4(snap.state).waitlist.filter(x=>x.activity==="robotics");
 const items=includeDirectory?records.items.map(x=>clean(x,now)):null;
 if(includeDirectory&&(items.length!==Math.min(10,students)||new Set(records.items.map(x=>x.studentId)).size!==items.length||new Set(items.map(x=>x.accountId)).size!==items.length))throw Error("DIRECTORY_UNCONFIRMED");
 return {ok:true,status:"ADMIN_OVERVIEW",...(includeDirectory?{directory:{ok:true,status:"ADMIN_STUDENTS",page:1,total:students,items}}:{}),actor:{staffId:actor.staffId,displayName:actor.displayName,role:"admin"},observedAt:now,metrics:{registeredPreviewAccounts:students,roboticsBookingsToday:b.filter(x=>x.day===day&&x.bookingStatus!=="cancelled").length,upcomingRoboticsBookings:b.filter(x=>x.startAt>now&&x.bookingStatus==="booked").length,attendanceRecordedToday:b.filter(x=>x.day===day&&["attended","checked-out"].includes(x.bookingStatus)).length,waitingListEntries:wait.filter(x=>x.status==="queued"&&x.startAt>now).length,activeWaitlistOffers:wait.filter(x=>x.status==="offered"&&x.expiresAt>now).length}};
}
