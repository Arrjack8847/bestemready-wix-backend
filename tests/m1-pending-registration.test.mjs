import {test} from "node:test";
import assert from "node:assert/strict";
import {dispatchPendingRegistration} from "../src/backend/m1/pending-registration.js";
import {createAuthCrypto} from "../src/backend/m1/parent-auth/secure-auth-transport.js";
import {NOTICE_VERSION} from "../src/backend/m1/parent-auth/family-preview.js";
const now=1700000000000,clock={now:()=>now},date=x=>({$date:new Date(x).toISOString()});
const input={action:"parent-registration-save",name:"Test Student",birthDate:"2015-04-12",guardianConsent:true,noticeVersion:NOTICE_VERSION,termsVersion:"preview-initial-membership-v1"};
function setup(){
 const crypto=createAuthCrypto({VERCEL_ENV:"preview",PARENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),rows=new Map(),writes=[];
 const db={get:async(c,id)=>structuredClone(rows.get(c+"/"+id)??null),insert:async(c,id,row)=>{writes.push(c);const k=c+"/"+id;if(rows.has(k))return false;rows.set(k,structuredClone(row));return true;}};
 function parent(email,consented=true){
 const token=crypto.sessionToken(),accountId=crypto.identityDigest("parent-preview-session",email),parentId="qa-j2-"+accountId;
 rows.set("AuthSessions/"+crypto.sessionDigest(token),{sessionDigest:crypto.sessionDigest(token),accountId,accountType:"parent-test",createdAt:date(now),expiresAt:date(now+43200000),revokedAt:null,stateVersion:crypto.newVersion()});
 if(consented){rows.set("Parents/"+parentId,{parentId,email:parentId+"@example.invalid",emailVerified:true,accountStatus:"preview-test"});rows.set("PrivacyConsents/"+parentId+"-consent",{parentId,noticeVersion:NOTICE_VERSION,acceptedAt:date(now)});}
 return token;
 }
 const token=parent("parent@example.com");
 const call=(i=input,extra={})=>dispatchPendingRegistration({input:i,db,crypto,clock,token,...extra});
 return {rows,writes,db,crypto,token,parent,call};
}
test("REG2.2 saves one pending draft with full birthday before payment and restores it",async()=>{
 const f=setup();
 const result=await f.call();assert.equal(result.body.status,"REGISTRATION_SAVED");assert.equal(result.body.registration.birthDate,input.birthDate);
 const snapshot=JSON.stringify([...f.rows]);assert.deepEqual(await f.call(),result);
 const recovered=await f.call({action:"parent-registration-status"});assert.deepEqual(recovered.body.registration,result.body.registration);
 assert.equal(JSON.stringify([...f.rows]),snapshot);assert.deepEqual(f.writes,["SandboxBillingState"]);assert.equal([...f.rows.keys()].some(k=>k.startsWith("Children/")||k.startsWith("M1StudentAccounts/")||k.startsWith("SandboxBillingState/p5-")),false);
});
test("REG2.2 refuses invalid input, missing session, another parent's draft and conflicting details",async()=>{
 const f=setup();assert.equal((await f.call({...input,birthDate:"2015-02-30"})).http,400);assert.equal((await f.call(input,{token:""})).http,401);assert.equal(f.writes.length,0);
 await f.call();const before=JSON.stringify([...f.rows]);assert.equal((await f.call({...input,name:"Other Student"})).body.status,"REGISTRATION_DETAILS_CONFLICT");assert.equal(JSON.stringify([...f.rows]),before);
 const other=f.parent("other@example.com");assert.equal((await f.call({action:"parent-registration-status"},{token:other})).body.registration,null);
});
test("REG2.2 concurrent identical saves and uncertain insert do not duplicate the draft",async()=>{
 const f=setup(),insert=f.db.insert;
 f.db.insert=async(...args)=>{const result=await insert(...args);if(result)throw Error("response lost");return result;};
 const results=await Promise.all([f.call(),f.call()]);assert.ok(results.every(x=>x.body.status==="REGISTRATION_SAVED"));assert.equal([...f.rows.keys()].filter(k=>k.startsWith("SandboxBillingState/reg2-")).length,1);
});
test("REG2.2 records the combined-page consent for a verified parent without a separate consent request",async()=>{
 const f=setup(),token=f.parent("new@example.com",false);
 const result=await f.call(input,{token});assert.equal(result.body.status,"REGISTRATION_SAVED");assert.deepEqual(f.writes,["Parents","PrivacyConsents","SandboxBillingState"]);
});
test("REG2.2 unconfirmed storage does not report success or create an account",async()=>{
 const f=setup();f.db.insert=async()=>{throw Error("unavailable");};
 assert.equal((await f.call()).body.status,"REGISTRATION_STORAGE_UNCONFIRMED");assert.equal([...f.rows.keys()].some(k=>k.startsWith("SandboxBillingState/")||k.startsWith("Children/")),false);
});
