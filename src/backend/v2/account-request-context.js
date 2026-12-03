import {createHmac} from 'crypto';
const operations=new Set(['begin','begin-renewal','reconcile-payment','complete-registration','sign-in-rate','sign-in-session','sign-out','request-refund','pin-recovery']);
// Construct per authenticated server request, never from client-selected identity.
export function createAccountRequestResolver({requestId,key,authorize}){
 if(typeof requestId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(requestId)||!Buffer.isBuffer(key)||key.length<32||typeof authorize!=='function')throw Error('ACCOUNT_CONTEXT_REQUIRED');
 const secret=Buffer.from(key);
 const mac=(domain,value)=>createHmac('sha256',secret).update(JSON.stringify([domain,value])).digest('hex');
 const resolve=async ({operation,args})=>{
  if(!operations.has(operation)||!Array.isArray(args))return null;
  const identity=await authorize({operation,args});
  if(typeof identity!=='string'||!identity)return null;
  // One HTTP sign-in may revoke both an old session and the newly created
  // session during cleanup. Give each target its own opaque replay key.
  const requestScope=operation==='sign-out'?[requestId,operation,mac('sign-out-target',args)]:[requestId,operation];
  return {identity,operation,requestId:mac('request',requestScope),payload:{fingerprint:mac('payload',[operation,args])}};
 };
 // Domain-separated deterministic bearer; only the digest is persisted.
 resolve.sessionToken=(studentId,credentialVersion)=>createHmac('sha256',secret).update(JSON.stringify(['session-token',requestId,studentId,credentialVersion])).digest('base64url');
 return Object.freeze(resolve);
}
