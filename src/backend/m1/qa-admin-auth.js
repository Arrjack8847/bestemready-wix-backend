// Private QA admin sessions. No plaintext credentials or bearer tokens are stored.
import {createHash,createHmac,randomBytes,scrypt,timingSafeEqual} from "node:crypto";
import {promisify} from "node:util";
import {createStudentRateLimit} from "./student-auth/rate-limit.js";
const derive=promisify(scrypt);
const ttl=4*60*60*1000;
const permissions=["schedule:read","schedule:walk-in","schedule:attendance","schedule:excuse","finance:refund","finance:read","reports:export","accounts:recover"];
const date=n=>({$date:new Date(n).toISOString()});
const epoch=x=>Date.parse(typeof x==="string"?x:x?.$date);
export function createQaAdminAuth({config,db,clock}){
 const c=JSON.parse(config);
 if(!c||Object.keys(c).length!==4||typeof c.username!=="string"||!(/^[a-zA-Z0-9_-]{1,32}$/.test(c.username))||!(/^[a-f0-9]{32}$/.test(c.salt))||!(/^[a-f0-9]{64}$/.test(c.passwordHash))||!(/^[a-f0-9]{64}$/.test(c.sessionKey))||new Set(Buffer.from(c.sessionKey,"hex")).size<16)throw Error("ADMIN_CONFIGURATION_REQUIRED");
 const version=createHash("sha256").update(config).digest("hex");
 const mac=(purpose,value)=>createHmac("sha256",Buffer.from(c.sessionKey,"hex")).update(JSON.stringify(["qa-admin-v1",purpose,value])).digest("hex");
 const digest=t=>mac("session",t),accountId=mac("account",version),newVersion=()=>randomBytes(16).toString("hex");
 const rate=createStudentRateLimit({db,clock,crypto:{rateDigest:(kind,subject)=>mac("rate",[kind,subject]),newVersion}});
 async function resolve(token){
  if(typeof token!=="string"||!(/^[A-Za-z0-9_-]{43}$/.test(token)))return null;
  const d=digest(token),row=await db.get("AuthSessions",d),now=clock.now();
  if(!row||row.sessionDigest!==d||row.accountId!==accountId||row.accountType!=="admin-test"||row.revokedAt!==null||typeof row.stateVersion!=="string")return null;
  const start=epoch(row.createdAt),end=epoch(row.expiresAt);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end-start!==ttl)return null;
  return {row,d};
 }
 async function login(username,password){
  if(typeof username!=="string"||username.length>32||typeof password!=="string"||password.length>128||!password)return {ok:false,status:"ADMIN_ACCESS_REQUIRED"};
  const receipt=await rate.reserveWithReceipt("global","qa-admin-login-v1",5,900000);
  if(!receipt)return {ok:false,status:"ADMIN_LOGIN_LIMIT"};
  const actual=Buffer.from(await derive(password,Buffer.from(c.salt,"hex"),32,{N:32768,r:8,p:1,maxmem:64*1024*1024}));
  if(!timingSafeEqual(actual,Buffer.from(c.passwordHash,"hex"))||username!==c.username)return {ok:false,status:"ADMIN_ACCESS_REQUIRED"};
  const token=randomBytes(32).toString("base64url"),d=digest(token),now=clock.now();
  const row={sessionDigest:d,accountId,accountType:"admin-test",createdAt:date(now),expiresAt:date(now+ttl),revokedAt:null,stateVersion:newVersion()};
  if(await db.insert("AuthSessions",d,row)!==true||!await resolve(token))throw Error("ADMIN_SESSION_UNCONFIRMED");
  await rate.releaseSuccessful(receipt);
  return {ok:true,status:"ADMIN_SIGNED_IN",token};
 }
 async function actor(token){return await resolve(token)?{staffId:"staff-qa-admin-owner",displayName:c.username,version,permissions:[...permissions]}:null;}
 async function logout(token){
  const s=await resolve(token);if(!s)return {ok:true,status:"ADMIN_SIGNED_OUT"};
  const next={...s.row,revokedAt:date(clock.now()),stateVersion:newVersion()};
  if(await db.replaceIfVersion("AuthSessions",s.d,s.row.stateVersion,next)!==true&&await resolve(token))throw Error("ADMIN_REVOCATION_UNCONFIRMED");
  if(await resolve(token))throw Error("ADMIN_REVOCATION_UNCONFIRMED");
  return {ok:true,status:"ADMIN_SIGNED_OUT"};
 }
 return {login,actor,logout};
}
