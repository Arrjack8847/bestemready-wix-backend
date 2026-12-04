import {test} from "node:test";
import assert from "node:assert/strict";
import {dispatchAdminClassroom} from "../src/backend/m1/admin-classroom.js";
const now=Date.parse("2026-12-04T10:30:00+08:00"),actor={staffId:"staff-preview-owner",version:"v1",permissions:["schedule:attendance"]};
const args={db:{get:async()=>null},clock:{now:()=>now},resolveStaff:async()=>actor,input:{action:"classroom-status"}};
test("staff sees current MYT slot and empty roster without an open session",async()=>{const r=await dispatchAdminClassroom(args);assert.equal(r.status,"ADMIN_CLASSROOM");assert.equal(r.slot.startAt,now-1800000);assert.equal(r.session,null);assert.deepEqual(r.items,[]);});
test("read-only and missing staff are denied; unknown fields and malformed writes rejected",async()=>{assert.equal((await dispatchAdminClassroom({...args,resolveStaff:async()=>null})).status,"ADMIN_ACCESS_REQUIRED");assert.equal((await dispatchAdminClassroom({...args,resolveStaff:async()=>({...actor,permissions:["schedule:read"]})})).status,"ADMIN_ACCESS_REQUIRED");assert.equal((await dispatchAdminClassroom({...args,input:{action:"classroom-status",code:"123456"}})).status,"INVALID_INPUT");assert.equal((await dispatchAdminClassroom({...args,input:{action:"classroom-issue",sessionId:"classroom-session-1",expectedGeneration:-1}})).status,"INVALID_INPUT");});
test("outside opening hours has no current slot",async()=>{const r=await dispatchAdminClassroom({...args,clock:{now:()=>Date.parse("2026-12-05T12:30:00+08:00")}});assert.equal(r.status,"ADMIN_CLASSROOM");assert.equal(r.slot,null);});

test("one-off QA noon slot is visible only on the selected date",async()=>{const r=await dispatchAdminClassroom({...args,clock:{now:()=>Date.parse("2026-12-04T12:30:00+08:00")}});assert.equal(r.status,"ADMIN_CLASSROOM");assert.equal(r.slot.startAt,Date.parse("2026-12-04T12:00:00+08:00"));assert.equal(r.slot.endAt,Date.parse("2026-12-04T13:00:00+08:00"));});
