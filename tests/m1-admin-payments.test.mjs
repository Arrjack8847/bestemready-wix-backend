import {test} from "node:test";import assert from "node:assert/strict";import {adminPayments,paymentDetail} from "../src/backend/m1/admin-payments.js";
const parentId="qa-j2-"+"a".repeat(64),now=1800000000000,clock={now:()=>now},crypto={identityDigest:(s,k)=>s==="m1-p5-parent-enrollment-v1"?"checkout":s==="m1-p6-payment-binding"?"binding":"b".repeat(64)},p={scope:"m1-p5-parent-enrollment-v1",parentId,amountMinor:36000,currency:"MYR",termsVersion:"preview-initial-membership-v1",reference:"p5-"+"a".repeat(32),createdAt:now-100,status:"bound",providerId:"provider-1",checkoutUrl:"https://securecheckout.sandbox.hit-pay.com/payment-request/test"},encode=x=>({environment:"sandbox-qa",stateVersion:"v",stateJson:JSON.stringify(x)}),parent={parentId,accountStatus:"preview-test",emailVerified:true,email:parentId+"@example.invalid"};
test("A8 initial pending, reconciliation and verified-but-unapplied are distinct, no checkout URL exposed",async()=>{let record=p,binding=null;const db={get:async(c,k)=>c==="Parents"?parent:k==="p5-checkout"?encode(record):k==="p6-binding"?binding:null};const run=()=>paymentDetail({db,crypto,clock,parentId});assert.equal((await run()).transactions[0].status,"checkout-pending");record={...p,status:"reserved",providerId:undefined,checkoutUrl:undefined};assert.equal((await run()).transactions[0].status,"reconciliation-required");record={...p,status:"verified",paymentId:"payment-1",verifiedAt:now-50};await assert.rejects(run);binding=encode({scope:"m1-p6-payment-binding",parentId,reference:p.reference,providerId:p.providerId,paymentId:"payment-1",amountMinor:36000,currency:"MYR"});const d=await run();assert.equal(d.transactions[0].status,"verified-not-applied");assert.equal(JSON.stringify(d).includes("securecheckout"),false);assert.equal(JSON.stringify(d).includes("@example.invalid"),false);});
test("A8 read-only authorized directory and recheck, no checkout is not a failed payment",async()=>{const actor={staffId:"staff-reviewer-00001",version:"v",permissions:["finance:read"]},args={input:{action:"payment-families",page:1},db:{listPreviewPaymentParents:async()=>({total:1,items:[parentId]}),get:async(c)=>c==="Parents"?parent:null},clock,membershipCryptoFor:async()=>crypto,resolveStaff:async()=>actor};const r=await adminPayments(args);assert.equal(r.items[0].available,true);assert.equal(r.items[0].latest,null);assert.equal((await adminPayments({...args,resolveStaff:async()=>({...actor,permissions:[]})})).status,"ADMIN_ACCESS_REQUIRED");let n=0;assert.equal((await adminPayments({...args,resolveStaff:async()=>++n===1?actor:null})).status,"ADMIN_ACCESS_REQUIRED");});

test("B7.3 displays closed unpaid initial checkout and linked archive without payment or membership dates",async()=>{
 const oldReference="p5-"+"c".repeat(32),currentReference="p5-"+"d".repeat(32);
 const original={...p,reference:oldReference,status:"reserved",providerId:undefined,checkoutUrl:undefined,createdAt:now-300,terminalProof:{providerId:"old-provider",status:"expired",observedAt:now-200}};
 const archive={scope:"m1-p5-closed-checkout-v1",parentId,reference:oldReference,providerId:"old-provider",status:"expired",amountMinor:36000,currency:"MYR",original};
 let active=original,saved=encode(archive);
 const db={get:async(c,k)=>c==="Parents"?parent:k==="p5-checkout"?encode(active):k==="p5-closed-"+"b".repeat(64)?saved:null};
 const run=()=>paymentDetail({db,crypto,clock,parentId});
 let d=await run();assert.equal(d.transactions.length,1);assert.equal(d.transactions[0].status,"closed-unpaid");assert.equal(d.transactions[0].paymentId,null);
 active={...p,reference:currentReference,previousClosedReference:oldReference};
 d=await run();assert.deepEqual(d.transactions.map(x=>[x.reference,x.status]),[[currentReference,"checkout-pending"],[oldReference,"closed-unpaid"]]);assert.equal(d.transactions[1].providerId,"old-provider");assert.equal(d.transactions[1].startsAt,null);assert.equal(d.transactions[1].expiresAt,null);
 saved=encode({...archive,parentId:"wrong-parent"});await assert.rejects(run);
 saved=null;await assert.rejects(run);
 saved=encode({...archive,original:{...original,previousClosedReference:currentReference}});await assert.rejects(run);
});

test("PF11 payment pages bound family concurrency, preserve order and isolate unavailable records",async()=>{
 const ids=Array.from({length:10},(_,i)=>"qa-j2-"+String(i+1).padStart(64,"0"));
 const actor={staffId:"staff-reviewer-00001",version:"v",permissions:["finance:read"]};
 let concurrent=0,peak=0,listReads=0;const ownerReads=new Map(),events=[];
 const db={listPreviewPaymentParents:async()=>{listReads++;events.push("directory");return {total:10,items:ids};},get:async(c,k)=>{
  if(c!=="Parents")return null;
  const n=(ownerReads.get(k)??0)+1;ownerReads.set(k,n);
  if(n===1){concurrent++;peak=Math.max(peak,concurrent);await new Promise(setImmediate);concurrent--;}
  if(k===ids[4])return null;
  return {parentId:k,accountStatus:"preview-test",emailVerified:true,email:k+"@example.invalid"};
 }};
 const r=await adminPayments({input:{action:"payment-families",page:1},db,clock,membershipCryptoFor:async()=>crypto,resolveStaff:async()=>actor});
 assert.equal(r.status,"PAYMENT_FAMILIES");assert.equal(peak,3);assert.equal(listReads,2);
 assert.deepEqual(r.items.map(x=>x.parentId),ids);assert.equal(r.items[4].available,false);assert.equal(r.items.filter(x=>x.available).length,9);
 for(const k of ids.filter(x=>x!==ids[4]))assert.equal(ownerReads.get(k),2);
});
test("PF11 changed payment page still fails closed after bounded retrieval",async()=>{
 const actor={staffId:"staff-reviewer-00001",version:"v",permissions:["finance:read"]};let reads=0;
 const db={get:async c=>c==="Parents"?parent:null,listPreviewPaymentParents:async()=>++reads===1?{total:1,items:[parentId]}:{total:0,items:[]}};
 const r=await adminPayments({input:{action:"payment-families",page:1},db,clock,membershipCryptoFor:async()=>crypto,resolveStaff:async()=>actor});
 assert.equal(r.status,"PAYMENT_DIRECTORY_CHANGED");
});
