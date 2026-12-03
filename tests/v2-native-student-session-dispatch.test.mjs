import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'crypto';
import {dispatchNativeStudentSession} from '../src/backend/v2/native-student-session-dispatch.js';
import {createAccountService} from '../src/backend/v2/account-service.js';
import {createStudentAuthCrypto} from '../src/backend/v2/student-auth-crypto.js';
import {createNativeBusinessInvocation} from '../src/backend/v2/native-business-invocation.js';
import {signNativeBusinessResponse,verifyNativeBusinessResponse} from '../src/backend/v2/native-business-response.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''),revision='a'.repeat(40),origin='http://localhost:8000',now=1796288400000;
const make=(operation,body,sessionCookie=null)=>createNativeBusinessInvocation({key,revision,origin,method:'POST',operation,requestId:randomUUID(),payload:{body},sessionCookie,now});
const fixture=async()=>{
 const crypto=createStudentAuthCrypto({VERCEL_ENV:'preview',STUDENT_AUTH_SECRET:key});
 let state={students:[],sessions:[],rates:[]},version='initial';
 const store={async read(){return {state:structuredClone(state),version}},async compareAndSet(expected,next,mutation,guard){if(expected!==version)return {status:'conflict'};if(!guard(structuredClone(state)))return {status:'denied'};state=structuredClone(next);version=mutation??randomUUID();return {status:'committed',version}}};
 for(const [id,nickname,pin] of [['one','robo','012345'],['two','drone','654321']])state.students.push({id,normalizedNickname:nickname,credentialVersion:'v-'+id,pinHash:await crypto.hashPin(id,pin)});
 const accounts=createAccountService({store,crypto,clock:()=>now,newId:randomUUID,dummyCredential:await crypto.hashPin('dummy','000000'),limits:{global:20,nickname:3,windowMs:60000,sessionMs:3600000}});
 return {accounts,store,async run(e){return dispatchNativeStudentSession({envelope:e,accounts,clock:()=>now})}};
};
test('native student sign in, sibling switch and logout use actual account service and separate cookie',async()=>{
 const f=await fixture(),e=make('auth/sign-in',{nickname:' Robo ',pin:'012345'}),a=await f.run(e);
 assert.equal(a.status,200);assert.deepEqual(a.result.value,{status:'signed-in'});
 const old=a.setCookie.split(';')[0],bearer=old.split('=')[1];
 assert.equal((await f.accounts.resolve(bearer)).id,'one');assert.ok(!JSON.stringify(a.result).includes(bearer));
 const signed=signNativeBusinessResponse({key,envelope:e,...a,now});
 assert.equal(verifyNativeBusinessResponse({key,envelope:e,response:signed,status:a.status,setCookie:a.setCookie,now}),true);
 assert.equal(verifyNativeBusinessResponse({key,envelope:e,response:signed,status:a.status,setCookie:null,now}),false);
 const b=await f.run(make('auth/sign-in',{nickname:'drone',pin:'654321'},old));
 assert.equal(b.status,200);assert.equal(await f.accounts.resolve(bearer),null);
 const current=b.setCookie.split(';')[0];assert.equal((await f.accounts.resolve(current.split('=')[1])).id,'two');
 const out=await f.run(make('auth/sign-out',{},current));assert.equal(out.result.value.status,'signed-out');
 assert.equal(await f.accounts.resolve(current.split('=')[1]),null);
 assert.equal(out.setCookie,'__Host-bsr-v2-student=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict');
});
test('wrong role, invalid schema and wrong PIN never issue a cookie',async()=>{
 const f=await fixture();
 for(const e of [make('auth/sign-in',{nickname:'robo',pin:'012345',studentId:'two'}),make('auth/sign-in',{nickname:'robo',pin:'012345'},'__Host-bsr-v2-parent-proof='+'a'.repeat(43)),make('auth/sign-in',{nickname:'robo',pin:'999999'}),make('auth/sign-out',{})]){
  const r=await f.run(e);assert.notEqual(r.status,200);assert.equal(r.setCookie,null);
 }
 assert.equal((await f.store.read()).state.sessions.length,0);
});
test('duplicate nickname denies rather than authenticating arbitrary student',async()=>{
 const f=await fixture(),snap=await f.store.read();snap.state.students.push({...snap.state.students[0],id:'duplicate'});
 await f.store.compareAndSet(snap.version,snap.state,'duplicated',()=>true);
 const r=await f.run(make('auth/sign-in',{nickname:'robo',pin:'012345'}));assert.equal(r.status,401);assert.equal(r.setCookie,null);
});
