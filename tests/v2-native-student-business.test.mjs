import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'crypto';
import {createLocalCentreRuntime} from '../src/backend/v2/centre-runtime.js';
import {createLearningService,createLearningLedger} from '../src/backend/v2/v2-learning-ledger.js';
import * as contracts from '../src/backend/v2/contracts.js';
import {dispatchNativeStudentBusiness} from '../src/backend/v2/native-student-business-dispatch.js';
import {createNativeBusinessInvocation} from '../src/backend/v2/native-business-invocation.js';
import {signNativeBusinessResponse,verifyNativeBusinessResponse} from '../src/backend/v2/native-business-response.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''),revision='a'.repeat(40),origin='http://localhost:8000',now=Date.parse('2026-11-30T08:00:00+08:00');
const cookie=id=>'__Host-bsr-v2-student='+id.repeat(43);
const make=(method,operation,payload,sessionCookie=cookie('a'),requestId=randomUUID())=>createNativeBusinessInvocation({key,revision,origin,method,operation,requestId,payload,sessionCookie,now});
function fixture(){
 let version='initial';
 let state=Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants'.split(' ').map(k=>[k,[]]));
 const catalog={version:'catalog1',levels:Array.from({length:6},(_,i)=>({level:i+1,approved:true,version:'c'+(i+1),activities:['learning','building','quiz'].map(mode=>({id:mode+(i+1),mode}))}))};
 for(const id of ['a','b']){state.students.push({id,fullName:'Synthetic '+id,credentialVersion:'v-'+id,enrolledAt:new Date(now).toISOString()});state.periods.push({id:'period-'+id,studentId:id,status:'paid',startAt:now-86400000,endAtExclusive:now+86400000*4});}
 state.learningLedgers=['a','b'].map(id=>createLearningLedger(id,'ledger-'+id));state.catalogAssignments=['a','b'].map(studentId=>({studentId,catalog}));
 const store={async read(){return {state:structuredClone(state),version}},async compareAndSet(expected,next,mutation,guard){if(expected!==version)return {status:'conflict'};if(guard&&!guard(structuredClone(state)))return {status:'denied'};state=structuredClone(next);version=mutation;return {status:'committed',version}}};
 const auth={resolveSnapshot(request,s){const raw=request.headers.get('cookie'),id=raw===cookie('a')?'a':raw===cookie('b')?'b':null;return id&&s.students.some(x=>x.id===id)?{principal:{role:'student',studentId:id,version:'v-'+id},deviceId:'device-'+id}:null},async resolvePrincipal(r){return this.resolveSnapshot(r,(await store.read()).state)?.principal??null}};
 const centre=createLocalCentreRuntime({scope:'isolated-local-test',store,auth,clock:()=>now,projectGrant:ctx=>({status:contracts.learningBoundary(ctx),grant:null}),resolveAdminSnapshot:()=>null,resolveCentreAdminSnapshot:()=>null,resolveVerifiedActivityEvidence:()=>null,selectWaiter:()=>null});
 const learning=createLearningService({authority:centre.authority,boundary:contracts.learningBoundary,isCommand:contracts.isCommand,principalScope:contracts.principalScope});
 return {store,async run(e,recoverOnly=false){return dispatchNativeStudentBusiness({envelope:e,services:{auth,centre,learning},clock:()=>now,recoverOnly})}};
}
test('native booking command commits once; receipt recovery is account-bound',async()=>{
 const f=fixture(),slots=await f.run(make('GET','booking/slots',{query:{}}));
 assert.equal(slots.status,200);
 const id='booking-1',cmd=make('POST','booking/create',{body:{requestId:id,expectedVersion:slots.result.version,input:{slotId:'2026-11-30_10_robotics'}}},cookie('a'),id);
 const r=await f.run(cmd);assert.equal(r.status,200);assert.equal(r.result.value.status,'committed');
 assert.deepEqual((await f.run(cmd,true)).result,r.result);
 const mismatched=make('POST','booking/create',{body:{requestId:id,expectedVersion:slots.result.version,input:{slotId:'2026-11-30_11_robotics'}}},cookie('a'),id);
 assert.equal((await f.run(mismatched,true)).status,503);
 assert.equal((await f.store.read()).state.bookings.length,1);
 const receipt=make('GET','commands/status',{query:{operation:'booking/create',requestId:id}},cookie('b'));
 assert.equal((await f.run(receipt)).status,503);
 assert.equal((await f.run(make('GET','commands/status',{query:{operation:'booking/create',requestId:id}}))).status,200);
 const forged=make('POST','booking/create',{body:{requestId:'other',expectedVersion:'initial',input:{slotId:'2026-11-30_10_robotics'}}},cookie('a'),'mismatch');
 assert.equal((await f.run(forged)).status,400);
});
test('signed dashboard, history and booking projections never expose account records',async()=>{
 const f=fixture(),e=make('GET','student/dashboard',{query:{}}),r=await f.run(e);
 assert.equal(r.status,200);assert.equal(r.result.value.studentId,'a');
 const signed=signNativeBusinessResponse({key,envelope:e,status:r.status,result:r.result,now:r.serverNow});
 assert.equal(verifyNativeBusinessResponse({key,envelope:e,response:signed,status:200,now}),true);
 assert.throws(()=>signNativeBusinessResponse({key,envelope:e,status:200,result:{...r.result,value:{...r.result.value,pinHash:'secret'}},now}),/INVALID_BUSINESS_RESPONSE/);
 const h=await f.run(make('GET','learning/history',{query:{}}));assert.equal(h.status,200);
 assert.equal((await f.run(make('GET','learning/resume',{query:{level:'1'}}))).status,403);
 assert.equal((await f.run(make('GET','student/dashboard',{query:{}},'__Host-bsr-v2-parent-proof='+'a'.repeat(43)))).status,400);
});
