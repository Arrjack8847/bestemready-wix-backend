import test from 'node:test';
import assert from 'node:assert/strict';
import {openWixQaRuntime} from '../src/backend/v2/wix-qa-runtime.js';
import {proof} from './v2-wix-qa-fixture.mjs';
import {createWixEmailBudget} from '../src/backend/v2/wix-email-budget.js';
const initial=1796280000000;
function fixture(){
 const rows=new Map();let now=initial,uncertain=false,writes=0;
 const request=async(url,init)=>{
  assert.equal(new URL(url).origin,'https://www.wixapis.com');
  const id=decodeURIComponent(new URL(url).pathname.split('/').pop());
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
  if(init.method==='GET')return rows.has(id)?reply({dataItem:rows.get(id)}):reply({},404);
  const body=JSON.parse(init.body);assert.equal(body.dataCollectionId,'V2Phase2AuthorityShards');
  const item={...body.dataItem,dataCollectionId:body.dataCollectionId};
  if(init.method==='POST'){
   if(rows.has(item.id))return reply({},409);
   rows.set(item.id,item);writes++;if(uncertain)throw Error('LOST_ACK');return reply({dataItem:item});
  }
  assert.equal(init.method,'PUT');if(rows.get(id)?.data.stateVersion!==body.condition.filter.stateVersion.$eq)return reply({details:{applicationError:{code:'WDE0193'}}},428);
  rows.set(id,item);writes++;if(uncertain)throw Error('LOST_ACK');return reply({dataItem:item});
 };
 const runtime=()=>openWixQaRuntime({attestRuntime:async()=>proof,getSecretValue:async name=>({value:name==='WIX_DEV_DATA_API_KEY'?'fixture-key':'a'.repeat(64)}),request,clock:()=>now});
 return {rows,runtime,advance:ms=>{now+=ms},uncertain:()=>{uncertain=true},writes:()=>writes};
}
test('concurrent recipient requests from separate runtimes share cooldown and durable quota',async()=>{
 const f=fixture(),a=createWixEmailBudget({runtime:await f.runtime()}),b=createWixEmailBudget({runtime:await f.runtime()});
 const results=await Promise.all([a.reserve('student@example.invalid'),b.reserve('student@example.invalid')]);assert.equal(results.filter(Boolean).length,1);
 assert.equal(await b.reserve('student@example.invalid'),false);f.advance(60000);assert.equal(await a.reserve('student@example.invalid'),true);
 assert.ok(!JSON.stringify([...f.rows]).includes('student@example.invalid'));
});
test('recipient rotation cannot bypass canonical 25-per-hour global quota',async()=>{
 const f=fixture(),a=createWixEmailBudget({runtime:await f.runtime()});
 for(let i=0;i<25;i++)assert.equal(await a.reserve('qa'+i+'@example.invalid'),true);
 assert.equal(await a.reserve('another@example.invalid'),false);assert.equal(f.rows.size,26);
 f.advance(3600000);assert.equal(await a.reserve('another@example.invalid'),true);
});
test('uncertain write, invalid email and fabricated runtime never authorize delivery',async()=>{
 const f=fixture(),a=createWixEmailBudget({runtime:await f.runtime()});
 assert.equal(await a.reserve('bad'),false);assert.equal(f.writes(),0);
 f.uncertain();assert.equal(await a.reserve('qa@example.invalid'),false);assert.equal(f.writes(),1);
 assert.throws(()=>createWixEmailBudget({runtime:{}}),/WIX_RUNTIME_NOT_ACCEPTED/);
});

test('recipient hourly exhaustion and recovered counters survive new runtime',async()=>{
 const f=fixture(),a=createWixEmailBudget({runtime:await f.runtime()});
 for(let i=0;i<5;i++){assert.equal(await a.reserve('qa@example.invalid'),true);f.advance(60000)}
 const b=createWixEmailBudget({runtime:await f.runtime()});assert.equal(await b.reserve('qa@example.invalid'),false);
 f.advance(3600000);assert.equal(await b.reserve('qa@example.invalid'),true);
});
test('daily quota persists across hourly windows and runtime recreation',async()=>{
 const f=fixture();
 for(let h=0;h<3;h++){
  const a=createWixEmailBudget({runtime:await f.runtime()});
  for(let i=0;i<(h===2?10:25);i++)assert.equal(await a.reserve('qa'+h+'-'+i+'@example.invalid'),true);
  if(h<2)f.advance(3600000);
 }
 const b=createWixEmailBudget({runtime:await f.runtime()});assert.equal(await b.reserve('other@example.invalid'),false);
 f.advance(86400000);assert.equal(await b.reserve('other@example.invalid'),true);
});
