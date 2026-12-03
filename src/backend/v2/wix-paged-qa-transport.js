// QA-only immutable snapshot pages with one conditional publication pointer.
// Staging pages never become business-visible until the exact head CAS succeeds.
// No multi-item atomicity assumption, no garbage collection, no production authority.
import {createHash,createHmac} from 'crypto';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {createWixRestTransport} from './wix-rest-transport.js';
const collection='V2Phase2AuthorityShards',logicalCollection='V2ProviderAcceptance',logicalId='qa-v2-phase2-authority-20261203-001';
const pageBytes=45000,maxPages=128;
export const pagedMaxBytes=pageBytes*maxPages;
const instances=new WeakSet();
export const isPagedQaTransport=t=>instances.has(t);
const hash=b=>createHash('sha256').update(b).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function createPagedQaTransport({runtime,providerTimeFence=false}={}){
 const {shardKey,clock}=requireQaRuntime(runtime);
 const key=Buffer.from(shardKey,'hex');
 const digest=(kind,value)=>createHmac('sha256',key).update(JSON.stringify(['v2-paged-authority-v1',kind,value])).digest('hex');
 const physical=(kind,value)=>{
  const tenantDigest=digest(kind,value),recordId='qa-v2-shard-'+tenantDigest;
  return {collection,recordId,tenantDigest,transport:createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest})};
 };
 const head=physical(providerTimeFence?'time-fenced-head':'head',logicalId);
 const check=(c,id)=>{if(c!==logicalCollection||id!==logicalId)throw Error('WIX_SCOPE_DENIED')};
 const checkTime=(deadline,signal)=>{if(clock()>=deadline||signal?.aborted)throw Error('WIX_DEADLINE')};
 const row=(t,version,value)=>({schemaVersion:1,tenantDigest:t.tenantDigest,stateVersion:version,stateJson:JSON.stringify(value)});
 async function read(t,deadline,signal){checkTime(deadline,signal);return t.transport.readStrong({collection,recordId:t.recordId,deadline,signal})}
 function manifest(saved){
  const m=JSON.parse(saved.stateJson);
  if(saved.schemaVersion!==1||saved.tenantDigest!==head.tenantDigest||!token(saved.stateVersion)||m?.kind!=='v2-paged-head-v1'||!hex(m.sha256)||!Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>pagedMaxBytes||!Array.isArray(m.pages)||m.pages.length!==Math.ceil(m.bytes/pageBytes)||m.pages.length>maxPages||!m.pages.every(hex))throw Error('CORRUPT_PAGED_HEAD');
  return m;
 }
 // The time-fenced head is a separate authority namespace; legacy readers cannot expose it.
 // Wix's own _updatedDate is observed on a consistent read, never taken from client input.
 function verifyHead(saved){
  const m=manifest(saved);
  if(!providerTimeFence)return m;
  const f=m.fence;
  if(f?.kind==='initial'&&f.version===saved.stateVersion)return m;
  if(f?.kind!=='commit'||f.version!==saved.stateVersion||!Number.isSafeInteger(f.notBefore)||!Number.isSafeInteger(f.notAfter)||f.notBefore>=f.notAfter)throw Error('MISSING_PROVIDER_TIME_FENCE');
  const stamp=saved._updatedDate?.$date;
  const at=typeof stamp==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stamp)?Date.parse(stamp):NaN;
  if(!Number.isSafeInteger(at)||at<f.notBefore||at>=f.notAfter)throw Error('PROVIDER_COMMIT_TIME_UNACCEPTED');
  return m;
 }
 async function page(id,deadline,signal){
  const t=physical('page',id),saved=await read(t,deadline,signal),p=JSON.parse(saved.stateJson);
  if(saved.schemaVersion!==1||saved.tenantDigest!==t.tenantDigest||saved.stateVersion!==id||p?.kind!=='v2-paged-page-v1'||typeof p.data!=='string'||p.data.length>60000)throw Error('CORRUPT_PAGED_PAGE');
  const raw=Buffer.from(p.data,'base64');if(raw.length<1||raw.length>pageBytes||raw.toString('base64')!==p.data||hash(raw)!==id)throw Error('CORRUPT_PAGED_PAGE');
  return raw;
 }
 // Bound concurrent Wix calls; drain the current batch on error and never start another.
 async function boundedPages(items,deadline,signal,work){
  const output=[];
  for(let i=0;i<items.length;i+=4){
   checkTime(deadline,signal);
   const results=await Promise.allSettled(items.slice(i,i+4).map(item=>work(item)));
   const failure=results.find(r=>r.status==='rejected');
   if(failure)throw failure.reason;
   checkTime(deadline,signal);
   output.push(...results.map(r=>r.value));
  }
  return output;
 }
 async function stage(next,deadline,signal){
  if(next?.schemaVersion!==1||!token(next.stateVersion)||typeof next.stateJson!=='string')throw Error('INVALID_PAGED_MUTATION');
  const raw=Buffer.from(next.stateJson,'utf8');if(raw.length<1||raw.length>pagedMaxBytes)throw Error('PAGED_AUTHORITY_LIMIT');
  const pages=[],unique=new Map();
  for(let off=0;off<raw.length;off+=pageBytes){
   const bytes=raw.subarray(off,off+pageBytes),id=hash(bytes);
   pages.push(id);if(!unique.has(id))unique.set(id,bytes);
  }
  await boundedPages([...unique],deadline,signal,async ([id,bytes])=>{
   const t=physical('page',id);
   let existing;
   try{existing=await page(id,deadline,signal)}catch(e){if(e.message!=='WIX_NOT_FOUND')throw e;}
   if(!existing){
    const initial=row(t,id,{kind:'v2-paged-page-v1',data:bytes.toString('base64')});
    await t.transport.initializeShard({collection,recordId:t.recordId,initial,deadline,signal});
    existing=await page(id,deadline,signal);
   }
   if(!existing.equals(bytes))throw Error('PAGED_CONTENT_MISMATCH');
  });
  return row(head,next.stateVersion,{kind:'v2-paged-head-v1',sha256:hash(raw),bytes:raw.length,pages});
 }
 async function readStrong({collection:c,recordId:id,deadline,signal}){
  check(c,id);const saved=await read(head,deadline,signal),m=verifyHead(saved);
  const unique=[...new Set(m.pages)];
  const values=await boundedPages(unique,deadline,signal,p=>page(p,deadline,signal));
  const byId=new Map(unique.map((id,i)=>[id,values[i]]));
  const buffers=m.pages.map(id=>byId.get(id));
  const raw=Buffer.concat(buffers);if(raw.length!==m.bytes||hash(raw)!==m.sha256)throw Error('CORRUPT_PAGED_SNAPSHOT');
  return {schemaVersion:1,stateVersion:saved.stateVersion,stateJson:raw.toString('utf8')};
 }
 async function conditionalReplace({collection:c,recordId:id,expected,next,deadline,signal,beforePublish,authorizationWindow}){
  check(c,id);
  if(!token(expected)||next?.stateVersion===expected)return {status:'denied'};
  try{
   const current=await read(head,deadline,signal);verifyHead(current);
   if(current.stateVersion!==expected)return {status:'conflict'};
   const staged=await stage(next,deadline,signal);checkTime(deadline,signal);
   // Staging may take time. Re-check the same head and fresh request admission before publishing.
   const latest=await read(head,deadline,signal);verifyHead(latest);
   if(latest.stateVersion!==expected)return {status:'conflict'};
   if(typeof beforePublish==='function'&&await beforePublish()!==true)return {status:'denied'};
   checkTime(deadline,signal);
   // A strict head is only business-visible if the provider's committed timestamp falls within
   // the independently resolved authorization window. A late commit quarantines the head.
   if(providerTimeFence){
    if(typeof authorizationWindow!=='function')return {status:'denied'};
    const f=await authorizationWindow();
    if(!f||!Number.isSafeInteger(f.notBefore)||!Number.isSafeInteger(f.notAfter)||f.notBefore>clock()||f.notAfter>deadline||clock()>=f.notAfter||f.notBefore>=f.notAfter)return {status:'denied'};
    const m=JSON.parse(staged.stateJson);
    staged.stateJson=JSON.stringify({...m,fence:{kind:'commit',version:next.stateVersion,notBefore:f.notBefore,notAfter:f.notAfter}});
   }
   checkTime(deadline,signal);
   const result=await head.transport.conditionalReplace({collection,recordId:head.recordId,expected,next:staged,deadline,signal});
   if(!providerTimeFence||result.status!=='committed')return result;
   // Do not acknowledge a business effect until a strong read proves the exact head and provider time.
   const saved=await read(head,deadline,signal);
   if(saved.stateVersion!==next.stateVersion||saved.stateJson!==staged.stateJson)return {status:'unconfirmed',version:next.stateVersion};
   verifyHead(saved);
   return result;
  }catch{return {status:'unconfirmed',version:next?.stateVersion}}
 }
 // Explicit one-time QA initialization. Caller must separately review and select the initial state.
 // No fallback to the previous aggregate; no migration or deletion of existing rows.
 async function initializeReviewedSnapshot({initial,deadline,signal}){
  const staged=await stage(initial,deadline,signal);checkTime(deadline,signal);
  if(providerTimeFence)staged.stateJson=JSON.stringify({...JSON.parse(staged.stateJson),fence:{kind:'initial',version:initial.stateVersion}});
  const saved=await head.transport.initializeShard({collection,recordId:head.recordId,initial:staged,deadline,signal});
  const live=await readStrong({collection:logicalCollection,recordId:logicalId,deadline,signal});
  if(saved.status!=='created'||live.stateVersion!==initial.stateVersion||live.stateJson!==initial.stateJson)return {status:'existing',version:live.stateVersion};
  return {status:'created',version:live.stateVersion};
 }
 const t=Object.freeze({readStrong,conditionalReplace,initializeReviewedSnapshot});instances.add(t);return t;
}
