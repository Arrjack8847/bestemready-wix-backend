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
