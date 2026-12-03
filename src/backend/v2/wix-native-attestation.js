// QA-only runtime proof: bridge challenge + independent site-local witness + pinned REST witness
// + native and REST key-bound anchor. Not a production or business-authorization grant.
import {nativeQaProfile as p,namespaceAnchorId as id,qaKeysDistinct} from './wix-qa-namespace.js';
import {witnessId,matchesNativeWitness,matchesRestWitness} from './wix-native-site-witness.js';
import {namespaceBinding,openWixQaRuntime} from './wix-qa-runtime.js';
import {verifyBootstrapChallenge} from './cloud-bootstrap-wire.js';
import {verifyNativeBusinessInvocation} from './native-business-invocation.js';
// The purpose is selected by a fixed server entrypoint, never by HTTP input.
const checkChallenge=(purpose,options)=>purpose==='business-invocation'?verifyNativeBusinessInvocation(options):purpose==='bootstrap'?verifyBootstrapChallenge(options):false;
const site='09d613aa-3a95-42ff-9ee3-2aa0c706c447',branch='integration/v2-cloud-backend',root='https://www.wixapis.com/wix-data/v2/items';
export async function verifyNativeSiteContext({envelope,revision,getSecretValue,request,readNativeItem,clock=Date.now,purpose='bootstrap'}={}){
 const get=async name=>(await getSecretValue(name))?.value;
 const [key,origin]=await Promise.all(['V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(get));
 if(!checkChallenge(purpose,{key,envelope,revision,origin,now:clock()}))throw Error('NATIVE_CHALLENGE_DENIED');
 const apiKey=await get(p.dataSecret);
 if(typeof apiKey!=='string'||!/^[!-~]+$/.test(apiKey))throw Error('NATIVE_STORAGE_KEY_REQUIRED');
 const native=await readNativeItem(p.collection,witnessId);
 if(!matchesNativeWitness(native))throw Error('NATIVE_SITE_WITNESS_MISMATCH');
 const r=await request(root+'/'+witnessId+'?dataCollectionId='+p.collection+'&consistentRead=true',{method:'GET',headers:{Authorization:apiKey,'wix-site-id':site,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
 if(r.status!==200||!matchesRestWitness((await r.json())?.dataItem))throw Error('NATIVE_REST_WITNESS_MISMATCH');
 if(!checkChallenge(purpose,{key,envelope,revision,origin,now:clock()}))throw Error('NATIVE_CHALLENGE_EXPIRED');
 return true;
}
export async function openAttestedNativeQaRuntime(options){
 await verifyNativeSiteContext(options);
 const {envelope,revision,getSecretValue,request,readNativeItem,clock=Date.now,purpose='bootstrap'}=options;
 const get=async name=>(await getSecretValue(name))?.value;
 const [shardKey,parent,student,key,origin]=await Promise.all([p.shardSecret,p.parentSecret,p.studentSecret,'V2_REVIEW_BRIDGE_KEY','V2_REVIEW_ORIGIN'].map(get));
 if(!qaKeysDistinct([shardKey,parent,student,key]))throw Error('NATIVE_QA_KEYS_REQUIRED');
 const expected=namespaceBinding({shardKey,parent,student});
 const local=await readNativeItem(p.collection,id);
 if(local?._id!==id||local.schemaVersion!==1||local.namespace!==p.id||local.keyBinding!==expected)throw Error('NATIVE_LOCAL_ANCHOR_MISMATCH');
 if(!checkChallenge(purpose,{key,envelope,revision,origin,now:clock()}))throw Error('NATIVE_CHALLENGE_EXPIRED');
 // openWixQaRuntime independently reads the exact anchor through the pinned REST transport.
 return openWixQaRuntime({attestRuntime:async()=>({siteId:site,branch,scope:'isolated-wix-preview',production:false}),getSecretValue,request,clock,profile:p});
}
