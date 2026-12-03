// Dev-site-only release fence. No mutation of CMS or provider records.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
const repo='Arrjack8847/bestemready-wix-backend',branch='integration/v2-cloud-backend',site='09d613aa-3a95-42ff-9ee3-2aa0c706c447',base='298fae39d06bf9cee8513d53eb7f73555c559c01',sha=process.env.GITHUB_SHA;
assert.equal(process.env.GITHUB_REPOSITORY,repo);assert.equal(process.env.GITHUB_REF,'refs/heads/'+branch);assert.match(sha??'',/^[a-f0-9]{40}$/);
assert.equal(JSON.parse(readFileSync('wix.config.json','utf8')).siteId,site);
const root='https://designerbestemread.wixstudio.com/my-site-1/_functions/';
const mode=process.argv[2];
const marker='src/backend/v2/release-revision.js';
const expectedHttp="// Isolated development-only HitPay sandbox receiver.\nimport { handleSandboxWebhook } from 'backend/hitpay-sandbox-webhook';\nimport { cloudHealth } from 'backend/v2/cloud-health';\nimport { runtimeProbe } from 'backend/v2/cloud-runtime-probe';\nimport { nativeBusiness } from 'backend/v2/cloud-business-endpoint';\nimport { nativeBootstrap } from 'backend/v2/cloud-bootstrap-endpoint';\nexport async function post_v2QaBootstrap(request) { return nativeBootstrap(request); }\nexport async function post_v2Business(request) { return nativeBusiness(request); }\nexport async function post_v2RuntimeProbe(request) { return runtimeProbe(request); }\nexport async function post_hitpaySandbox(request) { return handleSandboxWebhook(request); }\nexport function get_v2CloudHealth() { return cloudHealth(); }\n";
assert.equal(readFileSync('src/backend/http-functions.js','utf8'),expectedHttp,'Unreviewed HTTP surface; release blocked');
if(mode==='stamp'){assert.match(readFileSync(marker,'utf8'),/revision='unreleased'/);writeFileSync(marker,"// Exact isolated source revision, stamped by the release runner.\nexport const revision='"+sha+"';\n");process.exit(0)}
assert.ok(process.env.GH_TOKEN);
const request=(path,init={})=>fetch('https://api.github.com/repos/'+repo+path,{...init,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'}});
const get=async path=>{const r=await request(path);if(!r.ok)throw Error('GITHUB_RELEASE_METADATA_UNAVAILABLE:'+r.status);return r.json()};
const tag=(kind,rev)=>'refs/tags/wix-v2-release-'+kind+'-'+rev;
const list=async kind=>{const rows=await get('/git/matching-refs/tags/wix-v2-release-'+kind+'-');if(!Array.isArray(rows)||rows.length>=100)throw Error('RELEASE_HISTORY_UNBOUNDED');return new Map(rows.map(x=>[x.ref,x.object.sha]));};
async function createTag(kind){
 const name=tag(kind,sha),r=await request('/git/refs',{method:'POST',body:JSON.stringify({ref:name,sha})});
 if(r.status!==201)throw Error('RELEASE_TAG_UNCONFIRMED:'+kind);
 const saved=await get('/git/ref/'+name.slice(5));assert.equal(saved.object.sha,sha);
}
async function webhook(){
 // Intentionally unsigned empty request; old receiver rejects before fetching secrets, parsing or inserting.
 const r=await fetch(root+'hitpaySandbox',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,401,'Existing sandbox receiver baseline is not verified');
 assert.equal(r.headers.get('x-j3-receiver-revision'),'j3-eight-events-v1','Existing receiver revision differs');
}
async function health(){
 const r=await fetch(root+'v2CloudHealth',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json'}});
 if(r.status===404)return null;
 assert.equal(r.status,200);assert.match(r.headers.get('cache-control')??'',/no-store/i);
 const j=await r.json();assert.equal(j.site,site);assert.equal(j.authority,'LIVE_AUTHORITY_NOT_ACCEPTED');assert.match(j.revision,/^[a-f0-9]{40}$/);return j.revision;
}
if(mode==='claim'){
 const [main,head,diff,intents,verified]=await Promise.all([get('/git/ref/heads/main'),get('/git/ref/heads/'+branch),get('/compare/'+base+'...'+sha),list('intent'),list('verified')]);
 assert.equal(main.object.sha,base,'Main changed; release requires review');
 assert.equal(head.object.sha,sha,'Superseded release');
 assert.equal(diff.status,'ahead');assert.ok(Array.isArray(diff.files)&&diff.files.length<300);
 for(const f of diff.files){
  const p=f.filename;
  if(f.status==='modified'&&['package.json','src/backend/http-functions.js'].includes(p))continue;
  if(f.status==='added'&&/^(?:src\/backend\/v2\/|tests\/v2-|scripts\/v2-ci\/|docs\/v2-|\.github\/workflows\/v2-wix-cloud\.yml$)/.test(p))continue;
  if(f.status==='added'&&/^tests\/v2-/.test(p))continue;
  if(f.status==='added'&&['scripts/v2-provider-acceptance.mjs','scripts/v2-reconciliation-acceptance.mjs'].includes(p))continue;
  throw Error('UNREVIEWED_BASELINE_CHANGE:'+p);
 }
 for(const [ref,value] of intents){const revision=ref.split('intent-').at(-1);if(value!==revision||verified.get(tag('verified',revision))!==revision)throw Error('UNRESOLVED_RELEASE_INTENT:'+revision)}
 await webhook();const previous=await health();
 if(previous!==null&&verified.get(tag('verified',previous))!==previous)throw Error('UNKNOWN_LIVE_REVISION');
 if(previous===null&&verified.size)throw Error('PREVIOUS_RELEASE_NOT_VISIBLE');
 if(previous===sha){appendFileSync(process.env.GITHUB_OUTPUT,'claimed=false\n');process.exit(0)}
 console.log(previous?'Previous independently verified revision: '+previous:'Initial release: old receiver confirmed; source rollback candidate is '+base+' (not independently verified full prior site revision).');
 await createTag('intent');appendFileSync(process.env.GITHUB_OUTPUT,'claimed=true\n');
}else if(mode==='verify'){
 const intent=await get('/git/ref/'+tag('intent',sha).slice(5));assert.equal(intent.object.sha,sha);
 // Only poll reads for eventual visibility. Never repeat publish.
 let good=false;for(let i=0;i<6;i++){try{if(await health()===sha){await webhook();good=true;break}}catch{}if(i<5)await new Promise(r=>setTimeout(r,5000))}
 if(!good)throw Error('DEVELOPMENT_RELEASE_UNCONFIRMED: retain intent, do not retry or rollback blindly');
 await createTag('verified');console.log('Development site exact source revision and old receiver verified; LIVE_AUTHORITY_NOT_ACCEPTED retained.');
}else throw Error('UNKNOWN_RELEASE_MODE');
