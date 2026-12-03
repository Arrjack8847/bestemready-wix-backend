import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeFor} from './v2-wix-qa-fixture.mjs';
import {prepareNativeSharedServices} from '../src/backend/v2/wix-native-shared-services.js';
import {createNativeCentreRuntime} from '../src/backend/v2/centre-runtime.js';
import {createNativeParentConsentAuthority} from '../src/backend/v2/parent-consent.js';
const empty=()=>Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants'.split(' ').map(k=>[k,[]]));
const fixture=async()=>{
 const state=empty();let calls=0;
 const request=async(url,init)=>{calls++;assert.equal(init.method,'GET');const u=new URL(url);const id=decodeURIComponent(u.pathname.split('/').pop());if(u.searchParams.get('dataCollectionId')==='V2Phase2AuthorityShards')return new Response('{}',{status:404});return new Response(JSON.stringify({dataItem:{id,dataCollectionId:'V2ProviderAcceptance',data:{schemaVersion:1,stateVersion:'initial',stateJson:JSON.stringify(state)}}}));};
 const runtime=await runtimeFor(request),context={identity:'reviewer',operation:'booking-read',requestId:'r1',expiresAt:Date.now()+30000};
 const policy=Object.fromEntries(['selectApprovedConsent','resolvePeriod','resolveAdmin','initializeAcademic','resolveRecoverySnapshot','resolveDeviceSnapshot','resolveAdminSnapshot','resolveCentreAdminSnapshot','projectGrant','resolveVerifiedActivityEvidence','selectWaiter','timerPolicy','observePayment'].map(k=>[k,()=>null]));policy.timerPolicy='student-start';policy.limits={global:20,nickname:3,windowMs:60000,sessionMs:3600000};
 const providers={parentCrypto:{sessionDigest:()=>''},studentCrypto:{hashPin:async()=> 'fixture-hash',verifyPin:async()=>false,sessionDigest:()=>'',sessionToken:()=>'',rateDigest:()=>''}};
 return {runtime,context,policy,providers,storageMode:'bounded-fixture',resolveAdmission:({context})=>({...context,allowed:true}),calls:()=>calls};
};
test('native composition binds account, parent, centre and learning to same request store, no provider call on construction',async()=>{
 const f=await fixture(),x=await prepareNativeSharedServices(f);
 assert.equal(x.authority,'LIVE_AUTHORITY_NOT_ACCEPTED');assert.equal(x.accounts.supportsRegistrationFence(x.store),true);assert.equal(typeof x.learning.command,'function');assert.equal(f.calls(),0);
 assert.deepEqual(await x.centre.slots(new Request('https://review.invalid/api/v2/booking/slots')),{ok:false,code:'UNAUTHENTICATED'});
 assert.equal(await x.consent.resolveParentProof('invalid'),null);
 assert.equal(f.calls(),2);
});
test('missing policy or fabricated authority fails before construction',async()=>{
 const f=await fixture();
 await assert.rejects(prepareNativeSharedServices({...f,policy:{...f.policy,resolveDeviceSnapshot:undefined}}),/NATIVE_POLICY_REQUIRED/);
 await assert.rejects(prepareNativeSharedServices({...f,policy:{...f.policy,timerPolicy:()=>null}}),/NATIVE_POLICY_REQUIRED:timerPolicy/);
 await assert.rejects(prepareNativeSharedServices({...f,runtime:{}}),/WIX_RUNTIME_NOT_ACCEPTED/);
 assert.throws(()=>createNativeCentreRuntime({runtime:f.runtime,store:{}}),/SHARED_QA_STORE_REQUIRED/);
 assert.throws(()=>createNativeParentConsentAuthority({runtime:f.runtime,store:{}}),/SHARED_QA_STORE_REQUIRED/);
 assert.equal(f.calls(),0);
});

test('default native mode refuses to silently use the old aggregate',async()=>{const f=await fixture();const service=await prepareNativeSharedServices({...f,storageMode:undefined});await assert.rejects(service.store.read(),/WIX_NOT_FOUND/);});
