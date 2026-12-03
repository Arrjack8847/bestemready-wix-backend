// Explicit QA route composition; no business endpoint exported to Wix until runtime acceptance.
import {requireQaRuntime,requireLiveAuthority} from './wix-qa-runtime.js';
import {createV2LocalDispatcher} from './local-dispatcher.js';
const hold=()=>new Response(JSON.stringify({ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
const denied=()=>new Response(JSON.stringify({ok:false,code:'FORBIDDEN'}),{status:403,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
// The original dispatcher is fixture-only. Its use here is strictly for bounded, synthetic QA tests;
// never re-label fixture responses as native or live. No route mounts or real provider effects.
export function prepareQaApiRouter({runtime,origin,resolveProtectedReview,approveRequest,services,clock=Date.now}={}){
 requireQaRuntime(runtime);
 if(typeof origin!=='string'||new URL(origin).origin!==origin||!origin.startsWith('https://')||typeof resolveProtectedReview!=='function'||typeof approveRequest!=='function'||!services)throw Error('PROTECTED_REVIEW_REQUIRED');
 const dispatch=createV2LocalDispatcher({scope:'isolated-local-test',origin,auth:services.auth,centre:services.centre,learning:services.learning,approveRequest,mapAdminAction:services.mapAdminAction,readDashboard:services.readDashboard,authorizeCourse:services.authorizeCourse,readWixDocument:services.readWixDocument,clock});
 return async request=>{
  try{
   const u=new URL(request.url);
   if(u.origin!==origin||!u.pathname.startsWith('/api/v2/')||request.signal?.aborted||!['GET','POST'].includes(request.method)||request.headers.get('sec-fetch-site')!=='same-origin'||(request.headers.has('origin')&&request.headers.get('origin')!==origin)||(request.method==='POST'&&request.headers.get('origin')!==origin))return denied();
   // Protection is server-verified, not a browser boolean/header.
   if(await resolveProtectedReview(request)!==true)return denied();
   const op=u.pathname.slice('/api/v2/'.length);
   let handler;
   if(op.startsWith('parent/registration/'))handler=services.handleRegistration;
   else if(op.startsWith('parent/'))handler=services.handleParent;
   else if(op==='student/notification-preferences')handler=services.handleNotificationPreferences;
   else return await dispatch(request);
   if(await approveRequest(request,op)!==true||request.signal?.aborted||typeof handler!=='function')return denied();
   return await handler(request);
  }catch{return hold()}
 };
}
// Intentionally unusable until signed/independent live authority acceptance is implemented.
export function dispatchNativeBusinessApi(){try{requireLiveAuthority();}catch{return hold()}return hold()}
