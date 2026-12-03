import test from 'node:test';
import assert from 'node:assert/strict';
import {createPersistedOtpResolver,createChallengeBoundMailer} from '../src/backend/v2/native-otp-delivery.js';
import {createPreviewOtp} from '../src/backend/v2/preview-otp.js';
import {createAuthCrypto} from '../src/backend/v2/secure-auth-transport.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''),crypto=createAuthCrypto({VERCEL_ENV:'preview',PARENT_AUTH_SECRET:key}),now=1796280000000,email='qa@example.invalid';
function fixture(){
 const rows=new Map(),calls=[],permits=new Set();
 const store={async get(c,id){return structuredClone(rows.get(c+id)??null)},async insert(c,id,next){if(rows.has(c+id))return false;rows.set(c+id,structuredClone(next));return true},async replaceIfVersion(c,id,expected,next){if(rows.get(c+id)?.stateVersion!==expected)return false;rows.set(c+id,structuredClone(next));return true}};
 const resolve=createPersistedOtpResolver({store,crypto,clock:()=>now});
 const opts={recipient:email,resolvePersistedChallenge:resolve,async requestPermit(input){calls.push('permit');assert.deepEqual(Object.keys(input).sort(),['challengeId','email']);assert.ok(await resolve(input));return input},async consumePermit(p){calls.push('consume');if(permits.has(p.challengeId))return false;permits.add(p.challengeId);return true},async send(e,code,ttl,id){calls.push('send');assert.ok(await resolve({email:e,challengeId:id,code}));assert.equal(ttl,300000)},async requireAuthority(){calls.push('authority')}};
 const make=overrides=>createPreviewOtp({store,crypto,clock:{now:()=>now},recipient:email,accountType:'student-email-proof-v2',mailer:createChallengeBoundMailer({...opts,...overrides})});
 return {rows,calls,make,resolve,opts};
}
test('existing OTP engine persists challenge before quota permit, consumes once and verifies code before delivery',async()=>{
 const f=fixture();assert.deepEqual(await f.make().requestCode(),{ok:true,status:'CODE_SENT'});assert.deepEqual(f.calls,['authority','permit','consume','authority','send']);
 assert.deepEqual(await f.make().requestCode(),{ok:false,status:'COOLDOWN'});assert.equal(f.calls.filter(x=>x==='send').length,1);
 const row=[...f.rows.values()][0];assert.equal(await f.resolve({email,challengeId:row.challengeId,code:'not-code'}),null);
});
test('authority hold, missing permit and failed consumption prevent any delivery',async()=>{
 for(const overrides of [{requireAuthority:()=>{throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}},{requestPermit:async()=>null},{consumePermit:async()=>false}]){
  const f=fixture();assert.deepEqual(await f.make(overrides).requestCode(),{ok:false,status:'DELIVERY_UNCONFIRMED'});assert.ok(!f.calls.includes('send'));
 }
});
