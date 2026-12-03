import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBusinessInvocation,verifyNativeBusinessInvocation} from '../src/backend/v2/native-business-invocation.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join('');
const revision='a'.repeat(40),origin='https://review.example.vercel.app',now=1796280000000;
const args={key,revision,origin,now,nonce:'b'.repeat(64),method:'POST',operation:'booking/create',requestId:'request_1',payload:{body:{slotId:'robot-10'}}};
test('signed invocation binds exact method, operation, payload, session and release',()=>{
 const envelope=createNativeBusinessInvocation(args),verify=e=>verifyNativeBusinessInvocation({key,envelope:e,revision,origin,now});
 assert.equal(verify(envelope),true);
 for(const change of [{method:'GET'},{operation:'booking/cancel'},{payload:{body:{slotId:'robot-11'}}},{sessionCookie:'__Host-bsr-v2-student='+'x'.repeat(43)},{requestId:'request_2'},{revision:'c'.repeat(40)},{origin:'https://other.vercel.app'},{extra:true}])assert.equal(verify({...envelope,...change}),false);
 assert.equal(verifyNativeBusinessInvocation({key,envelope,revision,origin,now:now+30001}),false);
});
test('rejects unlisted routes, oversized content, malformed cookies and polluted query',()=>{
 for(const change of [{operation:'admin/delete-all'},{payload:{body:{text:'x'.repeat(16400)}}},{sessionCookie:'session=unsafe'},{payload:{body:[],query:{}}},{payload:{body:JSON.parse('{"__proto__":{"role":"admin"}}')}},{payload:{body:{value:NaN}}},{method:'GET',operation:'booking/slots',payload:{query:{day:['2026-12-03']}}}])assert.throws(()=>createNativeBusinessInvocation({...args,...change}),/BUSINESS_INVOCATION_REQUIRED/);
 const read=createNativeBusinessInvocation({...args,method:'GET',operation:'booking/slots',payload:{query:{day:'2026-12-03'}}});
 assert.equal(verifyNativeBusinessInvocation({key,envelope:read,revision,origin,now}),true);
});

import {createProbe,verifyProbe} from '../src/backend/v2/cloud-probe-protocol.js';
import {createRouteAdmission,verifyRouteAdmission} from '../src/backend/v2/cloud-business-wire.js';
import {createBootstrapChallenge,verifyBootstrapChallenge} from '../src/backend/v2/cloud-bootstrap-wire.js';
import {signNativeBusinessResponse,verifyNativeBusinessResponse} from '../src/backend/v2/native-business-response.js';
import {admitNativeBusinessRoute} from '../src/backend/v2/cloud-business-admission.js';
test('exact localhost review origin works across signed diagnostic and business protocols without granting authority',async()=>{
 const local='http://localhost:8000',opts={...args,origin:local};
 const probe=createProbe(opts),route=createRouteAdmission(opts),bootstrap=createBootstrapChallenge(opts),envelope=createNativeBusinessInvocation(opts);
 assert.equal(verifyProbe({...opts,probe}),true);
 assert.equal(verifyRouteAdmission({...opts,envelope:route}),true);
 assert.equal(verifyBootstrapChallenge({...opts,envelope:bootstrap}),true);
 assert.equal(verifyNativeBusinessInvocation({...opts,envelope}),true);
 for(const verify of [()=>verifyProbe({...opts,probe,origin}),()=>verifyRouteAdmission({...opts,envelope:route,origin}),()=>verifyBootstrapChallenge({...opts,envelope:bootstrap,origin}),()=>verifyNativeBusinessInvocation({...opts,envelope,origin})])assert.equal(verify(),false);
 const result={ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'},status=503;
 const response=signNativeBusinessResponse({key,envelope,status,result,now});
 assert.equal(verifyNativeBusinessResponse({key,envelope,response,status,now}),true);
 const held=await admitNativeBusinessRoute({envelope,revision,clock:()=>now,getSecretValue:async name=>({value:name==='V2_REVIEW_BRIDGE_KEY'?key:local})});
 assert.equal(held.status,503);
 assert.equal(verifyNativeBusinessResponse({key,envelope,response:held.body,status,now}),true);
});
test('localhost origin does not grant arbitrary loopback, port, scheme or URL variants',()=>{
 for(const bad of ['http://localhost:8001','http://127.0.0.1:8000','http://[::1]:8000','https://localhost:8000','http://localhost:8000/','http://localhost:8000.evil.example','http://localhost:8000@evil.example','http://localhost:8000?x=1','http://LOCALHOST:8000','http://evil.example:8000']){
  for(const create of [createProbe,createRouteAdmission,createBootstrapChallenge,createNativeBusinessInvocation])assert.throws(()=>create({...args,origin:bad}));
 }
});
