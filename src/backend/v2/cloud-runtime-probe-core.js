import {validBridgeKey,verifyProbe,signProbeResult} from './cloud-probe-protocol.js';
import {nativeQaProfile} from './wix-qa-namespace.js';
import {validPreviewEmail} from './secure-auth-transport.js';
// Only a verified, short-lived, exact-release server challenge may inspect configuration.
// The probe never sends email, creates payment requests, reads family records, or issues business authority.
export async function inspectNativeRuntime({probe,revision,getSecretValue,clock=Date.now}){
 if(typeof getSecretValue!=='function')return {status:503};
 const read=async name=>{try{const s=(await getSecretValue(name))?.value;return typeof s==='string'?s:'';}catch{return ''}};
 const [key,origin]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(read));
 if(!validBridgeKey(key)||!origin)return {status:503};
 if(!verifyProbe({key,probe,revision,origin,now:clock()}))return {status:403};
 const names=[nativeQaProfile.dataSecret,nativeQaProfile.shardSecret,nativeQaProfile.parentSecret,nativeQaProfile.studentSecret,'RESEND_API_KEY','PARENT_PREVIEW_VERIFIED_SENDER','HITPAY_SANDBOX_API_KEY','HITPAY_SANDBOX_WEBHOOK_SALT','HITPAY_BUSINESS_ID'];
 const [data,shard,parent,student,resend,sender,hitpay,salt,merchant]=await Promise.all(names.map(read));
 const printable=s=>/^[!-~]+$/.test(s);
 const distinct=[key,shard,parent,student].map(x=>x.toLowerCase());
 const unique=distinct.filter(Boolean).length===new Set(distinct.filter(Boolean)).size;
 const status={wixData:printable(data),shard:validBridgeKey(shard)&&unique,parentAuth:validBridgeKey(parent.toLowerCase())&&unique,studentAuth:validBridgeKey(student.toLowerCase())&&unique,resend:printable(resend)&&validPreviewEmail(sender)&&sender!=='onboarding@resend.dev',hitpay:printable(hitpay)&&printable(salt),merchant:/^[A-Za-z0-9_-]{1,128}$/.test(merchant)};
 return {status:200,body:signProbeResult({key,probe,status})};
}
