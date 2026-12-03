import {nativeAdminInput,adminDomainCommand,adminSessionCookie,clearAdminSessionCookie,validAdminResult} from './native-admin-business-schema.js';
const status={INVALID_INPUT:400,UNAUTHENTICATED:401,FORBIDDEN:403,CONFLICT:409,POLICY_PENDING:503,PROVIDER_UNVERIFIED:503,UNAVAILABLE:503,RECONCILIATION_REQUIRED:503,MEMBERSHIP_REQUIRED:403,LEVEL_LOCKED:403,CONTENT_UNAVAILABLE:503};
const fail=code=>({status:status[code]??503,result:{ok:false,code:Object.hasOwn(status,code)?code:'RECONCILIATION_REQUIRED'},setCookie:null});
export async function dispatchNativeAdminBusiness({envelope,services,clock=Date.now,recoverOnly=false}={}){
 try{
  const input=nativeAdminInput(envelope);if(!input)return fail('INVALID_INPUT');
  const {admin,centre,learning}=services;
  const finish=(r,setCookie=null)=>{
   if(r?.ok!==true)return fail(r?.code);
   const result={ok:true,value:r.value,version:r.version,source:'native-wix'};
   return validAdminResult(envelope,result,setCookie)?{status:200,result,setCookie}:fail('RECONCILIATION_REQUIRED');
  };
  if(envelope.operation==='admin/auth/sign-in'){
   if(recoverOnly)return fail('RECONCILIATION_REQUIRED');
   const r=await admin.signIn(input.actor);if(!r?.ok)return fail(r?.code);
   const age=Math.floor((r.expiresAt-clock())/1000);
   if(age<1||age>900){await admin.signOut(r.token);return fail('RECONCILIATION_REQUIRED')}
   return finish({ok:true,value:{status:'signed-in'},version:r.version},adminSessionCookie(r.token,age));
  }
  if(envelope.operation==='admin/auth/sign-out'){
   const r=await admin.signOut(input.actor);
   return r?.ok===true?finish({ok:true,value:{status:'signed-out'},version:r.version},clearAdminSessionCookie()):fail(r?.code);
  }
  const principal=await admin.resolve(input.actor);if(principal?.role!=='admin')return fail('UNAUTHENTICATED');
  const same=async()=>{const p=await admin.resolve(input.actor);return p?.actorId===principal.actorId&&p?.version===principal.version};
  const request=Object.freeze({headers:Object.freeze({get:n=>n.toLowerCase()==='cookie'?envelope.sessionCookie:null})});
  if(envelope.operation==='admin/auth/status')return finish({ok:true,value:{status:'signed-in'},version:principal.version});
  const receipt=async(op,id,command)=>{
   const r=await centre.commandStatus(request,op,id,command);
   return r?.status==='committed'&&await same()?finish({ok:true,value:{status:'committed',version:r.version,auditRef:r.auditRef},version:r.version}):fail('RECONCILIATION_REQUIRED');
  };
  if(adminDomainCommand(envelope.operation)){
   const {operation,command}=input.mapped;
   if(!recoverOnly){
    const r=await (operation==='admin/final-build/decide'?learning.command(request,operation,command):centre.command(request,operation,command));
    if(r?.ok!==true&&!['RECONCILIATION_REQUIRED','PROVIDER_UNVERIFIED','UNAVAILABLE'].includes(r?.code))return fail(r?.code);
   }
   return receipt(operation,envelope.requestId,command);
  }
  if(recoverOnly)return fail('RECONCILIATION_REQUIRED');
  if(envelope.operation==='commands/status')return receipt(input.query.operation,input.query.requestId);
  const r=await centre.readAdminModule(request,envelope.operation.slice('admin/module/'.length));
  return await same()?finish(r):fail('UNAUTHENTICATED');
 }catch{return fail('RECONCILIATION_REQUIRED')}
}
