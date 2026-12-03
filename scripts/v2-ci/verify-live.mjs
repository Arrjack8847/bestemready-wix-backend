// Read-only post-publish probe; must not be used to certify a preview.
import assert from 'node:assert/strict';
const expected=process.argv[2];
assert.match(expected??'',/^[a-f0-9]{40}$/);
const url='https://designerbestemread.wixstudio.com/my-site-1/_functions/v2CloudHealth';
const r=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json'}});
assert.equal(r.status,200);
assert.match(r.headers.get('content-type')??'',/^application\/json\b/i);
assert.match(r.headers.get('cache-control')??'',/no-store/i);
const body=await r.json();
assert.deepEqual(body,{site:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',revision:expected,authority:'LIVE_AUTHORITY_NOT_ACCEPTED'});
console.log('Exact development-site backend revision verified; business authority remains on hold.');
