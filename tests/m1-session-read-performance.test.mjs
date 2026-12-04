import {test} from "node:test";
import assert from "node:assert/strict";
import {createStudentContext} from "../src/backend/m1/student-auth/session-context.js";
const now=1800000000000,token="A".repeat(43),digest="b".repeat(64),id="c".repeat(64),parentId="qa-j2-"+id;
const date=n=>({$date:new Date(n).toISOString()});
function fixture(role="parent-test",age=1000){
 let current=now,reads=0,writes=0;
 const created=now-age,ttl=role==="parent-test"?43200000:300000;
 let row={accountType:role,accountId:id,sessionDigest:digest,createdAt:date(created),expiresAt:date(created+ttl),revokedAt:null,stateVersion:"original"};
 const db={get:async(c,k)=>{assert.equal(c,"AuthSessions");assert.equal(k,digest);reads++;return row?structuredClone(row):null;},replaceIfVersion:async(c,k,v,next)=>{assert.equal(c,"AuthSessions");assert.equal(k,digest);writes++;if(row?.stateVersion!==v)return false;row=next;return true;}};
 const auth={sessionDigest:()=>digest,identityDigest:()=>id,newVersion:()=>"new"};
 const context=createStudentContext({db,auth,crypto:auth,clock:{now:()=>current},emails:[],mailerFor:()=>null,open:true});
 return {context,reads:()=>reads,writes:()=>writes,change:p=>{row={...row,...p};},advance:n=>{current+=n;}};
}
test("PF12.4 payer uses one strong session read per call and independently rechecks revocation",async()=>{
 const f=fixture();
 assert.deepEqual(await f.context.payer(token),{role:"payer",parentId});assert.equal(f.reads(),1);
 f.change({revokedAt:date(now)});assert.equal(await f.context.payer(token),null);assert.equal(f.reads(),2);
});
test("PF12.4 role, lifetime, digest, and freshness remain required",async()=>{
 for(const invalid of [{accountType:"student-email-proof-v2"},{accountId:"bad"},{sessionDigest:"wrong"},{expiresAt:date(now+1)},{stateVersion:null},{createdAt:date(now+1)}]){
  const f=fixture();f.change(invalid);assert.equal(await f.context.payer(token),null);
 }
 const stale=fixture("parent-test",600001);assert.equal(await stale.context.payer(token),null);
 const expired=fixture("student-email-proof-v2",300000);assert.equal(await expired.context.proof(token),null);
 const f=fixture();assert.equal(await f.context.payer("invalid"),null);assert.equal(f.reads(),0);
});
test("PF12.4 email proof uses one strong read and observes expiry on later calls",async()=>{
 const f=fixture("student-email-proof-v2");
 assert.deepEqual(await f.context.proof(token),{role:"student-email-proof",parentId,stateVersion:"original"});assert.equal(f.reads(),1);
 f.advance(300000);assert.equal(await f.context.proof(token),null);assert.equal(f.reads(),2);
});
