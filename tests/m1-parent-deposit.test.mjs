import {test} from "node:test";import assert from "node:assert/strict";import {createSandboxDepositRequest,verifyDeposit} from "../src/backend/m1/parent-deposit.js";
test("A9 fixed RM50 sandbox checkout and independent original payment verification",async()=>{const reference="deposit-12345678-1234-1234-1234-123456789abc",p={id:"request-1",reference_number:reference,amount:50,currency:"MYR",status:"pending",url:"https://securecheckout.sandbox.hit-pay.com/payment-request/test"};const create=createSandboxDepositRequest({apiKey:"fixture",request:async(u,o)=>{assert.equal(u,"https://api.sandbox.hit-pay.com/v1/payment-requests");assert.equal(o.method,"POST");assert.equal(o.headers["Content-Type"],"application/x-www-form-urlencoded");const fields=new URLSearchParams(o.body);assert.equal(fields.get("amount"),"50.00");assert.equal(fields.get("currency"),"MYR");assert.equal(fields.get("reference_number"),reference);assert.equal(fields.get("allow_repeated_payments"),"false");assert.equal(o.redirect,"error");return {ok:true,json:async()=>p};}});assert.equal((await create(reference)).providerId,p.id);const d={id:reference,providerId:p.id},o={merchant:"merchant-1",provider:{...p,business_id:"merchant-1",status:"completed",payments:[{id:"payment-1",status:"succeeded",currency:"MYR",amount:50,refunded_amount:0}]}};assert.equal(verifyDeposit(d,o),"payment-1");assert.equal(verifyDeposit(d,{...o,merchant:"other"}),null);assert.equal(verifyDeposit(d,{...o,provider:{...o.provider,amount:360}}),null);});

test("B7.6 confirms omitted deposit merchant identity with authenticated account and exact request list",async()=>{
 const {createSandboxPaymentLookup}=await import("../src/backend/m1/parent-payment-verification.js");
 const reference="deposit-12345678-1234-1234-1234-123456789abc",providerId="request-1",merchant="merchant-1";
 const d={id:reference,providerId};
 const p={id:providerId,reference_number:reference,amount:"50.00",currency:"MYR",status:"completed",payments:[{id:"payment-1",status:"succeeded",currency:"MYR",amount:"50.00",refunded_amount:0}]};
 for(const mode of ["match","wrong-merchant","missing-match","wrong-id","duplicate"]){
  const lookup=createSandboxPaymentLookup({apiKey:"fixture",merchant,request:async(u,o)=>{
   const x=new URL(u);assert.equal(x.origin,"https://api.sandbox.hit-pay.com");assert.equal(o.method,"GET");
   if(x.pathname.endsWith("/"+providerId))return new Response(JSON.stringify(p));
   if(x.pathname==="/v1/locations")return new Response(JSON.stringify({data:[{business_id:mode==="wrong-merchant"?"other":merchant}]}));
   assert.equal(x.searchParams.get("search"),reference);
   return new Response(JSON.stringify({data:mode==="missing-match"?[]:mode==="duplicate"?[{id:providerId,reference_number:reference},{id:"other",reference_number:reference}]:[{id:mode==="wrong-id"?"other":providerId,reference_number:reference}]}));
  }});
  assert.equal(verifyDeposit(d,await lookup(providerId)),mode==="match"?"payment-1":null);
 }
 assert.equal(verifyDeposit(d,{merchant,provider:p}),null);
});

