import test from 'node:test';
import assert from 'node:assert/strict';
import {createWixAdmissionStorage} from '../src/backend/v2/wix-request-storage.js';
function fixture(){
 const state=Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants'.split(' ').map(k=>[k,[]]));
 let row={schemaVersion:1,stateVersion:'initial',stateJson:JSON.stringify(state)},lost=false,conflict=false;
 const transport={readStrong:async()=>structuredClone(row),async conditionalReplace({expected,next}){if(expected!==row.stateVersion)return {status:'conflict'};if(conflict){conflict=false;row.stateVersion='successor';return {status:'conflict'}}row=structuredClone(next);if(lost){lost=false;throw Error('lost')}return {status:'committed',version:next.stateVersion}}};
 return {open:()=>createWixAdmissionStorage({transport,collection:'fixture',recordId:'fictional',scope:'isolated-wix-preview',authorize:()=>true}),lose:()=>lost=true,conflict:()=>conflict=true};
}
const request={identity:'fictional',operation:'booking',requestId:'request1',payloadDigest:'a'.repeat(64)};
const build=s=>{s.bookings.push({id:'booking1'});return s};
test('request wrapper forwards exact admitted version after conflict',async()=>{const f=fixture(),a=f.open(),seen=[];f.conflict();const r=await a.executeRequest({...request,build:(s,v)=>{seen.push(v);return build(s)}});assert.equal(r.status,'committed');assert.deepEqual(seen,['initial','successor'])});
test('restart replay after lost response does not repeat mutation',async()=>{const f=fixture();f.lose();const r=await f.open().executeRequest({...request,build});assert.equal(r.status,'unconfirmed');const a=f.open();assert.equal((await a.reconcile(r.version)).status,'committed');assert.equal((await a.executeRequest({...request,build:()=>assert.fail('replayed builder')})).status,'already-committed');assert.equal((await a.read()).state.bookings.length,1)});
test('concurrent duplicate requests commit once',async()=>{const f=fixture(),a=f.open();const results=await Promise.all([a.executeRequest({...request,build}),f.open().executeRequest({...request,build})]);assert.deepEqual(results.map(r=>r.status).sort(),['already-committed','committed']);assert.equal((await a.read()).state.bookings.length,1)});
test('same request with different payload is rejected',async()=>{const a=fixture().open();await a.executeRequest({...request,build});await assert.rejects(a.executeRequest({...request,payloadDigest:'b'.repeat(64),build}),/REQUEST_PAYLOAD_CONFLICT/)});
test('execute alias requires durable request metadata',async()=>{const a=fixture().open();await assert.rejects(a.execute({identity:request.identity,operation:request.operation,build:()=>assert.fail('unauthorized builder')}),/REQUEST_ID_REQUIRED/);assert.equal((await a.read()).state.bookings.length,0)});
test('execute and executeRequest share durable deduplication',async()=>{const f=fixture();assert.equal((await f.open().execute({...request,build})).status,'committed');assert.equal((await f.open().executeRequest({...request,build:()=>assert.fail('duplicate builder')})).status,'already-committed');assert.equal((await f.open().read()).state.bookings.length,1)});
