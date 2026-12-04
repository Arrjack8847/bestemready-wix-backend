// CI-N3: authenticated student classroom validation, not attendance.
import {activeClassroom} from "./classroom-session.js";
import {classroomCodeMatches} from "./classroom-code.js";
import {effectiveEligibility} from "./automation-state.js";
import {isChildId} from "./contract.js";
const fail=status=>({ok:false,status});
const account=v=>typeof v==="string"&&/^s1-[a-f0-9]{64}$/.test(v);
const code=v=>typeof v==="string"&&/^\d{6}$/.test(v);
const validActor=a=>a&&isChildId(a.childId)&&account(a.accountId);
const sameActor=(a,b)=>validActor(b)&&a.childId===b.childId&&a.accountId===b.accountId&&a.sessionVersion===b.sessionVersion;
export function createClassroomStudentEngine({repository,resolveStudent,readOwner,readEligibility,rate,secret,clock=Date.now}){
 if(typeof secret!=="string"||!/^[a-f0-9]{64}$/.test(secret))throw Error("CLASSROOM_CODE_DISABLED");
 async function validate(plain){
  if(!code(plain))return fail("INVALID_INPUT");
  try{
   const a=await resolveStudent();if(!validActor(a)||typeof a.sessionVersion!=="string"||!a.sessionVersion)return fail("STUDENT_AUTH_REQUIRED");
   const snap=await repository.read(),now=clock(),r=activeClassroom(snap.state,now);
   if(!r?.codeState)return fail("CLASSROOM_NOT_OPEN");
   // Determine reservation from authenticated child and current classroom, never a client ID.
   const b=snap.state.bookings.find(x=>x.childId===a.childId&&x.activity==="robotics"&&x.startAt===r.startAt&&x.endAt===r.endAt&&x.day===r.day&&["booked","attended"].includes(x.bookingStatus));
   if(!b)return fail("CLASSROOM_BOOKING_REQUIRED");
   const o=await readOwner(a.childId,b.parentId);
   if(o?.childId!==a.childId||o.parentId!==b.parentId||o.accountId!==a.accountId)return fail("CLASSROOM_BOOKING_REQUIRED");
   const e=effectiveEligibility(snap.state,o,await readEligibility(o),clock());
   if(e.membership!=="active"||!Number.isSafeInteger(e.validUntil)||e.validUntil<=clock())return fail("MEMBERSHIP_REQUIRED");
   // Independent durable limit, per child across devices, rotations and reopened sessions.
   // Charge all comparisons, including correct ones. No success-refund oracle.
   if(!await rate.reserve("payer","m1-classroom-join-v1:"+a.childId,5,300000))return fail("CLASSROOM_ATTEMPT_LIMIT");
   if(!await rate.reserve("global","m1-classroom-join-v1",120,60000))return fail("CLASSROOM_ATTEMPT_LIMIT");
   const fresh=await resolveStudent();if(!sameActor(a,fresh))return fail("STUDENT_AUTH_REQUIRED");
   const latestOwner=await readOwner(a.childId,b.parentId);
   if(latestOwner?.childId!==o.childId||latestOwner.parentId!==o.parentId||latestOwner.accountId!==o.accountId||latestOwner.stateVersion!==o.stateVersion)return fail("CLASSROOM_CHANGED");
   const latest=await repository.read(),at=clock();
   if(latest.version!==snap.version||at>=e.validUntil||at>=r.endAt)return fail("CLASSROOM_CHANGED");
   if(!classroomCodeMatches({state:latest.state,now:at,sessionId:r.id,plain,secret}))return fail("CLASSROOM_CODE_REFUSED");
   // A successful comparison is not a reusable authorization or proof of attendance.
   return {ok:true,status:"CLASSROOM_CODE_VALIDATED"};
  }catch{return fail("CLASSROOM_UNAVAILABLE");}
 }
 return {validate};
}
