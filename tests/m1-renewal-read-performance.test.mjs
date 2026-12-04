import {test} from "node:test";
import assert from "node:assert/strict";
import {readRenewalLedger,renewalIdentity,renewalKey} from "../src/backend/m1/membership-renewal-ledger.js";
import {initialMembershipEnd} from "../src/backend/m1/initial-membership.js";
const initial={parentId:"parent",studentId:"student",accountId:"account",reference:"p5-"+"a".repeat(32),paymentId:"initial",activatedAt:Date.parse("2026-01-01T00:00:00Z")};
initial.expiresAt=initialMembershipEnd(initial.activatedAt);
const crypto={identityDigest:(scope,id)=>id};
function fixture(n=9){
 let expiresAt=initial.expiresAt;const history=[],rows=new Map();
 for(let i=0;i<n;i++){
  const reference="m4-"+i.toString(16).padStart(32,"0"),paymentId="pay"+i,providerId="provider"+i;
  const startsAt=expiresAt,verifiedAt=initial.activatedAt+i+1;
  expiresAt=initialMembershipEnd(startsAt);
  history.push({reference,paymentId,providerId,previousExpiresAt:startsAt,verifiedAt,startsAt,expiresAt});
  rows.set("p6-"+paymentId,{environment:"sandbox-qa",stateJson:JSON.stringify({scope:"m4-renewal-payment-binding",parentId:initial.parentId,studentId:initial.studentId,reference,providerId,paymentId,amountMinor:36000,currency:"MYR"})});
 }
 const key=renewalKey(crypto,initial.studentId),record={...renewalIdentity(initial),history,pending:null};
 const row={environment:"sandbox-qa",stateVersion:"version",stateJson:JSON.stringify(record)};rows.set(key,row);
 return {key,row,record,rows,expiresAt};
}
test("PF5 verifies all renewal payments in bounded parallel batches and confirms the ledger afterward",async()=>{
 const f=fixture(),events=[],pending=[];
 const db={get:async(c,key)=>{events.push(key);if(key===f.key)return f.row;return new Promise(resolve=>pending.push(()=>resolve(f.rows.get(key))));}};
 const result=readRenewalLedger({db,crypto,initial});
 await new Promise(setImmediate);assert.deepEqual(events,[f.key,"p6-pay0","p6-pay1","p6-pay2","p6-pay3"]);
 for(const done of pending.splice(0))done();await new Promise(setImmediate);assert.equal(pending.length,4);
 for(const done of pending.splice(0))done();await new Promise(setImmediate);assert.equal(pending.length,1);
 for(const done of pending.splice(0))done();
 assert.equal((await result).expiresAt,f.expiresAt);
 assert.equal(events.at(-1),f.key);assert.equal(events.length,11);
});
test("PF5 missing or mismatched payment binding still fails closed",async()=>{
 const f=fixture();f.rows.delete("p6-pay5");
 await assert.rejects(readRenewalLedger({db:{get:async(c,k)=>f.rows.get(k)??null},crypto,initial}),/INVALID_RENEWAL_PAYMENT/);
 const g=fixture();g.rows.set("p6-pay0",{environment:"sandbox-qa",stateJson:"{}"});
 await assert.rejects(readRenewalLedger({db:{get:async(c,k)=>g.rows.get(k)??null},crypto,initial}),/INVALID_RENEWAL_PAYMENT/);
});
test("PF5 no payment verification starts for malformed chronological history",async()=>{
 const f=fixture();f.record.history[8].previousExpiresAt=0;f.row.stateJson=JSON.stringify(f.record);let reads=0;
 await assert.rejects(readRenewalLedger({db:{get:async(c,k)=>{reads++;return f.rows.get(k)??null;}},crypto,initial}),/INVALID_RENEWAL_HISTORY/);
 assert.equal(reads,1);
});
test("PF5 final ledger reread rejects concurrent updates",async()=>{
 const f=fixture();let reads=0;
 await assert.rejects(readRenewalLedger({db:{get:async(c,k)=>k===f.key&&++reads===2?{...f.row,stateVersion:"changed"}:f.rows.get(k)??null},crypto,initial}),/RENEWAL_CHANGED/);
});
