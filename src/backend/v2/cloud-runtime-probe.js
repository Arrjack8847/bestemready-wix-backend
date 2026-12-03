import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {response} from 'wix-http-functions';
import {revision} from 'backend/v2/release-revision';
import {inspectNativeRuntime} from 'backend/v2/cloud-runtime-probe-core';
const getSecretValue=elevate(secrets.getSecretValue);
const reply=(status,body={ok:false})=>response({status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'},body:JSON.stringify(body)});
export async function runtimeProbe(request){
 try{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers?.['content-type']??''))return reply(400);
  const length=request.headers?.['content-length'];if(length&&(!/^\d+$/.test(length)||Number(length)>2048))return reply(413);
  const raw=await request.body.text();if(Buffer.byteLength(raw)>2048)return reply(413);
  const result=await inspectNativeRuntime({probe:JSON.parse(raw),revision,getSecretValue});
  return reply(result.status,result.body);
 }catch{return reply(503)}
}
