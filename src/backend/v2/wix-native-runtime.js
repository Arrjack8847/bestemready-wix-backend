import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {fetch} from 'wix-fetch';
import wixData from 'wix-data';
import {revision} from 'backend/v2/release-revision';
import {verifyNativeSiteContext,openAttestedNativeQaRuntime} from './wix-native-attestation.js';
import {bindLiveBusinessAuthority,namespaceBinding,requireQaRuntime} from './wix-qa-runtime.js';
const getSecretValue=elevate(secrets.getSecretValue);
const readNativeItem=(collection,id)=>wixData.get(collection,id,{suppressAuth:true,suppressHooks:true,consistentRead:true});
// No caller-supplied attestor accepted by the actual Velo entrypoint.
const options=envelope=>({envelope,revision,getSecretValue,request:fetch,readNativeItem});
export async function verifyNativeWixSite(envelope){return verifyNativeSiteContext(options(envelope))}
export async function prepareNativeWixQaRuntime({envelope}={}){return openAttestedNativeQaRuntime(options(envelope))}

// The native business envelope has its own domain-separated verification; a
// bootstrap challenge cannot be promoted to a business invocation.
export async function prepareNativeWixBusinessRuntime({envelope}={}){
 const runtime=await openAttestedNativeQaRuntime({...options(envelope),purpose:'business-invocation'});
 const {profile,shardKey}=requireQaRuntime(runtime);
 const get=async name=>(await getSecretValue(name))?.value;
 const [key,origin,parent,student]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN',profile.parentSecret,profile.studentSecret].map(get));
 const keyBinding=namespaceBinding({shardKey,parent,student});
 await bindLiveBusinessAuthority({runtime,envelope,revision,origin,key,readNativeItem,keyBinding});
 return runtime;
}
