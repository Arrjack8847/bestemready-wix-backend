import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteAdmission,verifyRouteAdmission,verifyRouteHold,allowedRoute} from '../src/backend/v2/cloud-business-wire.js';
import {admitNativeBusinessRoute} from '../src/backend/v2/cloud-business-admission.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''),revision='a'.repeat(40),origin='https://review.example.vercel.app',now=1796280000000;
const args={key,revision,origin,now,nonce:'b'.repeat(64),method:'POST',operation:'parent/otp/request'};
const envelope=createRouteAdmission(args);
const getSecretValue=async name=>({value:name==='V2_REVIEW_BRIDGE_KEY'?key:origin});
test('native route request is bound to exact method, operation, revision, origin and freshness',()=>{
 assert.equal(verifyRouteAdmission({key,envelope,revision,origin,now}),true);
 for(const e of [{...envelope,method:'GET'},{...envelope,operation:'auth/sign-in'},{...envelope,origin:'https://wrong.vercel.app'},{...envelope,payload:{pin:'000000'}},{...envelope,revision:'d'.repeat(40)}])assert.equal(verifyRouteAdmission({key,envelope:e,revision,origin,now}),false);
 assert.equal(verifyRouteAdmission({key,envelope,revision,origin,now:now+30001}),false);
 assert.equal(allowedRoute('POST','parent/registration/checkout/open'),true);
 assert.throws(()=>createRouteAdmission({...args,operation:'admin/delete-all'}),/ROUTE_ADMISSION_REQUIRED/);
});
test('authentic business routes receive signed hold, never a business success or provider action',async()=>{
 const r=await admitNativeBusinessRoute({envelope,revision,getSecretValue,clock:()=>now});
 assert.equal(r.status,503);assert.equal(r.body.code,'LIVE_AUTHORITY_NOT_ACCEPTED');assert.equal(verifyRouteHold({key,envelope,result:r.body}),true);
 assert.equal(verifyRouteHold({key,envelope,result:{...r.body,ok:true}}),false);
 assert.equal((await admitNativeBusinessRoute({envelope:{...envelope,signature:'c'.repeat(64)},revision,getSecretValue,clock:()=>now})).status,403);
 assert.equal((await admitNativeBusinessRoute({envelope,revision,getSecretValue:async()=>({value:''})})).status,503);
});
