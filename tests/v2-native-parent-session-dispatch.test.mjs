import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchNativeParentSession} from '../src/backend/v2/native-parent-session-dispatch.js';
const origin='https://review-fixture.vercel.app';
const envelope=(operation,body,sessionCookie=null)=>({method:'POST',operation,origin,requestId:'fixture-request',payload:{body},sessionCookie});
const fixture=()=>{
 const calls=[],session='f'.repeat(43),accountId='b'.repeat(64),active=new Set([session]);
 const services={store:{async read(){return {version:'v1'}}},async resolveOtp(request,email,action){
 calls.push([request.operation,email,action,request.origin]);
 return {async requestCode(){return {ok:true,status:'CODE_SENT'}},async verifyCode(){return {ok:true,status:'VERIFIED',token:session}}};
 },sessionAccess:{async resolveIdentity(t){return active.has(t)?{accountId,accountType:'student-email-proof-v2'}:null},async logout(t){active.delete(t)}}};
 return {services,calls,session,active};
};
test('recipient is normalized and action and origin are bound',async()=>{
 const {services,calls}=fixture(),r=await dispatchNativeParentSession({envelope:envelope('parent/otp/request',{email:' Fixture@EXAMPLE.COM '}),services});
 assert.equal(r.status,200);assert.equal(r.result.value.status,'CODE_SENT');assert.equal(r.setCookie,null);
 assert.deepEqual(calls,[['parent/otp/request','fixture@example.com','otp/request',origin]]);
});
test('wrong role and extra fields fail before calling provider',async()=>{
 const {services,calls,session}=fixture();
 for(const e of [envelope('parent/otp/request',{email:'fixture@example.com',extra:true}),envelope('parent/otp/request',{email:'fixture@example.com'},'__Host-bsr-v2-student='+session)])assert.notEqual((await dispatchNativeParentSession({envelope:e,services})).status,200);
 assert.equal(calls.length,0);
});
test('hold state is mapped without success or cookie',async()=>{
 for(const code of ['LIVE_AUTHORITY_NOT_ACCEPTED','EMAIL_QUOTA_CUTOVER_NOT_ACCEPTED']){
  const {services}=fixture();services.resolveOtp=async()=>{throw Error(code)};
  const r=await dispatchNativeParentSession({envelope:envelope('parent/otp/request',{email:'fixture@example.com'}),services});
  assert.deepEqual(r,{status:503,result:{ok:false,code},setCookie:null});
 }
});
test('logout revokes session before clearing it',async()=>{
 const {services,session,active}=fixture(),e=envelope('parent/logout',{},'__Host-bsr-v2-parent-proof='+session);
 const r=await dispatchNativeParentSession({envelope:e,services});
 assert.equal(r.status,200);assert.equal(active.size,0);assert.equal(r.setCookie,'__Host-bsr-v2-parent-proof=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict');
});

test('controlled verification returns parent session in cookie only',async()=>{
 const {services,session}=fixture();const r=await dispatchNativeParentSession({envelope:envelope('parent/otp/verify',{email:'fixture@example.com',code:'000000'}),services});
 assert.equal(r.status,200);assert.equal(r.result.value.status,'VERIFIED');assert.equal(r.setCookie,'__Host-bsr-v2-parent-proof='+session+'; Max-Age=300; Path=/; Secure; HttpOnly; SameSite=Strict');assert.equal(JSON.stringify(r.result).includes(session),false);
});
test('unconfirmed session write fails closed',async()=>{
 const {services,active}=fixture();services.store.read=async()=>{throw Error('unconfirmed')};
 const r=await dispatchNativeParentSession({envelope:envelope('parent/otp/verify',{email:'fixture@example.com',code:'000000'}),services});assert.equal(r.status,503);assert.equal(r.setCookie,null);assert.equal(active.size,0);
});
