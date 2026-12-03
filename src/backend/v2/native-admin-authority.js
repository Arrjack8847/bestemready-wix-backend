// Native review administrator identity: explicit independently approved account
// digest + one-time parent email proof. Consume that proof and issue a distinct
// short-lived admin session atomically. No caller-selected role or permission.
import {createHmac,randomBytes,randomUUID} from 'crypto';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const bearer=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const epoch=x=>Date.parse(typeof x==='string'?x:x?.$date);
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export const adminSessionMs=900000; // Provisional isolated-review session limit.
export const adminPermissions=Object.freeze(['centre:operate','assessment:read','assessment:approve','payment:refund']);
export function validAdminAssignments(rows){
 return Array.isArray(rows)&&rows.length<=50&&rows.every(x=>exact(x,['accountId','actorId','version','permissions'])&&hex(x.accountId)&&token(x.actorId)&&token(x.version)&&Array.isArray(x.permissions)&&x.permissions.length>0&&new Set(x.permissions).size===x.permissions.length&&x.permissions.every(p=>adminPermissions.includes(p))&&(!x.permissions.includes('assessment:approve')||x.permissions.includes('assessment:read')))&&new Set(rows.map(x=>x.accountId)).size===rows.length&&new Set(rows.map(x=>x.actorId)).size===rows.length;
}
const fail=code=>({ok:false,code});
export function createAdminSessionAuthority({store,parentCrypto,shardKey,clock=Date.now,assignments,acceptanceExpiresAt}={}){
 if(typeof store?.read!=='function'||typeof store.compareAndSet!=='function'||typeof parentCrypto?.sessionDigest!=='function'||!hex(shardKey)||!validAdminAssignments(assignments)||!stamp(acceptanceExpiresAt))throw Error('ADMIN_POLICY_REQUIRED');
 const roles=structuredClone(assignments),key=Buffer.from(shardKey,'hex');
 const digest=t=>createHmac('sha256',key).update(JSON.stringify(['native-admin-session-v1',t])).digest('hex');
 const roleFor=accountId=>roles.find(x=>x.accountId===accountId)??null;
 const proof=(state,t,now)=>{
  if(!bearer(t)||!stamp(now)||now>=acceptanceExpiresAt)return null;
  const d=parentCrypto.sessionDigest(t),rows=(state.parentEmailSessions??[]).filter(x=>x.sessionDigest===d);
  if(rows.length!==1)return null;
  const row=rows[0],created=epoch(row.createdAt),expires=epoch(row.expiresAt);
  return row.accountType==='student-email-proof-v2'&&hex(row.accountId)&&token(row.stateVersion)&&row.revokedAt===null&&stamp(created)&&expires-created===300000&&created<=now&&now<expires?row:null;
 };
 const session=(state,t,now)=>{
  if(!bearer(t)||!stamp(now))return null;
  const rows=(state.adminSessions??[]).filter(x=>x.digest===digest(t));
  if(rows.length!==1)return null;
  const row=rows[0];
  return row.revoked===false&&hex(row.accountId)&&token(row.actorId)&&token(row.roleVersion)&&stamp(row.issuedAt)&&stamp(row.expiresAt)&&row.issuedAt<=now&&now<row.expiresAt&&row.expiresAt-row.issuedAt<=adminSessionMs?row:null;
 };
 function principal(state,t,now){
  if(now>=acceptanceExpiresAt)return null;
  const row=session(state,t,now),r=row&&roleFor(row.accountId);
  if(!r||r.actorId!==row.actorId||r.version!==row.roleVersion)return null;
  return {role:'admin',actorId:r.actorId,version:r.version,permissions:[...r.permissions],canReadAssessments:r.permissions.includes('assessment:read'),canApproveFinalBuild:r.permissions.includes('assessment:approve')};
 }
 const fromRequest=request=>{const raw=request?.headers?.get('cookie');return typeof raw==='string'&&/^__Host-bsr-v2-admin=[A-Za-z0-9_-]{43}$/.test(raw)?raw.slice('__Host-bsr-v2-admin='.length):null};
 function resolveSnapshot(request,state,now){return principal(state,fromRequest(request),now)}
 async function resolve(t){const snap=await store.read();return principal(snap.state,t,clock())}
 async function signIn(t){
  try{
   const snap=await store.read(),now=clock(),p=proof(snap.state,t,now),role=p&&roleFor(p.accountId);
   if(!role)return fail('FORBIDDEN');
   const expiresAt=Math.min(now+adminSessionMs,acceptanceExpiresAt);
   if(expiresAt-now<1000)return fail('POLICY_PENDING');
   const value=randomBytes(32).toString('base64url'),d=digest(value),state=snap.state;
   state.adminSessions??=[];
   if(state.adminSessions.some(s=>s.digest===d))return fail('RECONCILIATION_REQUIRED');
   const priorVersion=p.stateVersion;
   Object.assign(p,{revokedAt:{$date:new Date(now).toISOString()},stateVersion:randomUUID()});
   state.adminSessions.push({digest:d,accountId:role.accountId,actorId:role.actorId,roleVersion:role.version,issuedAt:now,expiresAt,revoked:false});
   state.audit.push({id:randomUUID(),role:'admin',actorId:role.actorId,action:'admin-session-issued',at:now});
   const saved=await store.compareAndSet(snap.version,state,randomUUID(),current=>{
    const fresh=proof(current,t,clock());
    return fresh?.stateVersion===priorVersion&&fresh.accountId===role.accountId&&roleFor(fresh.accountId)?.version===role.version&&!((current.adminSessions??[]).some(s=>s.digest===d));
   });
   if(saved.status!=='committed')return fail(saved.status==='conflict'?'CONFLICT':'RECONCILIATION_REQUIRED');
   if(!await resolve(value)){await signOut(value);return fail('RECONCILIATION_REQUIRED')}
   return {ok:true,token:value,expiresAt,version:role.version};
  }catch{return fail('RECONCILIATION_REQUIRED')}
 }
 async function signOut(t){
  try{
   const snap=await store.read(),now=clock(),s=session(snap.state,t,now);
   if(!s)return fail('UNAUTHENTICATED');
   const d=s.digest,version=s.roleVersion;
   s.revoked=true;
   snap.state.audit.push({id:randomUUID(),role:'admin',actorId:s.actorId,action:'admin-session-revoked',at:now});
   const saved=await store.compareAndSet(snap.version,snap.state,randomUUID(),current=>session(current,t,clock())?.digest===d);
   if(saved.status!=='committed')return fail('RECONCILIATION_REQUIRED');
   if(session((await store.read()).state,t,clock()))return fail('RECONCILIATION_REQUIRED');
   return {ok:true,version};
  }catch{return fail('RECONCILIATION_REQUIRED')}
 }
 return Object.freeze({resolveSnapshot,resolve,signIn,signOut});
}
