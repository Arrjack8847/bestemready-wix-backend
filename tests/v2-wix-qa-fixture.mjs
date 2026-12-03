import {openWixQaRuntime} from '../src/backend/v2/wix-qa-runtime.js';
export const proof={siteId:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',branch:'integration/v2-cloud-backend',scope:'isolated-wix-preview',production:false};
export const runtimeFor=(request,override={})=>openWixQaRuntime({attestRuntime:async()=>({...proof,...override}),getSecretValue:async name=>({value:name==='WIX_DEV_DATA_API_KEY'?'fixture-key':'a'.repeat(64)}),request});
