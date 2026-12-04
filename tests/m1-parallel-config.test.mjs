import {test} from "node:test";
import assert from "node:assert/strict";
import {readParallelConfig} from "../src/backend/m1/parallel-config.js";
test("PF2 starts independent reads together and maps out-of-order results correctly",async()=>{
 const pending=new Map();
 const reads=[];
 const result=readParallelConfig(name=>{reads.push(name);return new Promise(resolve=>pending.set(name,resolve));},{data:"data-vault",auth:"auth-vault",sender:"sender-vault"});
 assert.deepEqual(reads,["data-vault","auth-vault","sender-vault"]);
 pending.get("sender-vault")("sender");pending.get("data-vault")("data");pending.get("auth-vault")("auth");
 assert.deepEqual(await result,{data:"data",auth:"auth",sender:"sender"});
});
test("PF2 rejects failed configuration instead of returning partial data",async()=>{
 await assert.rejects(readParallelConfig(async name=>{if(name==="bad")throw Error("CONFIGURATION_REQUIRED");return "ok";},{first:"good",second:"bad"}),/CONFIGURATION_REQUIRED/);
});
test("PF2 never caches a previous request's configuration",async()=>{
 let n=0;const read=async()=>String(++n);
 assert.deepEqual(await readParallelConfig(read,{value:"vault"}),{value:"1"});
 assert.deepEqual(await readParallelConfig(read,{value:"vault"}),{value:"2"});
});
