import {createParentBooking} from "./booking/create-booking.js";
import {cancelParentBooking} from "./booking/cancel-booking.js";
import {rescheduleParentBooking} from "./booking/reschedule-booking.js";
import {dispatchWaitlist,advanceWaitlist} from "./booking/waitlist.js";
import {studentNotificationCentre} from "./notification-centre.js";
import {studentAcademicNotices} from "./academic-notices.js";
import {studentCertificates} from "./digital-certificates.js";
import {studentLevelRewards} from "./level-rewards.js";
import {studentChallenges} from "./learning-challenges.js";
import {studentStreak} from "./learning-streak.js";
import {studentRanking} from "./student-rankings.js";
import {studentBadges,projectBadges} from "./achievement-badges.js";
import {studentXP,projectXP} from "./experience-points.js";
import {studentRecommendations,recommend} from "./learning-recommendations.js";
import {studentAnalytics,snapshot,projectAnalytics} from "./performance-analytics.js";
import {studentPractical} from "./practical-assessment.js";
import {studentFinalAssessment} from "./final-assessment.js";
import {readProjectAccess,validAccessTarget} from "./project-access.js";
import {readLevelProgress} from "./level-progression.js";
import {studentLearning} from "./learning-session.js";
import {checkinContext,classroomCodeSecret,checkinPassSecret} from "./admin-checkins.js";
import {createClassroomJoin} from "./booking/classroom-join.js";
import {readBookingHistory} from "./booking/booking-notices.js";
import {readUpcomingBookings} from "./booking/upcoming-bookings.js";
// S2 independent QA sessions. Reuses S1 account authority and existing student crypto.
import {readBookingAvailability} from "./booking-availability.js";
import {readInitialMembership,readMembershipHistory} from "./membership-status.js";
import {createQuizService} from "./student-quiz.js";
import {ensureStudentProgress} from "./student-progress.js";
import {saveLearningActivity} from "./student-progress-save.js";
import {readStudentProgress,view} from "./student-progress-read.js";
import {PROGRESS_COLLECTION} from "./student-progress.js";
import {normalizeNickname,nicknameRecordId} from "./student-registration.js";
const A="M1StudentAccounts",S="M1StudentSessions",TTL=14400000;
const idOK=id=>typeof id==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(id);
const tokenOK=t=>typeof t==="string"&&/^[A-Za-z0-9_-]{43}$/.test(t);
const hashOK=t=>typeof t==="string"&&/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(t);
const versionOK=t=>typeof t==="string"&&/^[a-f0-9]{32}$/.test(t);
const validAccount=(a,id)=>a&&a.accountStatus==="preview-test"&&idOK(a.studentId)&&typeof a.nickname==="string"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(a.nickname)&&a.nicknameKey===normalizeNickname(a.nickname)&&nicknameRecordId(a.nicknameKey)===id&&hashOK(a.pinHash)&&versionOK(a.stateVersion);
// Compare the authoritative session schema, not Wix-owned metadata objects or timestamps.
const sessionFields=["sessionDigest","accountId","studentId","accountVersion","createdAt","expiresAt","revokedAt","stateVersion"];
const sessionFieldsOnly=row=>Object.fromEntries(sessionFields.map(k=>[k,row[k]]));
const sameSession=(a,b)=>Boolean(a&&b&&sessionFields.every(k=>a[k]===b[k]));
const reply=(http,status,more={})=>({http,body:{ok:http===200,status,...more}});
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function createNicknameIdentity({db,crypto,clock,rate,membershipCryptoFor,academicAdmission=studentLearning,projectAdmission=readProjectAccess}){
 async function readSession(token,verifyBetween){
  if(!tokenOK(token))return null;
  const digest=crypto.sessionDigest(token),row=await db.get(S,digest),now=clock.now();
  if(!row||row.sessionDigest!==digest||!/^s1-[a-f0-9]{64}$/.test(row.accountId??"")||!idOK(row.studentId)||!versionOK(row.stateVersion)||!versionOK(row.accountVersion)||!Number.isSafeInteger(row.createdAt)||row.createdAt>now||row.expiresAt!==row.createdAt+TTL||row.expiresAt<=now||row.revokedAt!==0)return null;
  const account=await db.get(A,row.accountId);
  if(!validAccount(account,row.accountId)||account.studentId!==row.studentId||account.stateVersion!==row.accountVersion)return null;
  // An internal booking-specific ownership check can run inside the existing strong-read bracket.
  if(verifyBetween&&!await verifyBetween({row,account}))return null;
  // Recheck session after account lookup, so a concurrent logout cannot revive a stale read.
  const fresh=await db.get(S,digest);
  if(!sameSession(row,fresh)||fresh.expiresAt<=clock.now())return null;
  const confirmed=await db.get(A,row.accountId);
  if(!validAccount(confirmed,row.accountId)||confirmed.studentId!==row.studentId||confirmed.stateVersion!==row.accountVersion||confirmed.pinHash!==account.pinHash||fresh.expiresAt<=clock.now())return null;
  return {row:fresh,account:confirmed};
 }
 async function revoke(token){
  if(!tokenOK(token))return;
  const digest=crypto.sessionDigest(token);
  for(let i=0;i<8;i++){
   const row=await db.get(S,digest);
   if(!row)return;
   if(row.sessionDigest!==digest||!versionOK(row.stateVersion))throw Error("SESSION_INVALID");
   if(Number.isSafeInteger(row.revokedAt)&&row.revokedAt>0)return;
   const revokedAt=clock.now();if(row.revokedAt!==0||!Number.isSafeInteger(revokedAt)||revokedAt<=0)throw Error("SESSION_INVALID");
   const next={...sessionFieldsOnly(row),revokedAt,stateVersion:crypto.newVersion()};
   if(await db.replaceIfVersion(S,digest,row.stateVersion,next)===true){
    const saved=await db.get(S,digest);
    if(sameSession(saved,next))return;
    throw Error("REVOCATION_UNCONFIRMED");
   }
  }
  throw Error("REVOCATION_UNCONFIRMED");
 }
 async function dispatch(input,token=""){
  try{
   const resolveStudent=async()=>{const found=await readSession(token);return found?{role:"student",environment:"private-preview",studentId:found.account.studentId}:null;};
   const learning=async start=>academicAdmission({db,clock,crypto:await membershipCryptoFor(),start,resolveStudent:async()=>{const s=await readSession(token);return s?{childId:s.account.studentId,sessionToken:token}:null;}});
   if(["nickname-learning-status","nickname-learning-start"].includes(input?.action)){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    if(!await readSession(token))return reply(401,"STUDENT_AUTH_REQUIRED");
    const result=await learning(input.action==="nickname-learning-start");
    return {http:result.ok?200:409,body:result};
   }
   // M5: admit only an authenticated active membership. Repeat the check at each
   // existing service authorization checkpoint (including immediately before writes).
   let refusal=null,accessWindow=null;
   const resolveActive=async()=>{
    const found=await readSession(token);
    if(!found){refusal=reply(401,"STUDENT_AUTH_REQUIRED");return null;}
    try{
     const m=await readInitialMembership({db,crypto:await membershipCryptoFor(),clock,studentId:found.account.studentId,accountId:found.row.accountId});
     const fresh=await readSession(token);
     if(!fresh||fresh.row.accountId!==found.row.accountId||fresh.account.studentId!==found.account.studentId){refusal=reply(401,"STUDENT_AUTH_REQUIRED");return null;}
     if(m.status!=="active"||clock.now()>=m.expiresAt){refusal=reply(403,m.status==="not_enrolled"?"MEMBERSHIP_REQUIRED":"MEMBERSHIP_EXPIRED");return null;}
     const l=await learning(false);if(!l.ok||l.status!=="LEARNING_RUNNING"){refusal=reply(403,"LEARNING_SESSION_REQUIRED");return null;}
     // LS8.3: only the final server admission supplies the route display deadline.
     const observedAt=clock.now(),endsAt=Math.min(m.expiresAt,l.endsAt,fresh.row.expiresAt);
     accessWindow=Number.isSafeInteger(endsAt)&&endsAt>observedAt&&endsAt-observedAt<=7200000?{observedAt,endsAt}:null;
     return {role:"student",environment:"private-preview",studentId:found.account.studentId};
    }catch{refusal=reply(503,"MEMBERSHIP_UNAVAILABLE");return null;}
   };
   const resolveFor=target=>async()=>{
    const actor=await resolveActive();if(!actor)return null;
    const decision=await projectAdmission({db,actor,target});
    if(!decision.ok){refusal=reply(decision.status==="INVALID_INPUT"?400:decision.status==="PROGRESSION_UNAVAILABLE"||decision.status==="PROGRESSION_CHANGED"?503:403,decision.status);return null;}
    const fresh=await resolveActive();return fresh?.studentId===actor.studentId?fresh:null;
   };
   if(["nickname-notification-centre","nickname-notification-read","nickname-notification-read-all","nickname-notification-preference"].includes(input?.action)){
    const resolveAccount=async()=>{const s=await readSession(token);return s?{environment:"private-preview",studentId:s.account.studentId,accountId:s.row.accountId,accountVersion:s.account.stateVersion}:null;};
    const result=await studentNotificationCentre({input,db,clock,resolveAccount,membershipCryptoFor});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:result.status==="NOTICE_NOT_AVAILABLE"?409:503,body:result};
   }
   if(input?.action==="nickname-academic-notices"){
    const result=await studentAcademicNotices({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-certificates"){
    const resolveAccount=async()=>{const s=await readSession(token);if(!s)return null;const a=s.account;return {accountId:s.row.accountId,studentId:a.studentId,nickname:a.nickname,nicknameKey:a.nicknameKey,registeredAt:a.registeredAt,stateVersion:a.stateVersion,accountStatus:a.accountStatus};};
    const result=await studentCertificates({input,db,clock,resolveAccount});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-level-rewards"){
    const result=await studentLevelRewards({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-challenges"){
    const result=await studentChallenges({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-streak"){
    const result=await studentStreak({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(["nickname-ranking-status","nickname-ranking-opt-in","nickname-rankings"].includes(input?.action)){
    const resolveAccount=async()=>{const s=await readSession(token);if(!s)return null;const a=s.account;return {accountId:s.row.accountId,studentId:a.studentId,nickname:a.nickname,nicknameKey:a.nicknameKey,registeredAt:a.registeredAt,stateVersion:a.stateVersion,accountStatus:a.accountStatus};};
    const result=await studentRanking({input,db,clock,resolveAccount});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:409,body:result};
   }
   if(input?.action==="nickname-academic-summary"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const summary=await snapshot(db,found.account.studentId,clock,(p,f,g,now)=>({
     xp:projectXP(p,f,g,now),badges:projectBadges(p,f,g,now),analytics:projectAnalytics(p,f,g,now),recommendations:recommend(p,f,g,now)
    }));
    const fresh=await readSession(token);
    if(!fresh||!sameSession(found.row,fresh.row)||fresh.account.studentId!==found.account.studentId||fresh.account.stateVersion!==found.account.stateVersion||fresh.account.pinHash!==found.account.pinHash)return reply(401,"STUDENT_AUTH_REQUIRED");
    return summary?reply(200,"ACADEMIC_SUMMARY",summary):reply(503,"ANALYTICS_CHANGED");
   }
   if(input?.action==="nickname-badges"){
    const result=await studentBadges({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-xp"){
    const result=await studentXP({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-recommendations"){
    const result=await studentRecommendations({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(input?.action==="nickname-performance"){
    const result=await studentAnalytics({input,db,clock,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:503,body:result};
   }
   if(["nickname-practical-status","nickname-practical-submit"].includes(input?.action)){
    const result=await studentPractical({input,db,clock,resolveStudent,resolveProject:resolveFor({kind:"building",projectId:input.projectId})});
    return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:409,body:result};
   }
   if(["nickname-final-status","nickname-final-start","nickname-final-submit"].includes(input?.action)){
    const result=await studentFinalAssessment({input,db,clock,resolveStudent,resolveActive,learningStatus:()=>learning(false)});
    return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="INVALID_INPUT"?400:409,body:result};
   }
   if(input?.action==="nickname-project-access"){
    const includeDeadline=input.includeDeadline===true;
    if(!(exact(input,["action","target"])||includeDeadline&&exact(input,["action","target","includeDeadline"]))||!validAccessTarget(input.target))return reply(400,"INVALID_INPUT");
    if(!await resolveFor(input.target)())return refusal??reply(403,"STUDENT_AUTH_REQUIRED");
    if(includeDeadline&&!accessWindow)return reply(403,"LEARNING_SESSION_REQUIRED");
    return reply(200,"PROJECT_ACCESS_GRANTED",includeDeadline?accessWindow:{});
   }
   if(["nickname-quiz-start","nickname-quiz-submit"].includes(input?.action)){
    const r=await createQuizService({db,resolveStudent:resolveFor({kind:"quiz",projectId:input.projectId}),rate,clock:clock.now,newVersion:crypto.newVersion})(input);
    return refusal??r;
   }
   if(input?.action==="nickname-course-select"&&exact(input,["action","course"])){
    if(input.course!=="robot")return reply(400,"INVALID_INPUT");
    const result=await ensureStudentProgress({db,resolveStudent:resolveActive,course:input.course,newVersion:crypto.newVersion});
    return refusal??{http:result.ok?200:result.status==="INVALID_INPUT"?400:result.status==="STUDENT_AUTH_REQUIRED"?401:503,body:result};
   }
   if(input?.action==="nickname-progress-save"&&exact(input,["action","course","event"])){
    // S6 saves learning/building only. Client-reported quiz scores are not accepted on this identity until S8.
    if(!["visit","finish"].includes(input.event?.kind))return reply(400,"INVALID_INPUT");
    const result=await saveLearningActivity({db,resolveStudent:resolveFor({kind:input.event.mode,projectId:input.event.projectId}),course:input.course,event:input.event,clock:clock.now,newVersion:crypto.newVersion});
    return refusal??{http:result.ok?200:result.status==="INVALID_INPUT"?400:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="PROGRESS_CONFLICT"?409:503,body:result};
   }
   // LS6: one authenticated display read; do not reuse this result to authorize mutations.
   if(input?.action==="nickname-lab-overview"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const m=await readInitialMembership({db,crypto:await membershipCryptoFor(),clock,studentId:found.account.studentId,accountId:found.row.accountId});
    if(m.status!=="active"||!Number.isSafeInteger(m.expiresAt)||clock.now()>=m.expiresAt)return reply(403,m.status==="not_enrolled"?"MEMBERSHIP_REQUIRED":"MEMBERSHIP_EXPIRED");
    // LS8.2: one authoritative learning verification after the read-only
    // progression projection. The final pass check covers attendance, current
    // membership eligibility, staff termination and expiry; no earlier duplicate.
    // LS9.3: this read-only projection is bracketed by the authenticated
      // request's initial and final session checks. Never export this actor to writes.
      const p=await readLevelProgress({db,resolveStudent:async()=>({role:"student",environment:"private-preview",studentId:found.account.studentId}),includeResume:true});
    if(!p.ok)return reply(p.status==="STUDENT_AUTH_REQUIRED"?401:503,p.status);
    const l=await learning(false),fresh=await readSession(token),observedAt=clock.now();
    if(!fresh||!sameSession(found.row,fresh.row)||fresh.account.studentId!==found.account.studentId||fresh.account.pinHash!==found.account.pinHash)return reply(401,"STUDENT_AUTH_REQUIRED");
    if(!l.ok||l.status!=="LEARNING_RUNNING")return reply(409,l.status);
    const endsAt=Math.min(l.endsAt,m.expiresAt,fresh.row.expiresAt);
    if(!Number.isSafeInteger(endsAt)||endsAt<=observedAt||endsAt-observedAt>7200000)return reply(409,"LEARNING_EXPIRED");
    return reply(200,"LAB_OVERVIEW",{observedAt,endsAt,progression:p.progression,resume:p.resume});
   }
   if(input?.action==="nickname-level-progress"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const result=await readLevelProgress({db,resolveStudent});return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:503,body:result};
   }
   // PF7.1: fixed-purpose display snapshot; never a booking or learning admission credential.
   if(input?.action==="nickname-dashboard-read"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const studentId=found.account.studentId,accountId=found.row.accountId;
    const [progress,membership]=await Promise.allSettled([
     Promise.all(["robot","drone"].map(async course=>view(await db.get(PROGRESS_COLLECTION,"m1-"+studentId+"-"+course),studentId,course))),
     (async()=>readInitialMembership({db,crypto:await membershipCryptoFor(),clock,studentId,accountId}))()
    ]);
    // No private projection is returned until the original session and account
    // have been independently verified again after all business reads.
    const fresh=await readSession(token);
    if(!fresh||!sameSession(found.row,fresh.row)||fresh.account.studentId!==studentId||fresh.account.nickname!==found.account.nickname||fresh.account.stateVersion!==found.account.stateVersion||fresh.account.pinHash!==found.account.pinHash)return reply(401,"STUDENT_AUTH_REQUIRED");
    if(progress.status!=="fulfilled")return reply(503,"PROGRESS_UNAVAILABLE");
    // An unavailable membership must not be interpreted as expired or absent.
    const observed=membership.status==="fulfilled"?membership.value:null;
    return reply(200,"DASHBOARD_LOADED",{student:{id:studentId,name:fresh.account.nickname},courses:progress.value,membership:observed,membershipStatus:observed?"ready":"unavailable"});
   }
   if(input?.action==="nickname-progress-read"&&exact(input,["action"])){
    // The nickname session, not a caller-supplied student ID or legacy family record, owns this read.
    // The first validated session already owns the nickname profile. Reuse only
    // that request-local observation; still perform a full fresh session read
    // after progress I/O and reject any changed identity/version.
    let initial=null;
    const resolveProgressActor=async()=>{
     const found=await readSession(token);if(!found)return null;
     const observed={session:sessionFieldsOnly(found.row),id:found.account.studentId,name:found.account.nickname,version:found.account.stateVersion,pinHash:found.account.pinHash};
     if(initial===null)initial=observed;
     else if(!sameSession(initial.session,observed.session)||initial.id!==observed.id||initial.name!==observed.name||initial.version!==observed.version||initial.pinHash!==observed.pinHash)return null;
     return {role:"student",environment:"private-preview",studentId:observed.id};
    };
    const resolveProfile=async id=>initial?.id===id?{id,name:initial.name}:null;
    const result=await readStudentProgress({db,resolveStudent:resolveProgressActor,resolveProfile});
    return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:503,body:result};
   }
   if(input?.action==="nickname-classroom-join"){
    const includeLab=input?.includeLab===true;
    if(!(exact(input,["action","code"])||includeLab&&exact(input,["action","code","includeLab"]))||typeof input.code!=="string"||!/^\d{6}$/.test(input.code))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const membershipCrypto=await membershipCryptoFor();
    const {repository,readOwner,readEligibility}=checkinContext({db,clock,crypto:membershipCrypto});
    const engine=createClassroomJoin({repository,readOwner,readEligibility,rate,secret:classroomCodeSecret(membershipCrypto),passSecret:checkinPassSecret(membershipCrypto),clock:clock.now,resolveStudent:async()=>{const s=await readSession(token);return s&&sameSession(s.row,found.row)?{childId:s.account.studentId,accountId:s.row.accountId,sessionVersion:s.row.stateVersion,sessionToken:token}:null;}});
    const {learningWindow,...result}=await engine.join(input.code,{activateLearning:includeLab});
    // LS9.2: learning is already committed with attendance. Do not call the
    // learning activation service again. The revision is internal only; a
    // concurrent scheduling mutation invalidates this optional display handoff.
    if(result.ok&&includeLab&&learningWindow){
     try{
      // LS9.3: this read-only projection is bracketed by the authenticated
      // request's initial and final session checks. Never export this actor to writes.
      const p=await readLevelProgress({db,resolveStudent:async()=>({role:"student",environment:"private-preview",studentId:found.account.studentId}),includeResume:true});
      const fresh=await readSession(token),current=await repository.read(),observedAt=clock.now();
      if(current.version===learningWindow.version&&p.ok&&fresh&&sameSession(found.row,fresh.row)&&fresh.account.studentId===found.account.studentId&&fresh.account.pinHash===found.account.pinHash){
       const endsAt=Math.min(learningWindow.endsAt,result.validUntil,fresh.row.expiresAt);
       if(Number.isSafeInteger(endsAt)&&endsAt>observedAt&&endsAt-observedAt<=7200000)return {http:200,body:{...result,labOverview:{ok:true,status:"LAB_OVERVIEW",observedAt,endsAt,progression:p.progression,resume:p.resume}}};
      }
     }catch{/* attendance and learning already committed; ordinary overview can recover */}
    }
    return {http:result.ok?200:result.status==="STUDENT_AUTH_REQUIRED"?401:result.status==="CLASSROOM_ATTEMPT_LIMIT"?429:result.status==="INVALID_INPUT"?400:["CLASSROOM_UNAVAILABLE","COMMIT_UNCONFIRMED"].includes(result.status)?503:409,body:result};
   }
   if(["nickname-checkin-redeem","nickname-checkin-status","nickname-checkin-manual-claim"].includes(input?.action)){
    const redeem=input.action==="nickname-checkin-redeem",manual=input.action==="nickname-checkin-manual-claim";
    if(redeem?(!exact(input,["action","bookingId","code"])||typeof input.bookingId!=="string"||typeof input.code!=="string"||!/^\d{6}$/.test(input.code)):manual?(!exact(input,["action","bookingId"])||typeof input.bookingId!=="string"||!/^[A-Za-z0-9_-]{16,128}$/.test(input.bookingId)):!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const {service}=checkinContext({db,clock,crypto:await membershipCryptoFor(),resolveStudent:async()=>{const s=await readSession(token);return s&&s.row.accountId===found.row.accountId?{childId:s.account.studentId,sessionToken:token}:null;}});
    if(redeem){const result=await service.redeem(null,{bookingId:input.bookingId,code:input.code});return result.ok?reply(200,"CHECKED_IN",{bookingId:result.bookingId,validUntil:result.validUntil}):reply(409,"CHECKIN_REFUSED");}
    if(manual){const result=await service.claimManual(null,{bookingId:input.bookingId});return result.ok?reply(200,"CHECKED_IN",{bookingId:result.bookingId,validUntil:result.validUntil}):reply(409,"CHECKIN_REFUSED");}
    const pass=await service.verifyPass(null);return reply(200,"CHECKIN_STATUS",{pass});
   }
   if(["nickname-booking-create","nickname-booking-cancel","nickname-booking-reschedule","nickname-waitlist-view","nickname-waitlist-join","nickname-waitlist-accept","nickname-waitlist-decline"].includes(input?.action)){
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const studentId=found.account.studentId,accountId=found.row.accountId;
    const child=await db.get("Children",studentId);
    const parentRef=c=>typeof c?.parentId==="string"?c.parentId:c?.parentId?._id??c?.parentId?.id;
    const parentId=parentRef(child);
    if(!idOK(parentId)||child?.childId!==studentId||child.accountStatus!=="preview-test")return reply(403,"NOT_AUTHORIZED");
    // Existing parent/child keys identify the canonical record, not a parent login.
    // Only this exact live nickname session can authorize operations for its own child.
    const authority=async()=>{
     // Two strong session/account reads still bracket the child check; no cached authority.
     const fresh=await readSession(token,async({row,account})=>{
      if(row.accountId!==accountId||account.studentId!==studentId)return false;
      const c=await db.get("Children",studentId);
      return c?.childId===studentId&&c.accountStatus==="preview-test"&&parentRef(c)===parentId;
     });
     return fresh&&fresh.row.accountId===accountId&&fresh.account.studentId===studentId?parentId:null;
    };
    const action=input.action.replace(/^nickname-/,"parent-"),command={...input,action};
    const args={input:command,db,crypto:await membershipCryptoFor(),clock,parentId,studentId,accountId,authority};
    if(action.startsWith("parent-waitlist-"))return await dispatchWaitlist(args);
    if(action==="parent-booking-create")return await createParentBooking(args);
    const result=await (action==="parent-booking-cancel"?cancelParentBooking:rescheduleParentBooking)(args);
    if(result.http===200)try{await advanceWaitlist(args);}catch{}
    return result;
   }
   if(input?.action==="nickname-booking-history"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const history=await readBookingHistory({db,clock,studentId:found.account.studentId,accountId:found.row.accountId});
    const fresh=await readSession(token);if(!fresh||fresh.account.studentId!==found.account.studentId||fresh.row.accountId!==found.row.accountId)return reply(401,"STUDENT_AUTH_REQUIRED");
    return reply(200,"BOOKING_HISTORY",{history});
   }
   if(input?.action==="nickname-booking-upcoming"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const bookings=await readUpcomingBookings({db,clock,studentId:found.account.studentId,accountId:found.row.accountId});
    const fresh=await readSession(token);if(!fresh||fresh.account.studentId!==found.account.studentId||fresh.row.accountId!==found.row.accountId)return reply(401,"STUDENT_AUTH_REQUIRED");
    return reply(200,"UPCOMING_BOOKINGS",{bookings});
   }
   if(input?.action==="nickname-booking-availability"){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const availability=await readBookingAvailability({db,crypto:await membershipCryptoFor(),clock,studentId:found.account.studentId,accountId:found.row.accountId});
    const fresh=await readSession(token);if(!fresh||fresh.account.studentId!==found.account.studentId||fresh.row.accountId!==found.row.accountId)return reply(401,"STUDENT_AUTH_REQUIRED");
    return reply(200,"BOOKING_AVAILABILITY",{availability});
   }
   if(["nickname-membership-status","nickname-membership-history"].includes(input?.action)){
    if(!exact(input,["action"]))return reply(400,"INVALID_INPUT");
    const found=await readSession(token);
    if(!found)return reply(401,"STUDENT_AUTH_REQUIRED");
    const history=input.action==="nickname-membership-history";
    const membership=await (history?readMembershipHistory:readInitialMembership)({db,crypto:await membershipCryptoFor(),clock,studentId:found.account.studentId,accountId:found.row.accountId});
    const fresh=await readSession(token);
    if(!fresh||fresh.row.accountId!==found.row.accountId||fresh.account.studentId!==found.account.studentId)return reply(401,"STUDENT_AUTH_REQUIRED");
    return history?reply(200,"MEMBERSHIP_HISTORY",{history:membership}):reply(200,"MEMBERSHIP_STATUS",{membership});
   }
   if(input?.action==="nickname-status"&&exact(input,["action"])){
    const found=await readSession(token);
    return found?reply(200,"VERIFIED",{student:{id:found.account.studentId,name:found.account.nickname}}):reply(200,"NOT_VERIFIED");
   }
   if(input?.action==="nickname-logout"&&exact(input,["action"])){await revoke(token);return reply(200,"SIGNED_OUT");}
   if(input?.action!=="nickname-login"||!exact(input,["action","nickname","pin"])||typeof input.nickname!=="string"||!/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(input.nickname.trim())||typeof input.pin!=="string"||!/^\d{6}$/.test(input.pin))return reply(400,"INVALID_INPUT");
   const nickname=normalizeNickname(input.nickname),accountId=nicknameRecordId(nickname);
   // Bound attempts even for nonexistent accounts; identical rejection for bad nickname/PIN.
   if(!await rate.reserve("global","m1-s2-login-v1",60,60000))return reply(429,"LOGIN_LIMIT");
   const reservation=await rate.reserveWithReceipt("payer","m1-s2-login:"+nickname,5,900000);
   if(!reservation)return reply(429,"LOGIN_LIMIT");
   const account=await db.get(A,accountId),valid=validAccount(account,accountId);
   const good=await crypto.verifyPin(valid?account.studentId:"qa-j2-"+"0".repeat(64),input.pin,valid?account.pinHash:"0".repeat(32)+":"+"0".repeat(64));
   if(!valid||!good)return reply(401,"SIGN_IN_REFUSED");
   const fresh=await db.get(A,accountId);
   if(!validAccount(fresh,accountId)||fresh.studentId!==account.studentId||fresh.stateVersion!==account.stateVersion||fresh.pinHash!==account.pinHash)return reply(401,"SIGN_IN_REFUSED");
   await revoke(token);
   const nextToken=crypto.sessionToken();if(!tokenOK(nextToken))throw Error("TOKEN_INVALID");
   const digest=crypto.sessionDigest(nextToken),now=clock.now();
   const row={sessionDigest:digest,accountId,studentId:account.studentId,accountVersion:account.stateVersion,createdAt:now,expiresAt:now+TTL,revokedAt:0,stateVersion:crypto.newVersion()};
   if(await db.insert(S,digest,row)!==true)throw Error("SESSION_INSERT_UNCONFIRMED");
   const saved=await readSession(nextToken);
   if(!saved||!sameSession(row,saved.row))throw Error("SESSION_UNCONFIRMED");
   // Refund only this verified login reservation; failures retain their reservations.
   try{await rate.releaseSuccessful(reservation);}catch{}
   return reply(200,"VERIFIED",{studentToken:nextToken,student:{id:account.studentId,name:account.nickname}});
  }catch{return reply(503,"AUTH_UNAVAILABLE");}
 }
 return {dispatch,readSession,revoke};
}
