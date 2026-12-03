import {appendFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const repo='Arrjack8847/bestemready-wix-backend',sha=process.env.GITHUB_SHA;
assert.equal(process.env.GITHUB_REPOSITORY,repo);
assert.equal(process.env.GITHUB_REF,'refs/heads/integration/v2-cloud-backend');
assert.match(sha??'',/^[a-f0-9]{40}$/);
assert.ok(process.env.GH_TOKEN);
const root='https://api.github.com/repos/'+repo;
const request=(path,init={})=>fetch(root+path,{...init,redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'}});
const head=await request('/git/ref/heads/integration/v2-cloud-backend');
if(!head.ok)throw Error('BRANCH_HEAD_UNAVAILABLE');
if((await head.json()).object?.sha!==sha){appendFileSync(process.env.GITHUB_OUTPUT,'claimed=false\n');console.log('Superseded commit; no preview.');process.exit(0)}
const ref='tags/wix-v2-preview-intent-'+sha;
const existing=await request('/git/ref/'+ref);
if(existing.ok){
 if((await existing.json()).object?.sha!==sha)throw Error('PREVIEW_INTENT_MISMATCH');
 throw Error('PREVIEW_ALREADY_ATTEMPTED: reconcile existing preview; no blind duplicate.');
}
if(existing.status!==404)throw Error('PREVIEW_INTENT_READ_FAILED');
const created=await request('/git/refs',{method:'POST',body:JSON.stringify({ref:'refs/'+ref,sha})});
if(created.status!==201)throw Error('PREVIEW_INTENT_UNCONFIRMED: do not retry automatically');
const check=await request('/git/ref/'+ref);
if(!check.ok||(await check.json()).object?.sha!==sha)throw Error('PREVIEW_INTENT_UNCONFIRMED');
appendFileSync(process.env.GITHUB_OUTPUT,'claimed=true\n');
