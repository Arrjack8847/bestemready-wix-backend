import {fetch} from 'wix-fetch';
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {response} from 'wix-http-functions';
import {createWixStore} from './parent-auth/wix-store.js';
import {resolveOverviewStaff,readAdminOverview} from './admin-overview.js';
const getSecret=elevate(secrets.getSecretValue);
const secret=async n=>{const r=await getSecret(n);if(typeof r?.value!=='string'||!r.value.trim())throw Error('CONFIGURATION_REQUIRED');return r.value;};
const header=(req,name)=>{const v=Object.entries(req.headers||{}).filter(([k])=>k.toLowerCase()===name).map(([,v])=>v);return v.length===1&&typeof v[0]==='string'?v[0]:'';};
const reply=(status,body)=>response({status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(body)});
export async function adminOverviewPost(req){
 const key=header(req,'x-stem-combined-staff');
 if(req.query?.rc!=='test-site'||header(req,'origin')||header(req,'authorization')||header(req,'x-bsr-student-proof')||!(/^[a-f0-9]{64}$/.test(key)))return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
 try{
  const resolveStaff=async()=>resolveOverviewStaff({enabled:await secret('COMBINED_STAFF_ENABLED'),roster:await secret('COMBINED_STAFF_ROSTER_JSON'),key});
  if(!await resolveStaff())return reply(403,{ok:false,status:'ADMIN_ACCESS_REQUIRED'});
  const env={VERCEL_ENV:'preview',WIX_DEV_SITE_ID:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',WIX_DEV_DATA_API_KEY:await secret('DEV_DATA_API_KEY')};
  const request=(url,o)=>fetch(url,{method:o.method,headers:o.headers,...(o.body===undefined?{}:{body:o.body}),redirect:'error',timeout:10000});
  const result=await readAdminOverview({db:createWixStore(env,request),clock:{now:()=>Date.now()},resolveStaff});
  return reply(result.ok?200:result.status==='ADMIN_ACCESS_REQUIRED'?403:409,result);
 }catch{return reply(503,{ok:false,status:'ADMIN_OVERVIEW_UNAVAILABLE'});}
}
