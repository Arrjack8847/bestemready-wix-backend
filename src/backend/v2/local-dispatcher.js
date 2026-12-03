// Canonical V2.1 isolated QA dispatcher; never mount in a production or public preview.
// All services are injected from the same existing authority. No session, database or provider here.
import {randomUUID} from 'crypto';
import {isCommand,isVersion} from './contracts.js';
import {mapAdminAction as mapCentreAdminAction} from './admin-centre.js';
const studentOps=new Set(['booking/create','booking/cancel','booking/waitlist/join','booking/waitlist/accept','learning/start']);
const academicOps=new Set(['learning/checkpoint','quiz/begin','quiz/submit','final-build/begin','final-build/submit']);
const academicReads=new Set(['learning/history','learning/resume','learning/quiz-review','learning/course-access']);
const assessment='admin/final-build/decide';
const centreAdminOps=new Set(['admin/attendance/confirm','admin/grant/adjust','admin/grant/revoke']);
const adminModules=new Set(['bookings','sessions','assessments']);
const token=x=>isVersion(x)&&x!=='absent';
const statuses={INVALID_INPUT:400,UNAUTHENTICATED:401,FORBIDDEN:403,CONFLICT:409,LEVEL_LOCKED:403,GRANT_EXPIRED:403,MEMBERSHIP_REQUIRED:403,CONTENT_UNAVAILABLE:503,POLICY_PENDING:409,PROVIDER_UNVERIFIED:503,UNAVAILABLE:503,RECONCILIATION_REQUIRED:503};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
async function body(request){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')||!request.body)throw Error('INVALID_INPUT');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>16384){await reader.cancel();throw Error('INVALID_INPUT')}raw+=decoder.decode(part.value,{stream:true});}return JSON.parse(raw+decoder.decode());}finally{reader.releaseLock();}
}
export function createV2LocalDispatcher({scope,origin,auth,centre,learning,approveRequest,mapAdminAction,readDashboard,authorizeCourse,readWixDocument,clock=Date.now}){
 if(scope!=='isolated-local-test'||typeof origin!=='string'||new URL(origin).origin!==origin||!origin.startsWith('https://')||typeof approveRequest!=='function'||typeof auth?.handle!=='function'||typeof centre?.command!=='function'||typeof centre?.commandStatus!=='function'||typeof learning?.command!=='function')throw Error('REVIEWED_LOCAL_BINDINGS_REQUIRED');
 // Explicit server-owned mapping enables the reviewed centre modules. The legacy
 // isolated assessment-only transport remains supported for earlier fixtures.
 const actionMapper=typeof mapAdminAction==='function'?mapAdminAction:mapCentreAdminAction;
 const fullAdmin=typeof centre.readAdminModule==='function';
 const academicReceipts=typeof learning.commandStatus==='function';
 if(fullAdmin&&typeof centre.readAdminModule!=='function')throw Error('REVIEWED_ADMIN_BINDINGS_REQUIRED');
 return async function dispatch(request){
  let id=randomUUID();
  const reply=(result,status,serverNow=clock())=>new Response(JSON.stringify({...result,requestId:id,serverNow}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
  const fail=(code,status)=>{const safe=Object.hasOwn(statuses,code)?code:'UNAVAILABLE';return reply({ok:false,code:safe},status??statuses[safe]);};
  const ok=(value,version,at)=>token(version)?reply({ok:true,value,version,source:'fixture'},200,at):fail('UNAVAILABLE');
  const read=result=>result?.ok===true?ok(result.value,result.version):fail(result?.code);
  const receipt=async(op)=>{const result=await (academicOps.has(op)?learning.commandStatus(request,op,id):centre.commandStatus(request,op,id));return result?.status==='committed'&&token(result.version)&&token(result.auditRef)?ok({status:'committed',version:result.version,auditRef:result.auditRef},result.version):fail('RECONCILIATION_REQUIRED');};
  try{
   const url=new URL(request.url),method=request.method;
   if(url.origin!==origin||url.hash||!url.pathname.startsWith('/api/v2/')||request.headers.get('sec-fetch-site')!=='same-origin'||(request.headers.has('origin')&&request.headers.get('origin')!==origin)||(method==='POST'&&request.headers.get('origin')!==origin))return fail('FORBIDDEN');
   const op=url.pathname.slice('/api/v2/'.length);
   // The caller supplies the existing trusted local admission boundary, including admin protection.
   // Browser fields never establish an admin principal; services must still reauthorize each action.
   if(await approveRequest(request,op)!==true)return fail('FORBIDDEN');
   if(url.search&&op!=='commands/status'&&!(method==='GET'&&academicReads.has(op)))return fail('INVALID_INPUT');
   if(method==='POST'&&['auth/sign-in','auth/sign-out'].includes(op))return await auth.handle(request);
   if(method==='GET'){
    if(academicReads.has(op)){
     const p=url.searchParams,only=(...keys)=>[...p.keys()].length===keys.length&&keys.every(k=>p.getAll(k).length===1);
     let r;
     if(op==='learning/history'&&only()&&typeof learning.history==='function')r=await learning.history(request);
     else if(op==='learning/resume'&&only('level')&&/^[1-6]$/.test(p.get('level'))&&typeof learning.resume==='function')r=await learning.resume(request,Number(p.get('level')));
     else if(op==='learning/quiz-review'&&only('attemptId')&&token(p.get('attemptId'))&&typeof learning.quizReview==='function')r=await learning.quizReview(request,p.get('attemptId'));
     else if(op==='learning/course-access'&&(only('path')||only('path','documentId'))){
      const path=p.get('path');
      if(!/^\/(?:projects|quiz)\/[a-z0-9_-]{1,128}$/.test(path)&&!/^\/practical\/[a-z0-9_-]{1,128}\?mode=(?:learning|building)$/.test(path)&&!/^\/practical\/level-[1-6]\/final-build$/.test(path))return fail('INVALID_INPUT');
      if(p.has('documentId')){
       if(!/^pdf-\d{4}$/.test(p.get('documentId'))||typeof readWixDocument!=='function')return fail('POLICY_PENDING');
       r=await readWixDocument(request,p.get('documentId'),path);
      }else if(typeof authorizeCourse==='function')r=await authorizeCourse(request,path);
      else return fail('POLICY_PENDING');
     }else return fail('INVALID_INPUT');
     if(request.signal.aborted)return fail('FORBIDDEN');
     return r?.ok===true&&Number.isSafeInteger(r.serverNow)&&r.serverNow>=0?ok(r.value,r.version,r.serverNow):fail(r?.code);
    }
    if(op==='student/dashboard'&&(typeof readDashboard==='function'||typeof learning.readDashboard==='function')){
     const reader=typeof readDashboard==='function'?readDashboard:request=>learning.readDashboard(request);
     const r=await reader(request);
     if(r?.ok!==true)return fail(r?.code);
     if(!Number.isSafeInteger(r.serverNow)||r.serverNow<0||r.value?.serverNow!==r.serverNow)return fail('UNAVAILABLE');
     return ok(r.value,r.version,r.serverNow);
    }
    if(op==='booking/slots'&&typeof centre.slots==='function')return read(await centre.slots(request));
    if(op==='learning/grant'&&typeof centre.readGrant==='function')return read(await centre.readGrant(request));
    if(fullAdmin&&op.startsWith('admin/module/')&&adminModules.has(op.slice('admin/module/'.length)))return read(await centre.readAdminModule(request,op.slice('admin/module/'.length)));
    if(op==='admin/module/assessments'&&typeof centre.adminAssessments==='function')return read(await centre.adminAssessments(request));
    if(op==='commands/status'){
     const p=url.searchParams,operation=p.get('operation'),requestId=p.get('requestId');
     if([...p.keys()].length!==2||p.getAll('operation').length!==1||p.getAll('requestId').length!==1||!token(requestId)||(!studentOps.has(operation)&&!(academicReceipts&&academicOps.has(operation))&&![assessment,'admin/command'].includes(operation)))return fail('INVALID_INPUT');
     id=requestId;return await receipt(operation==='admin/command'&&!fullAdmin?assessment:operation);
    }
    return fail('UNAVAILABLE',404);
   }
   if(method!=='POST')return fail('INVALID_INPUT',405);
   if(!studentOps.has(op)&&!academicOps.has(op)&&![assessment,'admin/command'].includes(op))return fail('UNAVAILABLE',404);
   let command;try{command=await body(request)}catch{return fail('INVALID_INPUT')}
   if(!isCommand(command)||!token(command.requestId))return fail('INVALID_INPUT');
   id=command.requestId;
   if(studentOps.has(op)){
    const result=await centre.command(request,op,command);
    return result?.ok===true?await receipt(op):fail(result?.code);
   }
   if(op==='admin/command'&&fullAdmin){
    const mapped=actionMapper(command);
    if(mapped?.ok!==true)return fail(mapped?.code);
    if(!isCommand(mapped.command)||mapped.command.requestId!==id||mapped.command.expectedVersion!==command.expectedVersion||(!centreAdminOps.has(mapped.operation)&&mapped.operation!==assessment))return fail('UNAVAILABLE');
    const result=mapped.operation===assessment?await learning.command(request,assessment,mapped.command):await centre.command(request,mapped.operation,mapped.command);
    return result?.ok===true?await receipt('admin/command'):fail(result?.code);
   }
   if(op==='admin/command'){
    const input=command.input;
    // Only assessments are currently mounted. Other aliases remain unavailable until reviewed.
    if(!exact(input,['action','targetId','reason'])||!['pass','fail'].includes(input.action))return fail('POLICY_PENDING');
    command={...command,input:{attemptId:input.targetId,decision:input.action,reason:input.reason}};
   }
   const operation=op==='admin/command'?assessment:op;
   if(academicOps.has(operation)&&!academicReceipts)return fail('POLICY_PENDING');
   const result=await learning.command(request,operation,command);
   if(result?.ok!==true)return fail(result?.code);
   return await receipt(operation);
  }catch{return fail('UNAVAILABLE');}
 };
}
