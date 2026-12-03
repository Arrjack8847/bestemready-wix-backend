// Native operation adapter: domain services must independently authorize and
// commit against the shared Wix store. Only audited receipts are returned for writes.
import {nativeStudentBusinessInput,studentDomainCommand,academicDomainCommand,validStudentBusinessResult,token} from './native-student-business-schema.js';
const statuses={INVALID_INPUT:400,UNAUTHENTICATED:401,FORBIDDEN:403,CONFLICT:409,MEMBERSHIP_REQUIRED:403,GRANT_EXPIRED:403,LEVEL_LOCKED:403,CONTENT_UNAVAILABLE:503,POLICY_PENDING:503,PROVIDER_UNVERIFIED:503,UNAVAILABLE:503,RECONCILIATION_REQUIRED:503};
const failure=code=>({status:statuses[code]??503,result:{ok:false,code:Object.hasOwn(statuses,code)?code:'RECONCILIATION_REQUIRED'},setCookie:null});
export async function dispatchNativeStudentBusiness({envelope,services,clock=Date.now,recoverOnly=false}={}){
 try{
  const input=nativeStudentBusinessInput(envelope);
  if(!input)return failure('INVALID_INPUT');
  const {auth,centre,learning}=services;
  const request=Object.freeze({method:envelope.method,url:envelope.origin+'/api/v2/'+envelope.operation,headers:Object.freeze({get:n=>n.toLowerCase()==='cookie'?envelope.sessionCookie:n.toLowerCase()==='origin'?envelope.origin:null})});
  const principal=await auth.resolvePrincipal(request);
  if(principal?.role!=='student'||!token(principal.studentId)||!token(principal.version))return failure('UNAUTHENTICATED');
  const same=async()=>{const p=await auth.resolvePrincipal(request);return p?.role==='student'&&p.studentId===principal.studentId&&p.version===principal.version};
  const finish=async r=>{
   if(r?.ok!==true)return failure(r?.code);
   const now=r.serverNow??clock();
   const result={ok:true,value:r.value,version:r.version,source:'native-wix'};
   if(!validStudentBusinessResult(envelope,result,now)||!await same())return failure('RECONCILIATION_REQUIRED');
   return {status:200,result,setCookie:null,serverNow:now};
  };
  const receipt=async(op,id,expectedCommand)=>{
   const r=await (academicDomainCommand(op)?learning.commandStatus(request,op,id,expectedCommand):centre.commandStatus(request,op,id,expectedCommand));
   return r?.status==='committed'&&token(r.version)&&token(r.auditRef)?finish({ok:true,value:{status:'committed',version:r.version,auditRef:r.auditRef},version:r.version}):failure('RECONCILIATION_REQUIRED');
  };
  if(studentDomainCommand(envelope.operation)){
   if(!recoverOnly){
    const r=await (academicDomainCommand(envelope.operation)?learning.command(request,envelope.operation,input.command):centre.command(request,envelope.operation,input.command));
    if(r?.ok!==true){
     // A lost acknowledgement never authorizes a new domain effect.
     if(['RECONCILIATION_REQUIRED','PROVIDER_UNVERIFIED','UNAVAILABLE'].includes(r?.code))return receipt(envelope.operation,envelope.requestId,input.command);
     return failure(r?.code);
    }
   }
   return receipt(envelope.operation,envelope.requestId,input.command);
  }
  if(recoverOnly)return failure('RECONCILIATION_REQUIRED');
  switch(envelope.operation){
   case 'commands/status':return receipt(input.query.operation,input.query.requestId);
   case 'booking/slots':return finish(await centre.slots(request));
   case 'learning/grant':return finish(await centre.readGrant(request));
   case 'student/dashboard':return finish(await learning.readDashboard(request));
   case 'learning/history':return finish(await learning.history(request));
   case 'learning/resume':return finish(await learning.resume(request,Number(input.query.level)));
   case 'learning/quiz-review':return finish(await learning.quizReview(request,input.query.attemptId));
   default:return failure('POLICY_PENDING');
  }
 }catch{return failure('RECONCILIATION_REQUIRED')}
}
