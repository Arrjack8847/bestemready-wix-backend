// Only after genuine runtime attestation; no public handler or automatic reset.
import {requireQaRuntime} from './wix-qa-runtime.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {createPagedQaTransport} from './wix-paged-qa-transport.js';
const collection='V2ProviderAcceptance',recordId='qa-v2-phase2-authority-20261203-001';
export function emptyNativeQaState(){
 return Object.fromEntries('attempts students periods payments outbox rates sessions refunds audit bookings strikes commands waitlist offers attendance grants parentConsents providerEffects paymentInbox'.split(' ').map(k=>[k,[]]));
}
export async function initializeEmptyNativeSnapshot({runtime,deadline,signal}={}){
 const {profile}=requireQaRuntime(runtime);
 if(profile!==nativeQaProfile)throw Error('NATIVE_QA_NAMESPACE_REQUIRED');
 const t=createPagedQaTransport({runtime,providerTimeFence:true});
 try{const existing=await t.readStrong({collection,recordId,deadline,signal});return {status:'existing',version:existing.stateVersion};}
 catch(e){if(e.message!=='WIX_NOT_FOUND')throw e;}
 return t.initializeReviewedSnapshot({initial:{schemaVersion:1,stateVersion:'native-qa-initial-v1',stateJson:JSON.stringify(emptyNativeQaState())},deadline,signal});
}
