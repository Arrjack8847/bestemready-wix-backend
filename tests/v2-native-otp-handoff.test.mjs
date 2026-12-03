import test from 'node:test';
import assert from 'node:assert/strict';
import {createOtpHandoffCore} from '../src/backend/v2/native-otp-handoff.js';
import {verifyOtpHandoff} from '../src/backend/v2/otp-handoff-wire.js';
import {createAuthCrypto} from '../src/backend/v2/secure-auth-transport.js';
const k=n=>Array.from({length:32},(_,i)=>(i+n).toString(16).padStart(2,'0')).join('');
const parentSecret=k(0),bridgeKey=k(32),crypto=createAuthCrypto({VERCEL_ENV:'preview',PARENT_AUTH_SECRET:parentSecret}),now=1796280000000,recipient='qa@example.invalid',origin='https://review.example.vercel.app',revision='a'.repeat(40);
function fixture(){
 const rows=new Map(),used=new Set(),sent=[];let at=now;
 const store={async get(c,id){return structuredClone(rows.get(c+id)??null)},async insert(c,id,x){if(rows.has(c+id))return false;rows.set(c+id,structuredClone(x));return true},async replaceIfVersion(c,id,v,x){if(rows.get(c+id)?.stateVersion!==v)return false;rows.set(c+id,structuredClone(x));return true}};
 const opts={store,crypto,recipient,origin,revision,bridgeKey,parentSecret,clock:()=>at,requireAuthority:()=>{},consumePermit:async p=>{if(used.has(p.challengeId))return false;used.add(p.challengeId);return true},send:async(e,code)=>sent.push({e,code})};
 const make=extra=>createOtpHandoffCore({...opts,...extra});
 return {make,sent,rows,setTime:x=>{at=x}};
}
test('native handoff seals code, verifies exact bridge context and delivers once with matching permit',async()=>{
 const f=fixture(),a=f.make(),r=await a.prepare();assert.equal(r.status,'HANDOFF_READY');assert.equal(f.sent.length,0);
 assert.equal(verifyOtpHandoff({key:bridgeKey,ticket:r.ticket,revision,origin,email:recipient,now}),true);
 assert.equal(Object.hasOwn(r.ticket,'code'),false);assert.equal(r.ticket.sealed.length,68);
 const permit={recipient,challengeId:r.ticket.challengeId,expiresAt:r.ticket.expiresAt};
 assert.deepEqual(await a.deliver({ticket:r.ticket,permit}),{ok:true,status:'CODE_SENT'});assert.match(f.sent[0].code,/^\d{6}$/);
 await assert.rejects(a.deliver({ticket:r.ticket,permit}),/EMAIL_ADMISSION_DENIED/);assert.equal(f.sent.length,1);
});
test('mismatched, expired, or tampered handoff and live hold cannot deliver',async()=>{
 const f=fixture(),a=f.make(),r=await a.prepare(),permit={recipient,challengeId:r.ticket.challengeId,expiresAt:r.ticket.expiresAt};
 await assert.rejects(a.deliver({ticket:{...r.ticket,sealed:'0'.repeat(68)},permit}),/OTP_HANDOFF_DENIED/);
 await assert.rejects(a.deliver({ticket:r.ticket,permit:{...permit,challengeId:'b'.repeat(32)}}),/OTP_HANDOFF_DENIED/);
 await assert.rejects(f.make({requireAuthority:()=>{throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}}).prepare(),/LIVE_AUTHORITY_NOT_ACCEPTED/);
 f.setTime(now+30000);await assert.rejects(a.deliver({ticket:r.ticket,permit}),/OTP_HANDOFF_DENIED/);assert.equal(f.sent.length,0);
});
