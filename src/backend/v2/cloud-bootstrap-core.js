import {timingSafeEqual} from 'crypto';
import {nativeQaProfile as p,namespaceAnchorId as id,qaKeysDistinct} from './wix-qa-namespace.js';
import {matchesRestWitness} from './wix-native-site-witness.js';
import {namespaceBinding} from './wix-qa-runtime.js';
import {verifyBootstrapChallenge,signBootstrapReceipt} from './cloud-bootstrap-wire.js';
const site='09d613aa-3a95-42ff-9ee3-2aa0c706c447',root='https://www.wixapis.com/wix-data/v2/items';
const denied=()=>({status:503,body:{ok:false,code:'LIVE_AUTHORITY_NOT_ACCEPTED'}});
export async function bootstrapNativeAnchor({envelope,revision,getSecretValue,request,clock=Date.now}={}){
 try{
  const get=async name=>(await getSecretValue(name))?.value;
  const [key,origin]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(get));
  if(!verifyBootstrapChallenge({key,envelope,revision,origin,now:clock()}))return {status:403,body:{ok:false,code:'FORBIDDEN'}};
  const [apiKey,shardKey,parent,student]=await Promise.all([p.dataSecret,p.shardSecret,p.parentSecret,p.studentSecret].map(get));
  if(typeof apiKey!=='string'||!/^[!-~]+$/.test(apiKey)||!qaKeysDistinct([key,shardKey,parent,student]))return denied();
  const expected=namespaceBinding({shardKey,parent,student});
  const call=(url,method,body)=>request(url,{method,headers:{Authorization:apiKey,'wix-site-id':site,Accept:'application/json','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  const read=()=>call(root+'/'+id+'?dataCollectionId='+p.collection+'&consistentRead=true','GET');
  const match=async r=>{
   if(r.status!==200)return false;
   const item=(await r.json())?.dataItem,d=item?.data;
   return item?.id===id&&item.dataCollectionId===p.collection&&d?.schemaVersion===1&&d.namespace===p.id&&typeof d.keyBinding==='string'&&/^[a-f0-9]{64}$/.test(d.keyBinding)&&timingSafeEqual(Buffer.from(d.keyBinding,'hex'),Buffer.from(expected,'hex'));
  };
  const receipt=state=>({status:200,body:signBootstrapReceipt({key,envelope,state})});
  const before=await read();
  if(before.status===200)return await match(before)?receipt('existing'):denied();
  if(before.status!==404)return denied();
  // Exactly the independently provisioned witness must be present before initial anchor creation.
  const q=await call(root+'/query','POST',{dataCollectionId:p.collection,query:{paging:{limit:2}},returnTotalCount:true,consistentRead:true});
  if(q.status!==200)return denied();
  const rows=await q.json();
  if(!Array.isArray(rows.dataItems)||rows.dataItems.length!==1||rows.pagingMetadata?.total!==1||!matchesRestWitness(rows.dataItems[0])){
   const again=await read();return await match(again)?receipt('existing'):denied();
  }
  if(!verifyBootstrapChallenge({key,envelope,revision,origin,now:clock()}))return denied();
  // Create-only fixed ID, never PUT/delete. Lost acknowledgment is reconciled by the next authenticated request.
  const created=await call(root,'POST',{dataCollectionId:p.collection,dataItem:{id,data:{schemaVersion:1,namespace:p.id,keyBinding:expected}}});
  if(!created.ok&&![409,412,428].includes(created.status))return denied();
  return await match(await read())?receipt(created.ok?'created':'existing'):denied();
 }catch{return denied()}
}