test("B8.1 interrupted deposit recovers original checkout and settles once, without a second provider POST",async()=>{
 const {dispatchParentDeposit}=await import("../src/backend/m1/parent-deposit.js");
 const {createSandboxCheckoutSearch}=await import("../src/backend/m1/parent-membership-checkout.js");
 const {businessDay}=await import("../src/backend/m1/booking/policy.js");
 const now=1800000000000,clock={now:()=>now},studentId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),reference="deposit-12345678-1234-1234-1234-123456789abc",providerId="deposit-existing",merchant="merchant-1",checkoutUrl="https://securecheckout.sandbox.hit-pay.com/payment-request/test";
 const initial={scope:"combined-scheduling-preview-v1",bookings:[],commands:[],deposits:[{id:reference,childId:studentId,parentId,month:businessDay(now).slice(0,7),requestKey:"a".repeat(64),createdAt:now-100,status:"dispatching",amountMinor:5000,currency:"MYR",providerId:null,paymentId:null,eventKey:null,paidAt:null}]};
 let row={environment:"private-preview",stateVersion:"v1",stateJson:JSON.stringify(initial)},posts=0,status="pending",mode="wrong-reference";
 const db={get:async(c,k)=>c==="NizarSchedulingPreview"&&k==="combined-scheduling-preview-v1"?structuredClone(row):null,replaceIfVersion:async(c,k,v,next)=>{assert.equal(c,"NizarSchedulingPreview");assert.equal(k,"combined-scheduling-preview-v1");if(row.stateVersion!==v)return false;row=structuredClone(next);return true;}};
 const recoverySearchFor=async()=>createSandboxCheckoutSearch({apiKey:"fixture",request:async(u,o)=>{const parsed=new URL(u);assert.equal(parsed.origin,"https://api.sandbox.hit-pay.com");assert.equal(parsed.searchParams.get("search"),reference);assert.equal(o.method,"GET");return new Response(JSON.stringify({data:[{id:providerId,reference_number:reference}]}));}});
 const lookupFor=async()=>async id=>{assert.equal(id,providerId);return {merchant,provider:{id:providerId,business_id:merchant,reference_number:mode==="wrong-reference"?"other":reference,amount:"50.00",currency:"MYR",status,url:checkoutUrl,allow_repeated_payments:false,payments:status==="completed"?[{id:"deposit-payment",status:"succeeded",currency:"MYR",amount:50,refunded_amount:0}]:[]}};};
 const args={db,clock,parentId,studentId,accountId:"fixture",authority:async()=>parentId,recoverySearchFor,lookupFor,depositProviderFor:async()=>async()=>{posts++;throw Error("POST forbidden during recovery");}};
 const call=action=>dispatchParentDeposit({...args,input:{action}});
 assert.equal((await call("parent-deposit-verify")).body.status,"DEPOSIT_RECONCILIATION_REQUIRED");
 assert.equal(row.stateVersion,"v1");
 mode="match";
 const recovered=await call("parent-deposit-verify");
 assert.equal(recovered.body.deposit.status,"pending");assert.equal(recovered.body.deposit.checkoutUrl,checkoutUrl);
 assert.equal((await call("parent-deposit-create")).body.deposit.status,"pending");
 status="completed";
 const paid=await call("parent-deposit-verify");
 assert.equal(paid.body.deposit.status,"held");assert.equal(paid.body.deposit.held,5000);
 assert.equal((await call("parent-deposit-verify")).body.deposit.held,5000);
 const final=JSON.parse(row.stateJson);
 assert.equal(final.deposits.length,1);assert.equal(final.deposits[0].status,"settled");assert.equal(final.n4.ledger.filter(x=>x.kind==="paid").length,1);assert.equal(posts,0);
});

test("B8.2 terminal deposit closure preserves unpaid evidence without adding a ledger credit",async()=>{
 const {dispatchParentDeposit}=await import("../src/backend/m1/parent-deposit.js");
 const {businessDay}=await import("../src/backend/m1/booking/policy.js");
 const now=1800000000000,clock={now:()=>now},studentId="qa-j2-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64),reference="deposit-12345678-1234-1234-1234-123456789abc",providerId="deposit-existing",merchant="merchant-1",checkoutUrl="https://securecheckout.sandbox.hit-pay.com/payment-request/test";
 for(const kind of ["dispatching","pending"]){
  const original={id:reference,childId:studentId,parentId,month:businessDay(now).slice(0,7),requestKey:"a".repeat(64),createdAt:now-100,status:kind,amountMinor:5000,currency:"MYR",providerId:kind==="pending"?providerId:null,paymentId:null,eventKey:null,paidAt:null,...(kind==="pending"?{checkoutUrl}:{})};
  let row={environment:"private-preview",stateVersion:"v1",stateJson:JSON.stringify({scope:"combined-scheduling-preview-v1",bookings:[],commands:[],deposits:[original]})},payments=[{id:"uncertain",status:"pending"}],posts=0;
  const db={get:async(c,k)=>c==="NizarSchedulingPreview"&&k==="combined-scheduling-preview-v1"?structuredClone(row):null,replaceIfVersion:async(c,k,v,next)=>{if(row.stateVersion!==v)return false;row=structuredClone(next);return true;}};
  const lookupFor=async()=>async()=>({merchant,provider:{id:providerId,business_id:merchant,reference_number:reference,amount:"50.00",currency:"MYR",status:"expired",payments}});
  const args={db,clock,parentId,studentId,accountId:"fixture",authority:async()=>parentId,recoverySearchFor:async()=>async()=>providerId,lookupFor,depositProviderFor:async()=>async()=>{posts++;throw Error("no POST");}};
  const call=()=>dispatchParentDeposit({...args,input:{action:"parent-deposit-verify"}});
  assert.equal((await call()).body.ok,false);assert.equal(row.stateVersion,"v1");
  payments=[];
  assert.equal((await call()).body.ok,true);
  assert.equal((await call()).body.ok,true);
  const final=JSON.parse(row.stateJson);
  assert.equal(final.deposits.length,0);assert.equal(final.closedDeposits.length,1);assert.equal(final.closedDeposits[0].terminalProof.providerId,providerId);assert.equal(final.closedDeposits[0].paymentId,null);assert.equal(final.n4?.ledger?.length??0,0);assert.equal(posts,0);
 }
});
