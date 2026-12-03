// A14: bounded server-projected reports, not arbitrary CMS queries or browser-side data scraping.
import {createSchedulingRepository} from "./booking/repository.js";
import {projectCentreAnalytics} from "./admin-centre-analytics.js";
import {adminActivity} from "./admin-activity.js";
import {businessDay,dayStart,DAY} from "./booking/policy.js";
import {deposits} from "./booking/deposit-state.js";
import {reviews} from "./booking/refund-review.js";
import {account,clean} from "./admin-students.js";
import {nicknameRecordId} from "./student-registration.js";
import {snapshot} from "./performance-analytics.js";
import {readMembershipHistory} from "./membership-status.js";
export const REPORT_COLUMNS={
 attendance:["date_myt","booking_records","attended","no_shows","excused","cancelled","unresolved","learning_started"],
 capacity:["date_myt","sessions","configured_seats","confirmed_bookings","unpaid_holds","reserved_offers_and_extensions","staffed_sessions"],
 resources:["resource_type","resource_label","role_or_category","availability_status","available_count","maintenance_count","retired_count","scheduled_hours"],
 deposits:["date_myt","settled_deposit_count","settled_deposit_minor_myr","refund_approvals","refund_rejections","recorded_refund_count","recorded_refund_minor_myr"],
 activity:["event_time_utc","category","action","staff_id","subject_reference","evidence"],
 progress:["level","status","coursework_percent","quiz_attempts","quiz_average_percent","practical_grades","practical_average_percent"],
 membership:["recorded_time_utc","kind","amount_minor_myr","membership_start_utc","membership_expiry_utc"]
};
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const nick=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(x),fail=status=>({ok:false,status});
const permit=a=>a?.permissions?.includes("schedule:read")&&a.permissions.includes("reports:export"),finance=a=>a.permissions.includes("finance:read");
const iso=x=>new Date(x).toISOString(),inPeriod=(at,from,to)=>Number.isSafeInteger(at)&&at>=from&&at<to;
export function validReportCommand(c){
 if(!exact(c,["action","report","days","nickname"])||c.action!=="admin-report"||!Object.hasOwn(REPORT_COLUMNS,c.report))return false;
 if(c.report==="progress")return c.days===0&&nick(c.nickname);
 if(c.report==="membership")return [7,30].includes(c.days)&&nick(c.nickname);
 if(c.report==="activity")return [7,30,90].includes(c.days)&&(c.nickname===""||nick(c.nickname));
 return c.nickname===""&&(["capacity","resources"].includes(c.report)?c.days===7:[7,30].includes(c.days));
}
export function scheduleReport(s,c,now){
 if(c.report==="deposits"){
  const end=dayStart(businessDay(now)),start=end-c.days*DAY;
  return Array.from({length:c.days},(_,i)=>{const from=start+i*DAY,to=from+DAY,d=deposits(s).filter(x=>x.status==="settled"&&inPeriod(x.paidAt,from,to)),r=reviews(s).filter(x=>inPeriod(x.at,from,to)),paid=(s.refunds??[]).filter(x=>inPeriod(x.at,from,to));
  return [businessDay(from),d.length,d.length*5000,r.filter(x=>x.decision==="approved").length,r.filter(x=>x.decision==="rejected").length,paid.length,paid.length*5000];});
 }
 const a=projectCentreAnalytics(s,now,c.days);
 if(c.report==="attendance")return a.history.map(x=>[x.day,x.records,x.attended,x.noShow,x.excused,x.cancelled,x.unresolved,x.learningStarted]);
 if(c.report==="capacity")return a.future.map(x=>[x.day,x.sessions,x.seats,x.booked,x.held,x.reserved,x.staffed]);
 if(c.report==="resources")return [...a.instructors.map(x=>["instructor",x.name,x.role,x.active?"active":"inactive",null,null,null,x.assignedHours]),...a.equipment.map(x=>["equipment",x.kind,x.kind,"inventory",x.available,x.maintenance,x.retired,x.allocatedHours])];
 throw Error("INVALID_REPORT");
}
export async function adminReport({input,db,clock,resolveStaff,membershipCryptoFor}){
 if(!validReportCommand(input))return fail("INVALID_INPUT");
 try{
 const a=await resolveStaff();if(!permit(a)||["deposits","membership"].includes(input.report)&&!finance(a))return fail("ADMIN_ACCESS_REQUIRED");
 const now=clock.now();let rows,observedAt=now,nickname="";
 if(input.report==="activity"){
  const result=await adminActivity({input:{action:"admin-activity",page:1,category:"all",days:input.days,nickname:input.nickname},db,clock,resolveStaff,membershipCryptoFor,pageSize:200});
  if(!result.ok)return fail(result.status==="ADMIN_ACCESS_REQUIRED"?"ADMIN_ACCESS_REQUIRED":"REPORT_CHANGED");
  if(result.total>200)return fail("REPORT_LIMIT");
  if(result.items.length!==result.total)return fail("REPORT_CHANGED");
  observedAt=result.observedAt;nickname=result.nickname;
  rows=result.items.map(x=>[iso(x.at),x.category,x.action,x.staffId,x.subject,x.evidence]);
 }else if(["progress","membership"].includes(input.report)){
  const accountId=nicknameRecordId(input.nickname),student=await account(db,accountId);
  if(!student)return fail("STUDENT_NOT_FOUND");nickname=clean(student,now).nickname;
  if(input.report==="progress"){
   const analytics=await snapshot(db,student.studentId,clock);if(!analytics)return fail("REPORT_CHANGED");
   observedAt=analytics.observedAt;
   rows=analytics.levels.map(x=>[x.level,x.status,x.courseworkPercent,x.quizAttempts,x.quizAverage,x.practicalGrades,x.practicalAverage]);
  }else{
   const crypto=await membershipCryptoFor(),args={db,crypto,clock,studentId:student.studentId,accountId};
   const history=await readMembershipHistory(args),again=await readMembershipHistory(args);
   // The observation timestamp can move; compare durable history and stable membership identity/status.
   const stable=x=>({entries:x.entries,membership:{status:x.membership.status,activatedAt:x.membership.activatedAt,expiresAt:x.membership.expiresAt}});
   if(JSON.stringify(stable(history))!==JSON.stringify(stable(again)))return fail("REPORT_CHANGED");
   observedAt=clock.now();const end=dayStart(businessDay(observedAt)),start=end-input.days*DAY;
   rows=history.entries.filter(x=>inPeriod(x.recordedAt,start,end)).map(x=>[iso(x.recordedAt),x.kind,x.amountMinor,iso(x.startsAt),iso(x.expiresAt)]);
  }
  if(JSON.stringify(student)!==JSON.stringify(await account(db,accountId)))return fail("REPORT_CHANGED");
 }else{
  const repo=createSchedulingRepository({db,clock:clock.now}),snap=await repo.read();
  observedAt=clock.now();rows=scheduleReport(snap.state,input,observedAt);
  const fresh=await repo.read();if(fresh.version!==snap.version||JSON.stringify(fresh.state)!==JSON.stringify(snap.state))return fail("REPORT_CHANGED");
 }
 const b=await resolveStaff();if(!permit(b)||a.staffId!==b.staffId||a.version!==b.version||JSON.stringify(a.permissions)!==JSON.stringify(b.permissions))return fail("ADMIN_ACCESS_REQUIRED");
 if(!Array.isArray(rows)||rows.length>200)return fail("REPORT_LIMIT");
 const result={ok:true,status:"ADMIN_REPORT",report:input.report,days:input.days,nickname,environment:"private-qa",timeZone:"Asia/Kuala_Lumpur",observedAt,columns:REPORT_COLUMNS[input.report],rows};
 if(Buffer.byteLength(JSON.stringify(result))>60000)return fail("REPORT_LIMIT");
 return result;
 }catch{return fail("REPORT_UNAVAILABLE");}
}
