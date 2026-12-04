import {test} from "node:test";
import assert from "node:assert/strict";
import {attendanceDetailRows,validReportCommand,adminReport} from "../src/backend/m1/admin-reports.js";
const now=Date.parse("2026-12-04T09:00:00+08:00"),start=Date.parse("2026-12-03T13:00:00+08:00");
const student="qa-j2-"+"a".repeat(64),other="qa-j2-"+"b".repeat(64);
const cmd={action:"admin-report",report:"attendance-detail",days:7,nickname:""};
const row=(bookingId,childId,bookingStatus,startAt=start)=>({bookingId,childId,bookingStatus,activity:"robotics",day:new Date(startAt+28800000).toISOString().slice(0,10),startAt});
test("SC7 walk-in, recorded delay and released reservations are distinct",()=>{
 const s={bookings:[row("a",student,"attended"),row("b",other,"cancelled"),row("c",student,"booked",start+86400000)],n5:[{bookingId:"a",kind:"walk-in",at:start+180000},{bookingId:"a",kind:"verified-check-in",at:start+180000},{bookingId:"b",kind:"reservation-released",at:start+900000}]};
 const rows=attendanceDetailRows(s,now,7);assert.equal(rows.length,2);assert.equal(rows[0][5],"walk-in");assert.equal(rows[0][8],180);assert.equal(rows[1][4],"reservation-released");assert.equal(rows[1][6],null);assert.equal(attendanceDetailRows(s,now,7,student).length,1);
});
test("SC7 bounded authorized report",async()=>{
 assert.equal(validReportCommand(cmd),true);assert.equal(validReportCommand({...cmd,days:90}),false);assert.equal(validReportCommand({...cmd,nickname:"QAStudent"}),true);
 const args={input:cmd,db:{get:async()=>null},clock:{now:()=>now},resolveStaff:async()=>({staffId:"staff-reviewer-00001",version:"v",permissions:["schedule:read","reports:export"]})};
 assert.deepEqual((await adminReport(args)).rows,[]);assert.equal((await adminReport({...args,resolveStaff:async()=>null})).status,"ADMIN_ACCESS_REQUIRED");
});
