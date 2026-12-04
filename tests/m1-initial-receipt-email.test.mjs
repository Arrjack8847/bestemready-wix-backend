import {test} from "node:test";
import assert from "node:assert/strict";
import {sendInitialReceiptEmail} from "../src/backend/m1/initial-receipt-email.js";
import {createAuthCrypto} from "../src/backend/m1/parent-auth/secure-auth-transport.js";
function setup(){
 const crypto=createAuthCrypto({VERCEL_ENV:"preview",PARENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),recipient="parent@example.com",parentId="qa-j2-"+crypto.identityDigest("parent-preview-session",recipient),reference="p5-"+"a".repeat(32),clock={now:()=>1700000000000},rows=new Map(),calls=[];
 const db={get:async(c,k)=>structuredClone(rows.get(c+"/"+k)??null),insert:async(c,k,v)=>{const id=c+"/"+k;if(rows.has(id))return false;rows.set(id,structuredClone(v));return true;},replaceIfVersion:async(c,k,version,v)=>{const id=c+"/"+k;if(rows.get(id)?.stateVersion!==version)return false;rows.set(id,structuredClone(v));return true;}};
 const receipt={schema:"bsr-initial-receipt-v1",receiptNumber:"BSR-SBX-"+reference.slice(3).toUpperCase(),environment:"sandbox",status:"paid",reference,providerId:"request-1",paymentId:"payment-1",amountMinor:36000,currency:"MYR",verifiedAt:clock.now()};
 const record={status:"verified",parentId,reference,providerId:"request-1",paymentId:"payment-1",verifiedAt:clock.now(),receipt};
 const config={enabled:"1",recipient,sender:"sender@example.com",apiKey:"fixture-key"};
 const args={db,crypto,clock,parentId,record,authority:async()=>parentId,configFor:async()=>config,request:async(u,o)=>{calls.push({u,o});return Response.json({id:"message-1"});}};
 return {args,calls,rows,config};
}
test("PAY5.3 automatic email uses verified approved recipient and records provider acceptance once",async()=>{
 const f=setup();assert.equal(await sendInitialReceiptEmail(f.args),"PROVIDER_ACCEPTED");assert.equal(await sendInitialReceiptEmail(f.args),"ALREADY_RESERVED");assert.equal(f.calls.length,1);
 const {u,o}=f.calls[0];assert.equal(u,"https://api.resend.com/emails");assert.equal(o.headers["Idempotency-Key"],"bsr-receipt/"+f.args.record.reference);const body=JSON.parse(o.body);assert.deepEqual(body.to,[f.config.recipient]);assert.match(body.text,/360\.00/);assert.match(body.text,/sandbox/i);
 const ledger=JSON.stringify([...f.rows]);assert.match(ledger,/provider-accepted/);assert.equal(ledger.includes(f.config.recipient),false);
});
test("PAY5.3 does not email an unverified parent, alternate recipient or disabled sandbox",async()=>{
 for(const patch of [{record:{status:"pending"}},{authority:async()=>null},{configFor:async()=>({enabled:"0"})},{configFor:async()=>({enabled:"1",recipient:"other@example.com",sender:"sender@example.com",apiKey:"key"})}]){
 const f=setup();await sendInitialReceiptEmail({...f.args,...patch});assert.equal(f.calls.length,0);assert.equal(f.rows.size,0);
 }
});
test("PAY5.3 uncertain provider result stays reserved and cannot duplicate",async()=>{
 const f=setup();let attempts=0;const args={...f.args,request:async()=>{attempts++;throw Error("timeout");}};assert.equal(await sendInitialReceiptEmail(args),"DELIVERY_UNCONFIRMED");assert.equal(await sendInitialReceiptEmail(args),"ALREADY_RESERVED");assert.equal(attempts,1);
});
