// Server-only QA capability. A caller must supply an independently verified runtime attestor.
const SITE='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
const BRANCH='integration/v2-cloud-backend';
const capabilities=new WeakMap();
export async function openWixQaRuntime({attestRuntime,getSecretValue,request,clock=Date.now}={}){
 if(typeof attestRuntime!=='function'||typeof getSecretValue!=='function'||typeof request!=='function'||typeof clock!=='function')throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 const proof=await attestRuntime();
 if(proof?.siteId!==SITE||proof?.branch!==BRANCH||proof?.scope!=='isolated-wix-preview'||proof?.production!==false)throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 const apiKey=(await getSecretValue('WIX_DEV_DATA_API_KEY'))?.value;
 const shardKey=(await getSecretValue('V2_PHASE2_SHARD_KEY'))?.value;
 if(typeof apiKey!=='string'||!/^[!-~]+$/.test(apiKey)||typeof shardKey!=='string'||!/^[a-f0-9]{64}$/.test(shardKey))throw Error('WIX_QA_SECRETS_REQUIRED');
 const cap=Object.freeze({});
 capabilities.set(cap,Object.freeze({apiKey,shardKey,request,clock}));
 return cap;
}
export function requireQaRuntime(cap){
 const cfg=capabilities.get(cap);
 if(!cfg)throw Error('WIX_RUNTIME_NOT_ACCEPTED');
 return cfg;
}
// No live authority capability or HTTP endpoint is issued by this module.
export function requireLiveAuthority(){throw Error('LIVE_AUTHORITY_NOT_ACCEPTED')}
