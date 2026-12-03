import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runtimeFor} from './v2-wix-qa-fixture.mjs';
import {prepareNativeProviders} from '../src/backend/v2/wix-native-providers-core.js';
import {createNativeOneOffSandboxTransport} from '../src/backend/v2/hitpay-one-off.js';
const key=Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join('');
const second=Array.from({length:32},(_,i)=>(i+32).toString(16).padStart(2,'0')).join('');
const providerRef='11111111-1111-4111-8111-111111111111',operationId='22222222-2222-4222-8222-222222222222';
const origin='https://protected.example.invalid',recipient='learner@example.invalid';
const values={PARENT_AUTH_SECRET:key,STUDENT_AUTH_SECRET:second,RESEND_API_KEY:'fixture-resend',PARENT_PREVIEW_VERIFIED_SENDER:'verified@example.invalid',HITPAY_SANDBOX_API_KEY:'fixture-sandbox',HITPAY_SANDBOX_WEBHOOK_SALT:'fixture-salt'};
const input={operationId,attemptId:'attempt1',amountMinor:36000,currency:'MYR',environment:'sandbox',kind:'manual-membership'};
async function fixture(overrides={}){
 const calls=[];
 const request=async(url,init)=>{calls.push({url,init});if(url==='https://api.resend.com/emails')return new Response(JSON.stringify({id:'mail-fixture'}));return new Response(JSON.stringify({id:providerRef,reference_number:'bes-v2-'+operationId,amount:'360.00',currency:'MYR',allow_repeated_payments:false,status:'pending',url:'https://securecheckout.sandbox.hit-pay.com/payment-request/@fixture/'+providerRef+'/checkout'}));};
 const runtime=await runtimeFor(request);
 const config={runtime,getSecretValue:async name=>({value:values[name]}),selectRecipient:async(_r,e)=>e===recipient,reserveEmail:async()=>true,resolveApprovedReviewOrigin:async()=>({protected:true,origin}),resolveRequestId:async()=>providerRef,...overrides};
 return {config,calls,runtime};
}
test('native OTP path uses existing cryptography, admission, budget and challenge idempotency',async()=>{
 const f=await fixture(),p=await prepareNativeProviders(f.config);
 const code=p.parentCrypto.sixDigits();assert.match(code,/^\d{6}$/);
 await assert.rejects(p.mailerFor({},'foreign@example.invalid','otp/request'),/EMAIL_ADMISSION_DENIED/);
 assert.equal(f.calls.length,0);
 const m=await p.mailerFor({},recipient,'otp/request');
 await assert.rejects(m.sendParentCode('other@example.invalid',code,300000,'a'.repeat(32)),/TEST_OTP_NOT_ALLOWED/);
 await m.sendParentCode(recipient,code,300000,'a'.repeat(32));
 assert.equal(f.calls.length,1);const {url,init}=f.calls[0];assert.equal(url,'https://api.resend.com/emails');assert.equal(init.headers['Idempotency-Key'],'stem-parent-otp-'+'a'.repeat(32));assert.deepEqual(JSON.parse(init.body).to,[recipient]);
 const digest=await p.studentCrypto.hashPin('s1','123456');assert.equal(await p.studentCrypto.verifyPin('s1','123456',digest),true);assert.equal(await p.studentCrypto.verifyPin('s1','654321',digest),false);
});
test('native checkout remains RM360 one-off sandbox with trusted return and no automatic retry',async()=>{
 const f=await fixture(),p=await prepareNativeProviders(f.config);
 await assert.rejects(p.checkout.create({...input,environment:'production'}),/INVALID_PAYMENT_REQUEST/);
 assert.equal(f.calls.length,0);
 const result=await p.checkout.create(input);assert.equal(result.providerRef,providerRef);
 const {url,init}=f.calls[0];assert.equal(url,'https://api.sandbox.hit-pay.com/v1/payment-requests');assert.equal(init.body.get('amount'),'360.00');assert.equal(init.body.get('allow_repeated_payments'),'false');
 assert.equal((await p.checkout.lookup(input)).providerRef,providerRef);assert.equal(f.calls[1].init.method,'GET');
 assert.throws(()=>createNativeOneOffSandboxTransport({runtime:f.runtime,apiKey:'fixture',returnUrl:'https://foreign.invalid',approvedOrigin:origin}),/PREVIEW_RETURN_REQUIRED/);
});
test('provider preparation rejects missing secret or unprotected review; no external calls',async()=>{
 const f=await fixture();await assert.rejects(prepareNativeProviders({...f.config,getSecretValue:async()=>({value:''})}),/PROVIDER_SECRET_REQUIRED/);
 await assert.rejects(prepareNativeProviders({...f.config,resolveApprovedReviewOrigin:async()=>({protected:false,origin})}),/PROTECTED_REVIEW_REQUIRED/);
 assert.equal(f.calls.length,0);
 const p=await prepareNativeProviders({...f.config,reserveEmail:async()=>false});await assert.rejects(p.mailerFor({},recipient,'otp/request'),/EMAIL_ADMISSION_DENIED/);
});
