import test from 'node:test';
import assert from 'node:assert/strict';
import {createWixOnlyChallengeMailer,createPersistedOtpResolver} from '../src/backend/v2/native-otp-delivery.js';
import {createPreviewOtp} from '../src/backend/v2/preview-otp.js';
import {createAuthCrypto} from '../src/backend/v2/secure-auth-transport.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''),crypto=createAuthCrypto({VERCEL_ENV:'preview',PARENT_AUTH_SECRET:key}),email='qa@example.invalid';
function fixture(overrides={}){
 let now=1796280000000;const rows=new Map(),claims=new Set(),calls=[];let captured;
 const store={async get(c,id){return structuredClone(rows.get(c+id)??null)},async insert(c,id,next){if(rows.has(c+id))return false;rows.set(c+id,structuredClone(next));return true},async replaceIfVersion(c,id,v,next){if(rows.get(c+id)?.stateVersion!==v)return false;rows.set(c+id,structuredClone(next));return true}};
 const resolve=createPersistedOtpResolver({store,crypto,clock:()=>now});
 const opts={recipient:email,resolvePersistedChallenge:resolve,async reserveChallenge(e,id){assert.ok(await resolve({email:e,challengeId:id}));calls.push('reserve');if(claims.has(id))return false;claims.add(id);return true},async send(e,code,ttl,id){calls.push('send');captured={e,code,ttl,id};assert.ok(await resolve({email:e,code,challengeId:id}));},async requireAuthority(){},...overrides};
 const mailer=createWixOnlyChallengeMailer(opts),otp=createPreviewOtp({store,crypto,clock:{now:()=>now},recipient:email,accountType:'student-email-proof-v2',mailer});
 return {otp,mailer,calls,rows,advance:ms=>now+=ms,captured:()=>captured};
}
test('concurrent native requests persist digest, reserve once and establish single-use session',async()=>{
 const f=fixture(),r=await Promise.all([f.otp.requestCode(),f.otp.requestCode()]);
 assert.equal(r.filter(x=>x.ok).length,1);assert.deepEqual(f.calls,['reserve','send']);
 const {e,code,ttl,id}=f.captured();assert.ok(!JSON.stringify([...f.rows]).includes('"code":'));
 await assert.rejects(f.mailer.sendParentCode(e,code,ttl,id),/EMAIL_ADMISSION_DENIED/);
 const v=await f.otp.verifyCode(code);assert.equal(v.status,'VERIFIED');assert.equal((await f.otp.status(v.token)).status,'VERIFIED');
 assert.equal((await f.otp.verifyCode(code)).ok,false);
});
test('hold, invalid admission, quota denial and uncertain storage never deliver',async()=>{
 for(const overrides of [{requireAuthority:()=>{throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}},{reserveChallenge:async()=>false},{reserveChallenge:async()=>{throw Error('LOST_ACK')}}]){
  const f=fixture(overrides);assert.equal((await f.otp.requestCode()).ok,false);assert.ok(!f.calls.includes('send'));
 }
 assert.throws(()=>createWixOnlyChallengeMailer({recipient:'bad'}),/NATIVE_OTP_ADMISSION_REQUIRED/);
});
test('expired challenges and provider uncertainty cannot resend same challenge',async()=>{
 const f=fixture();await f.otp.requestCode();const {e,code,ttl,id}=f.captured();f.advance(300000);
 assert.equal((await f.otp.verifyCode(code)).ok,false);await assert.rejects(f.mailer.sendParentCode(e,code,ttl,id),/EMAIL_ADMISSION_DENIED/);
 const uncertain=fixture({send:async()=>{throw Error('DELIVERY_UNCONFIRMED')}});
 assert.equal((await uncertain.otp.requestCode()).status,'DELIVERY_UNCONFIRMED');
 assert.equal((await uncertain.otp.requestCode()).status,'COOLDOWN');assert.deepEqual(uncertain.calls,['reserve']);
});
