// Reuse the authoritative learning ledger command-status reader after master admission.
const academicOps=new Set(['learning/checkpoint','quiz/begin','quiz/checkpoint','quiz/submit','final-build/begin','final-build/submit']);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
export function createSameAuthorityCommandStatus({centre,learning}){
 if(typeof centre?.commandStatus!=='function'||typeof learning?.commandStatus!=='function')throw Error('REVIEWED_RECEIPT_BINDINGS_REQUIRED');
 return async function status(request,operation,requestId){
  const unconfirmed={status:'unconfirmed'};if(!token(requestId)||typeof operation!=='string'||operation.length>128)return unconfirmed;
  try{if(request?.signal?.aborted)return unconfirmed;
   const r=await (academicOps.has(operation)?learning.commandStatus(request,operation,requestId):centre.commandStatus(request,operation,requestId));
   if(request?.signal?.aborted||r?.status!=='committed'||!token(r.version)||!token(r.auditRef)||Object.keys(r).length!==3)return unconfirmed;
   return {status:'committed',version:r.version,auditRef:r.auditRef};
  }catch{return unconfirmed;}
 };
}
