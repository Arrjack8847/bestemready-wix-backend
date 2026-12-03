import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBusinessInvocation} from '../src/backend/v2/native-business-invocation.js';
import {createNativeInvocationLedger} from '../src/backend/v2/wix-native-invocation-ledger.js';
import {namespaceBinding,openWixQaRuntime} from '../src/backend/v2/wix-qa-runtime.js';
import {nativeQaProfile as p,namespaceAnchorId as anchor} from '../src/backend/v2/wix-qa-namespace.js';
const k=offset=>Array.from({length:32},(_,i)=>(i+offset).toString(16).padStart(2,'0')).join('');
const key=k(96),shardKey=k(0),parent=k(32),student=k(64),now=1796288400000,revision='a'.repeat(40),origin='https://fixture.vercel.app';
const proof={siteId:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',branch:'integration/v2-cloud-backend',scope:'isolated-wix-preview',production:false};
function mock(){
 const rows=new Map([[anchor,{schemaVersion:1,namespace:p.id,keyBinding:namespaceBinding({shardKey,parent,student})}]]);let fail=false;
 const response=(status,value)=>({status,ok:status>=200&&status<300,async json(){return value}});
 const request=async(url,opt)=>{
  const u=new URL(url),id=u.pathname.split('/').at(-1);
  if(opt.method==='GET'){const row=rows.get(id);return row?response(200,{dataItem:{id,dataCollectionId:p.collection,data:row}}):response(404,{})}
  if(opt.method==='POST'){const {dataCollectionId,dataItem}=JSON.parse(opt.body);assert.equal(dataCollectionId,p.collection);if(rows.has(dataItem.id))return response(409,{});rows.set(dataItem.id,dataItem.data);if(fail)throw Error('lost receipt');return response(200,{})}
  throw Error('unexpected request');
 };
 const secrets={[p.dataSecret]:'fixture-only',[p.shardSecret]:shardKey,[p.parentSecret]:parent,[p.studentSecret]:student,V2_REVIEW_BRIDGE_KEY:key};
 return {rows,loseReceipt(){fail=true},async runtime(){return openWixQaRuntime({attestRuntime:async()=>proof,getSecretValue:async n=>({value:secrets[n]}),request,clock:()=>now,profile:p})}};
}
const invoke=(requestId='fixture-1',body={email:'fixture@example.com'})=>createNativeBusinessInvocation({key,revision,origin,method:'POST',operation:'parent/otp/request',requestId,payload:{body},now});
test('global nonce replay and same principal command survive runtime recreation',async()=>{
 const m=mock(),a=createNativeInvocationLedger({runtime:await m.runtime(),key,revision,origin}),e=invoke();
 assert.equal((await a.reserve({envelope:e,identity:'fixture-parent'})).status,'reserved');
 const b=createNativeInvocationLedger({runtime:await m.runtime(),key,revision,origin});
 assert.equal((await b.reserve({envelope:e,identity:'fixture-other'})).status,'replay');
 assert.equal((await b.reserve({envelope:invoke(),identity:'fixture-parent'})).status,'reconciliation-required');
 assert.equal((await b.reserve({envelope:invoke('fixture-1',{email:'other@example.com'}),identity:'fixture-parent'})).status,'conflict');
 assert.ok(!JSON.stringify([...m.rows]).includes('fixture@example.com'));
});
test('uncertain create denies, tampering never reaches storage',async()=>{
 const m=mock(),a=createNativeInvocationLedger({runtime:await m.runtime(),key,revision,origin}),e=invoke();
 assert.equal((await a.reserve({envelope:{...e,requestId:'changed'},identity:'fixture-parent'})).status,'denied');
 assert.equal(m.rows.size,1);
 m.loseReceipt();assert.equal((await a.reserve({envelope:e,identity:'fixture-parent'})).status,'reconciliation-required');
 assert.equal((await a.reserve({envelope:e,identity:'fixture-parent'})).status,'replay');
});
