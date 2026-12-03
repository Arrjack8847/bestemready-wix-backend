import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {fetch} from 'wix-fetch';
import {response} from 'wix-http-functions';
import {revision} from 'backend/v2/release-revision';
import {bootstrapNativeAnchor} from 'backend/v2/cloud-bootstrap-core';
const getSecretValue=elevate(secrets.getSecretValue);
const reply=(status,body)=>response({status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'},body:JSON.stringify(body)});
export async function nativeBootstrap(request){
 try{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers?.['content-type']??''))return reply(400,{ok:false});
  const length=request.headers?.['content-length'];if(length&&(!/^\d+$/.test(length)||Number(length)>2048))return reply(413,{ok:false});
  const raw=await request.body.text();if(Buffer.byteLength(raw)>2048)return reply(413,{ok:false});
  const r=await bootstrapNativeAnchor({envelope:JSON.parse(raw),revision,getSecretValue,request:fetch});
  return reply(r.status,r.body);
 }catch{return reply(503,{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'})}
}
