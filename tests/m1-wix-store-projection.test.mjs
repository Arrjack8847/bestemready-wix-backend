import {test} from "node:test";
import assert from "node:assert/strict";
import {createWixStore} from "../src/backend/m1/parent-auth/wix-store.js";
const studentId="s1-"+"a".repeat(64),parentId="qa-j2-"+"b".repeat(64);
const student={studentId:parentId,nickname:"Fixture",nicknameKey:"fixture",registeredAt:1700000000000,stateVersion:"v",accountStatus:"preview-test",pinHash:"excluded"};
const parent={parentId,accountStatus:"preview-test",emailVerified:true,email:parentId+"@example.invalid",unneeded:"excluded"};
function fixture(tamper=x=>x){
 const calls=[];
 const db=createWixStore({VERCEL_ENV:"preview",WIX_DEV_SITE_ID:"09d613aa-3a95-42ff-9ee3-2aa0c706c447",WIX_DEV_DATA_API_KEY:"fixture"},async (url,o)=>{
  const q=JSON.parse(o.body);calls.push(q);
  assert.match(url,/\/query$/);assert.equal(o.method,"POST");
  assert.equal(q.consistentRead,true);assert.equal(q.returnTotalCount,true);
  const isStudent=q.dataCollectionId==="M1StudentAccounts",source=isStudent?student:parent;
  const data=Object.fromEntries(q.query.fields.map(k=>[k,source[k]]));
  const row={id:isStudent?studentId:parentId,dataCollectionId:q.dataCollectionId,data};
  return {ok:true,status:200,json:async()=>tamper({dataItems:[row],pagingMetadata:{total:1}})};
 });
 return {db,calls};
}
test("PF12.3 count and directory project only required fields while preserving result shapes",async()=>{
 const {db,calls}=fixture();
 assert.equal(await db.countPreviewStudents(),1);
 assert.deepEqual(await db.listPreviewStudents(1),{total:1,items:[{accountId:studentId,studentId:parentId,nickname:"Fixture",nicknameKey:"fixture",registeredAt:1700000000000,stateVersion:"v",accountStatus:"preview-test"}]});
 assert.deepEqual(await db.listPreviewPaymentParents(1),{total:1,items:[parentId]});
 assert.deepEqual(calls.map(q=>q.query.fields),[["accountStatus"],["studentId","nickname","nicknameKey","registeredAt","stateVersion","accountStatus"],["parentId","accountStatus","emailVerified","email"]]);
 assert.equal(calls[1].query.paging.offset,0);assert.equal(calls[2].query.sort[0].fieldName,"parentId");
});
test("PF12.3 projected rows still reject invalid identity, status and incomplete counts",async()=>{
 const wrong=fixture(r=>{r.dataItems[0].data.accountStatus="invalid";return r;});
 await assert.rejects(wrong.db.countPreviewStudents(),/STUDENT_COUNT_UNCONFIRMED/);
 await assert.rejects(wrong.db.listPreviewStudents(1),/INVALID_ACCOUNT/);
 const parent=fixture(r=>{delete r.dataItems[0].data.email;return r;});
 await assert.rejects(parent.db.listPreviewPaymentParents(1),/PAYMENT_PARENT_DIRECTORY_UNCONFIRMED/);
 const count=fixture(r=>{r.pagingMetadata.total=2;return r;});
 await assert.rejects(count.db.listPreviewStudents(1),/DIRECTORY_UNCONFIRMED/);
});
