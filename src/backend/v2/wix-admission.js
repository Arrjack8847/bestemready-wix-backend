import {randomUUID} from 'crypto';
export async function bounded(clock,deadline,work){
 const remaining=deadline-clock();
 if(remaining<=0)throw Error('ADMISSION_DEADLINE');
 const controller=new AbortController();
 let timer;
 try{return await Promise.race([new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('ADMISSION_DEADLINE'));controller.abort()},remaining)}),Promise.resolve().then(()=>work(controller.signal))])}
 finally{clearTimeout(timer)}
}
// Server-owned admission tickets are single-use, version-bound and never serialized.
export function createAdmissionAuthority({store,authorize,clock=Date.now,maxMs=5000,maxAttempts=3}){
 if(typeof store?.read!=='function'||typeof store?.replaceAdmitted!=='function'||typeof authorize!=='function'||!Number.isSafeInteger(maxMs)||maxMs<1||maxMs>10000||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>5)throw Error('ADMISSION_CONFIGURATION_REQUIRED');
 const tickets=new WeakMap();
 async function admit({identity,operation,mutationVersion},deadline=clock()+maxMs){
  if(typeof identity!=='string'||!identity||typeof operation!=='string'||!operation)throw Error('INVALID_ADMISSION');
  const snapshot=await bounded(clock,deadline,signal=>store.read({deadline,signal}));
  if(await bounded(clock,deadline,signal=>authorize({identity,operation,snapshot,now:clock(),signal}))!==true||clock()>=deadline)throw Error('ADMISSION_DENIED');
  const ticket=Object.freeze({});tickets.set(ticket,{identity,operation,version:snapshot.version,mutationVersion:mutationVersion??randomUUID(),deadline});return {ticket,snapshot};
 }
 async function commit(ticket,{identity,operation,state}){
  const proof=tickets.get(ticket);tickets.delete(ticket);
  if(!proof||proof.identity!==identity||proof.operation!==operation||clock()>=proof.deadline)return {status:'denied'};
  const version=proof.mutationVersion;
  try{
   const result=await bounded(clock,proof.deadline,signal=>store.replaceAdmitted({expected:proof.version,state,version,identity,operation,deadline:proof.deadline,signal}));
   if(result?.status==='denied')return {status:'denied'};
   if(result?.status==='conflict')return {status:'conflict'};
   if(result?.status==='committed'&&result.version===version)return {status:'committed',version};
   return {status:'unconfirmed',version};
  }catch{return {status:'unconfirmed',version}}
 }
 async function execute({identity,operation,build,mutationVersion}){
  const deadline=clock()+maxMs;
  for(let i=0;i<maxAttempts&&clock()<deadline;i++){
   let ticket,snapshot,state;
   try{({ticket,snapshot}=await admit({identity,operation,mutationVersion},deadline));state=await bounded(clock,deadline,signal=>build(snapshot.state,snapshot.version,tickets.get(ticket).mutationVersion,signal));}catch(e){if(ticket)tickets.delete(ticket);if(e.message==='ADMISSION_DEADLINE')return {status:'denied'};throw e}
   if(clock()>=deadline){tickets.delete(ticket);return {status:'denied'}}
   const result=await commit(ticket,{identity,operation,state});
   if(result.status!=='conflict')return result;
  }
  return {status:'conflict'};
 }
 return Object.freeze({admit,commit,execute});
}
