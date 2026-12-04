import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {savePaidStudentDetails} from "../src/backend/m1/paid-student-details.js";

function fixture(){
 const rows=new Map(), writes=[];
 const parentId="qa-j2-"+"a".repeat(64);
 const payment={status:"verified",amountMinor:36000,currency:"MYR",parentId,paymentId:"payment-test",reference:"reference-test",providerId:"provider-test"};
 const db={get:async(c,id)=>rows.get(c+"/"+id)??null,insert:async(c,id,data)=>{
  const key=c+"/"+id;writes.push(key);
  if(rows.has(key))return false;
  rows.set(key,structuredClone(data));return true;
 }};
 const crypto={identityDigest:(scope,value)=>createHash("sha256").update(scope+"|"+value).digest("hex"),newVersion:()=>"v1"};
 const args={input:{name:"Test Student",birthYear:2015},payment,db,crypto,clock:{now:()=>Date.UTC(2026,0,1)},authority:async()=>parentId};
 return {rows,writes,db,args};
}

test("REG 1.3 recovers committed inserts even when their response is lost",async()=>{
 const f=fixture(),insert=f.db.insert;
 f.db.insert=async(...args)=>{await insert(...args);throw Error("response lost");};
 const first=await savePaidStudentDetails(f.args);
 assert.equal(first.body.status,"STUDENT_DETAILS_SAVED");
 assert.equal(f.writes.length,2);
 assert.deepEqual(await savePaidStudentDetails(f.args),first);
 assert.equal(f.writes.length,2);
 assert.equal(f.rows.size,2);
});

test("REG 1.3 unresolved reservation fails closed; later same-input retry recovers",async()=>{
 const f=fixture(),insert=f.db.insert;
 f.db.insert=async()=>{throw Error("no confirmed write");};
 assert.equal((await savePaidStudentDetails(f.args)).body.status,"RECONCILIATION_REQUIRED");
 assert.equal(f.rows.size,0);
 f.db.insert=insert;
 assert.equal((await savePaidStudentDetails(f.args)).body.status,"STUDENT_DETAILS_SAVED");
 assert.equal(f.rows.size,2);
});

test("REG 1.3 unresolved child write preserves reservation without creating another",async()=>{
 const f=fixture(),insert=f.db.insert;
 f.db.insert=async(c,...rest)=>{if(c==="Children")throw Error("no confirmed write");return insert(c,...rest);};
 assert.equal((await savePaidStudentDetails(f.args)).body.status,"RECONCILIATION_REQUIRED");
 assert.equal(f.rows.size,1);
 f.db.insert=insert;
 assert.equal((await savePaidStudentDetails({...f.args,input:{name:"Different Student",birthYear:2015}})).body.status,"STUDENT_DETAILS_CONFLICT");
 assert.equal((await savePaidStudentDetails(f.args)).body.status,"STUDENT_DETAILS_SAVED");
 assert.equal(f.rows.size,2);
 assert.equal(f.writes.length,2);
});

test("REG 1.3 existing student replay makes no writes and still requires parent authority",async()=>{
 const f=fixture();
 const first=await savePaidStudentDetails(f.args);
 assert.deepEqual(await savePaidStudentDetails(f.args),first);
 assert.equal(f.writes.length,2);
 assert.equal((await savePaidStudentDetails({...f.args,authority:async()=>null})).http,401);
 assert.equal(f.writes.length,2);
});
