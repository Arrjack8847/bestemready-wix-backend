import {validBridgeKey} from './cloud-probe-protocol.js';
import {verifyRouteAdmission,signRouteHold} from './cloud-business-wire.js';
// No real request body is accepted until the native authority is independently accepted.
export async function admitNativeBusinessRoute({envelope,revision,getSecretValue,clock=Date.now}={}){
 try{
  const [key,origin]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(async name=>(await getSecretValue(name))?.value));
  if(!validBridgeKey(key)||!origin)return {status:503,body:{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}};
  if(!verifyRouteAdmission({key,envelope,revision,origin,now:clock()}))return {status:403,body:{ok:false,code:'FORBIDDEN'}};
  return {status:503,body:signRouteHold({key,envelope})};
 }catch{return {status:503,body:{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}}}
}
