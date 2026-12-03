// A12: staff approval alone cannot change credentials. A verified owning parent completes recovery.
import {account,clean} from "./admin-students.js";
import {NOTICE_VERSION} from "./parent-auth/family-preview.js";
import {readInitialMembership} from "./membership-status.js";
import {createStudentRateLimit} from "./student-auth/rate-limit.js";
const A="M1StudentAccounts",C="SandboxBillingState",SCOPE="m1-a12-parent-pin-recovery-v1",TTL=900000;
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const aid=x=>typeof x==="string"&&/^s1-[a-f0-9]{64}$/.test(x),child=x=>typeof x==="string"&&/^qa-j2-[a-f0-9]{64}$/.test(x),ver=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x),staff=x=>typeof x==="string"&&/^staff-[a-z0-9-]{10,64}$/.test(x),hash=x=>typeof x==="string"&&/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(x);
const reason=x=>typeof x==="string"&&x.trim()===x&&x.length>=3&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x),time=x=>Number.isSafeInteger(x)&&x>0;
const fail=status=>({ok:false,status}),reply=(http,status,extra={})=>({http,body:{ok:http===200,status,...extra}});
const ref=x=>typeof x==="string"?x:x?._id??x?.id,epoch=x=>Date.parse(typeof x==="string"?x:x?.$date);
const accountFields=["studentId","nickname","nicknameKey","pinHash","registeredAt","accountStatus","stateVersion"];
const fields=a=>Object.fromEntries(accountFields.map(k=>[k,a[k]]));
const allowed=a=>a?.permissions?.includes("accounts:recover")===true,same=(a,b)=>allowed(b)&&a.staffId===b.staffId&&a.version===b.version;
const keyFor=(crypto,id)=>"a12-"+crypto.identityDigest(SCOPE,id);
async function linked({db,crypto,clock,accountId,parentId=null}){
 const a=await account(db,accountId);if(!a)return null;clean(a,clock.now());
 const c=await db.get("Children",a.studentId),p=ref(c?.parentId);
 if(!child(p)||parentId!==null&&p!==parentId||c.childId!==a.studentId||c.accountStatus!=="preview-test"||typeof c.stateVersion!=="string")return null;
 const [owner,consent,grant]=await Promise.all([db.get("Parents",p),db.get("PrivacyConsents",p+"-consent"),db.get(C,"membership-m1-"+crypto.identityDigest("m1-initial-membership-v1",a.studentId))]);
 if(owner?.parentId!==p||owner.accountStatus!=="preview-test"||owner.emailVerified!==true||owner.email!==p+"@example.invalid"||ref(consent?.parentId)!==p||consent.noticeVersion!==NOTICE_VERSION||!Number.isFinite(epoch(consent.acceptedAt))||epoch(consent.acceptedAt)>clock.now()||grant?.environment!=="sandbox-qa")return null;
 const g=JSON.parse(grant.stateJson);if(g.parentId!==p||g.studentId!==a.studentId||g.accountId!==accountId)return null;
 const membership=await readInitialMembership({db,crypto,clock,studentId:a.studentId,accountId});if(membership.status==="not_enrolled")return null;
 const raw=await db.get(A,accountId);if(!raw||!hash(raw.pinHash)||accountFields.filter(k=>k!=="pinHash").some(k=>raw[k]!==a[k]))return null;
 return {accountId,parentId:p,studentId:a.studentId,nickname:a.nickname,raw:fields(raw),binding:JSON.stringify([c.stateVersion,consent.acceptedAt,consent.noticeVersion,grant.stateVersion])};
}
const unchanged=(a,b)=>b&&a.accountId===b.accountId&&a.parentId===b.parentId&&a.studentId===b.studentId&&a.binding===b.binding&&JSON.stringify(a.raw)===JSON.stringify(b.raw);
async function ledger(db,crypto,o){
 const key=keyFor(crypto,o.accountId),row=await db.get(C,key);
 if(!row)return {key,row:null,entries:[]};
 const x=JSON.parse(row.stateJson);
 if(row.environment!=="sandbox-qa"||!ver(row.stateVersion)||!exact(x,["scope","accountId","studentId","parentId","entries"])||x.scope!==SCOPE||x.accountId!==o.accountId||x.studentId!==o.studentId||x.parentId!==o.parentId||!Array.isArray(x.entries)||x.entries.length>50||new Set(x.entries.map(e=>e.requestId)).size!==x.entries.length||new Set(x.entries.map(e=>e.newVersion)).size!==x.entries.length||x.entries.some(e=>!exact(e,["requestId","oldVersion","newVersion","staffId","reason","approvedAt","expiresAt"])||!ver(e.requestId)||!ver(e.oldVersion)||!ver(e.newVersion)||e.oldVersion===e.newVersion||!staff(e.staffId)||!reason(e.reason)||!time(e.approvedAt)||e.expiresAt!==e.approvedAt+TTL))throw Error("RECOVERY_LEDGER_INVALID");
 return {key,row,entries:x.entries};
}
function state(o,l,now){
 if(l.entries.some(e=>e.approvedAt>now))throw Error("RECOVERY_CLOCK_INVALID");
 const v=o.raw.stateVersion,latest=l.entries.at(-1);
 if(latest?.oldVersion===v&&now<latest.expiresAt)return {status:"approved",requestId:latest.requestId,expiresAt:latest.expiresAt};
 const done=l.entries.find(e=>e.newVersion===v);
 if(done)return {status:"completed",requestId:done.requestId,expiresAt:null};
 return {status:latest?.oldVersion===v?"expired":"none",requestId:null,expiresAt:null};
}
const view=(o,l,now)=>({nickname:o.nickname,...state(o,l,now),observedAt:now});
export async function adminPinRecovery({input,db,clock,resolveStaff,membershipCryptoFor}){
 const read=input?.action==="pin-recovery-status",approve=input?.action==="pin-recovery-approve";
 if(!(read&&exact(input,["action","accountId"])||approve&&exact(input,["action","accountId","reason"])&&reason(input.reason))||!aid(input.accountId))return fail("INVALID_INPUT");
 try{
 const actor=await resolveStaff();if(!allowed(actor))return fail("ADMIN_ACCESS_REQUIRED");
 const crypto=await membershipCryptoFor(),args={db,crypto,clock,accountId:input.accountId};
 for(let i=0;i<4;i++){
 const o=await linked(args);if(!o)return fail("FAMILY_LINK_REQUIRED");
 const l=await ledger(db,crypto,o),now=clock.now(),v=state(o,l,now);
 if(!same(actor,await resolveStaff()))return fail("ADMIN_ACCESS_REQUIRED");
 if(!unchanged(o,await linked(args)))continue;
 if(read||v.status==="approved"){
 if(JSON.stringify(l.row)!==JSON.stringify(await db.get(C,l.key)))continue;
 return {ok:true,status:"PIN_RECOVERY",accountId:o.accountId,recovery:view(o,l,now)};
 }
 if(l.entries.length>=50)return fail("RECOVERY_LIMIT");
 const e={requestId:crypto.newVersion(),oldVersion:o.raw.stateVersion,newVersion:crypto.newVersion(),staffId:actor.staffId,reason:input.reason,approvedAt:now,expiresAt:now+TTL},entries=[...l.entries,e],next={environment:"sandbox-qa",stateVersion:crypto.newVersion(),stateJson:JSON.stringify({scope:SCOPE,accountId:o.accountId,studentId:o.studentId,parentId:o.parentId,entries})};
 if(!same(actor,await resolveStaff()))return fail("ADMIN_ACCESS_REQUIRED");
 const won=l.row?await db.replaceIfVersion(C,l.key,l.row.stateVersion,next):await db.insert(C,l.key,next);
 if(!won)continue;
 const fresh=await ledger(db,crypto,o);if(!fresh.entries.some(x=>JSON.stringify(x)===JSON.stringify(e))||!unchanged(o,await linked(args))||!same(actor,await resolveStaff()))return fail("RECOVERY_CHANGED");
 return {ok:true,status:"PIN_RECOVERY",accountId:o.accountId,recovery:view(o,fresh,clock.now())};
 }return fail("RECOVERY_CHANGED");
 }catch{return fail("RECOVERY_UNAVAILABLE");}
}
export async function parentPinRecovery({input,db,crypto,clock,parentId,studentId,accountId,authority,studentCryptoFor}){
 const read=input?.action==="parent-pin-recovery-status",reset=input?.action==="parent-pin-recovery-reset";
 if(!(read&&exact(input,["action"])||reset&&exact(input,["action","requestId","pin","confirmPin"])&&ver(input.requestId)&&typeof input.pin==="string"&&/^\d{6}$/.test(input.pin)&&input.pin===input.confirmPin))return reply(400,"INVALID_INPUT");
 if(reset&&(/^(\d)\1{5}$/.test(input.pin)||"0123456789012345".includes(input.pin)||"9876543210987654".includes(input.pin)))return reply(400,"WEAK_PIN");
 try{
 const args={db,crypto,clock,accountId,parentId},authorized=async()=>await authority()===parentId;
 if(!await authorized())return reply(401,"NOT_AUTHORIZED");
 const o=await linked(args);if(!o||o.studentId!==studentId)return reply(409,"FAMILY_LINK_REQUIRED");
 const l=await ledger(db,crypto,o),now=clock.now(),v=state(o,l,now);
 if(read){
 if(!unchanged(o,await linked(args))||JSON.stringify(l.row)!==JSON.stringify(await db.get(C,l.key))||!await authorized())return reply(409,"RECOVERY_CHANGED");
 return reply(200,"PIN_RECOVERY",{recovery:view(o,l,now)});
 }
 const e=l.entries.find(e=>e.requestId===input.requestId);
 if(!e||o.raw.stateVersion!==e.newVersion&&(v.status!=="approved"||v.requestId!==e.requestId))return reply(409,"RECOVERY_NOT_APPROVED");
 const sc=await studentCryptoFor(),rate=createStudentRateLimit({db,crypto:sc,clock});
 if(!await rate.reserve("global","m1-a12-reset",30,60000)||!await rate.reserve("payer","m1-a12-reset:"+parentId,5,TTL))return reply(429,"RECOVERY_LIMIT");
 if(o.raw.stateVersion===e.newVersion){
 const matches=await sc.verifyPin(o.studentId,input.pin,o.raw.pinHash);
 if(!matches||!unchanged(o,await linked(args))||!await authorized())return reply(409,"RECOVERY_CHANGED");
 return reply(200,"PIN_RESET",{nickname:o.nickname});
 }
 if(await sc.verifyPin(o.studentId,input.pin,o.raw.pinHash))return reply(400,"PIN_UNCHANGED");
 const pinHash=await sc.hashPin(o.studentId,input.pin),next={...o.raw,pinHash,stateVersion:e.newVersion};
 if(!hash(pinHash)||!unchanged(o,await linked(args))||JSON.stringify(l.row)!==JSON.stringify(await db.get(C,l.key))||!await authorized()||clock.now()>=e.expiresAt)return reply(409,"RECOVERY_CHANGED");
 await db.replaceIfVersion(A,accountId,e.oldVersion,next);
 const saved=await linked(args);if(!saved||saved.studentId!==studentId||saved.binding!==o.binding||JSON.stringify(saved.raw)!==JSON.stringify(next)||!await authorized())return reply(409,"RECOVERY_CHANGED");
 return reply(200,"PIN_RESET",{nickname:o.nickname});
 }catch{return reply(503,"RECOVERY_UNAVAILABLE");}
}

// Read only historical approvals, including after consent is withdrawn. Never return credential versions or PINs.
export async function readRecoveryAudit({db,crypto,clock,accountId}){
 const a=await account(db,accountId);if(!a)return [];clean(a,clock.now());
 const key=keyFor(crypto,accountId),row=await db.get(C,key);if(!row)return [];
 const x=JSON.parse(row.stateJson);if(!child(x.parentId))throw Error("RECOVERY_LEDGER_INVALID");
 const l=await ledger(db,crypto,{accountId,studentId:a.studentId,parentId:x.parentId});
 if(JSON.stringify(row)!==JSON.stringify(l.row)||JSON.stringify(row)!==JSON.stringify(await db.get(C,key))||JSON.stringify(a)!==JSON.stringify(await account(db,accountId)))throw Error("RECOVERY_CHANGED");
 return l.entries.map(({requestId,staffId,approvedAt})=>({requestId,staffId,approvedAt}));
}
