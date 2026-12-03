import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {response} from 'wix-http-functions';
import {revision} from 'backend/v2/release-revision';
import {admitNativeBusinessRoute} from 'backend/v2/cloud-business-admission';
import {dispatchNativeWixBusiness} from 'backend/v2/native-business-runtime-dispatch';
const getSecretValue=elevate(secrets.getSecretValue);
const reply=(status,body,setCookie)=>response({status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',...(setCookie?{'Set-Cookie':setCookie}:{})},body:JSON.stringify(body)});
export async function nativeBusiness(request){
 try{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers?.['content-type']??''))return reply(400,{ok:false,code:'INVALID_INPUT'});
  const n=request.headers?.['content-length'];
  if(n&&(!/^\d+$/.test(n)||Number(n)>18432))return reply(413,{ok:false,code:'INVALID_INPUT'});
  const raw=await request.body.text();if(Buffer.byteLength(raw,'utf8')>18432)return reply(413,{ok:false,code:'INVALID_INPUT'});
  const envelope=JSON.parse(raw);
  const r=envelope&&Object.hasOwn(envelope,'payload')?await dispatchNativeWixBusiness(envelope):await admitNativeBusinessRoute({envelope,revision,getSecretValue});
  return reply(r.status,r.body,r.setCookie);
 }catch{return reply(503,{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'})}
}
