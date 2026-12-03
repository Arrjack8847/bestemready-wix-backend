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
