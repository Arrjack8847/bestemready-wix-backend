import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {response} from 'wix-http-functions';
import {revision} from 'backend/v2/release-revision';
import {admitNativeBusinessRoute} from 'backend/v2/cloud-business-admission';
const getSecretValue=elevate(secrets.getSecretValue);
const reply=(status,body)=>response({status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'},body:JSON.stringify(body)});
export async function nativeBusiness(request){
 try{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers?.['content-type']??''))return reply(400,{ok:false,code:'INVALID_INPUT'});
  const n=request.headers?.['content-length'];
  if(n&&(!/^\d+$/.test(n)||Number(n)>18432))return reply(413,{ok:false,code:'INVALID_INPUT'});
  const raw=await request.body.text();if(Buffer.byteLength(raw,'utf8')>18432)return reply(413,{ok:false,code:'INVALID_INPUT'});
  const r=await admitNativeBusinessRoute({envelope:JSON.parse(raw),revision,getSecretValue});return reply(r.status,r.body);
 }catch{return reply(503,{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'})}
}
