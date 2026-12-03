import {validBridgeKey} from './cloud-probe-protocol.js';
import {verifyRouteAdmission,signRouteHold} from './cloud-business-wire.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
import {signNativeBusinessResponse} from './native-business-response.js';
import {requireLiveAuthority} from './wix-qa-runtime.js';
// Native invocation traffic remains denied until genuine live authority AND
// durable dispatcher admission exist. Never invoke providers from this gate.
export async function admitNativeBusinessRoute({envelope,revision,getSecretValue,clock=Date.now}={}){
 try{
  const [key,origin]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(async name=>(await getSecretValue(name))?.value));
  if(!validBridgeKey(key)||!origin)return {status:503,body:{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}};
  const now=clock();
  if(verifyRouteAdmission({key,envelope,revision,origin,now}))return {status:503,body:signRouteHold({key,envelope})};
  if(!verifyNativeBusinessInvocation({key,envelope,revision,origin,now}))return {status:403,body:{ok:false,code:'FORBIDDEN'}};
  // Even a valid invocation proves only bridge identity. Preserve fail-closed
  // behavior if the runtime gate is later changed but dispatcher is not ready.
  try{requireLiveAuthority();}catch{}
  const status=503,result={ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'};
  return {status,body:signNativeBusinessResponse({key,envelope,status,result,now})};
 }catch{return {status:503,body:{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}}}
}
