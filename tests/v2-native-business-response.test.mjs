import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBusinessInvocation} from '../src/backend/v2/native-business-invocation.js';
import {signNativeBusinessResponse,verifyNativeBusinessResponse,parentProofCookie} from '../src/backend/v2/native-business-response.js';
import {admitNativeBusinessRoute} from '../src/backend/v2/cloud-business-admission.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''),revision='a'.repeat(40),origin='https://test-review.vercel.app',now=1796288400000;
const envelope=createNativeBusinessInvocation({key,revision,origin,method:'POST',operation:'parent/status',requestId:'req-1',payload:{body:{}},now});
test('full invocation receives authenticated correlated hold',async()=>{
 const r=await admitNativeBusinessRoute({envelope,revision,clock:()=>now,getSecretValue:async n=>({value:n==='V2_REVIEW_BRIDGE_KEY'?key:origin})});
 assert.equal(r.status,503);
 assert.equal(r.body.result.code,'LIVE_AUTHORITY_NOT_ACCEPTED');
 assert.ok(verifyNativeBusinessResponse({key,envelope,response:r.body,status:r.status,now}));
});
test('signed response rejects changed request, status, cookie or result',()=>{
 const status=503,result={ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'};
 const response=signNativeBusinessResponse({key,envelope,status,result,now}),args={key,envelope,response,status,now};
 assert.ok(verifyNativeBusinessResponse(args));
 for(const patch of [{status:200},{setCookie:parentProofCookie('A'.repeat(43))},{response:{...response,requestId:'other'}},{response:{...response,result:{ok:false,code:'POLICY_PENDING'}}},{now:now+30001}])assert.equal(verifyNativeBusinessResponse({...args,...patch}),false);
});
