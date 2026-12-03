import {test} from "node:test";
import assert from "node:assert/strict";
import {scryptSync} from "node:crypto";
import {createQaAdminAuth} from "../src/backend/m1/qa-admin-auth.js";
function fixture(){
 const rows=new Map();let now=1700000000000;
 const db={get:async(c,id)=>structuredClone(rows.get(c+"/"+id)??null),insert:async(c,id,row)=>{const k=c+"/"+id;if(rows.has(k))return false;rows.set(k,structuredClone(row));return true;},replaceIfVersion:async(c,id,v,row)=>{const k=c+"/"+id;if(rows.get(k)?.stateVersion!==v)return false;rows.set(k,structuredClone(row));return true;}};
 const salt="ab".repeat(16),password="fixture-only-password",config=JSON.stringify({username:"qa-owner",salt,passwordHash:scryptSync(password,Buffer.from(salt,"hex"),32,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString("hex"),sessionKey:"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"});
 const clock={now:()=>now};return {rows,db,clock,config,password,advance:n=>now+=n};
}
test("QA admin authorization is verified by Wix session records, expires and revokes",async()=>{
 const f=fixture(),auth=createQaAdminAuth(f);
 assert.equal(await auth.actor("a".repeat(43)),null);
 assert.equal((await auth.login("qa-owner","wrong")).ok,false);
 const signed=await auth.login("qa-owner",f.password);assert.equal(signed.status,"ADMIN_SIGNED_IN");
 const second=createQaAdminAuth(f);assert.equal((await second.actor(signed.token)).staffId,"staff-qa-admin-owner");
 assert.ok(!JSON.stringify([...f.rows]).includes(signed.token));assert.ok(!JSON.stringify([...f.rows]).includes(f.password));
 await second.logout(signed.token);assert.equal(await auth.actor(signed.token),null);
 const next=await auth.login("qa-owner",f.password);f.advance(4*60*60*1000);assert.equal(await auth.actor(next.token),null);
});
test("QA admin bad credentials are limited durably across recreated runtimes",async()=>{
 const f=fixture();
 for(let i=0;i<5;i++)assert.equal((await createQaAdminAuth(f).login("wrong",f.password)).status,"ADMIN_ACCESS_REQUIRED");
 assert.equal((await createQaAdminAuth(f).login("qa-owner",f.password)).status,"ADMIN_LOGIN_LIMIT");
 f.advance(900000);assert.equal((await createQaAdminAuth(f).login("qa-owner",f.password)).ok,true);
});
