import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {fetch} from 'wix-fetch';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {openWixQaRuntime} from './wix-qa-runtime.js';
const getSecretValue=elevate(secrets.getSecretValue);
// Only a server-owned, independently verified attestor may call this factory.
// Actual runtime compatibility, credential presence and redirect/abort behavior must be verified before mounting.
export async function prepareNativeWixQaRuntime({attestRuntime}={}){
 return openWixQaRuntime({attestRuntime,getSecretValue,request:fetch,profile:nativeQaProfile});
}
