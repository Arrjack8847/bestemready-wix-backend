import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAccountRequestResolver} from '../src/backend/v2/account-request-context.js';

test('sign-out cleanup has stable, distinct, secret-safe request keys per session', async()=>{
 const seen=[];
 const resolve=createAccountRequestResolver({requestId:'request-1',key:Buffer.alloc(32,7),authorize:async input=>{seen.push(input);return input.args[0]==='unrelated'?null:'student-1'}});
 const first=await resolve({operation:'sign-out',args:['session-one']});
 const repeat=await resolve({operation:'sign-out',args:['session-one']});
 const second=await resolve({operation:'sign-out',args:['session-two']});
 assert.deepEqual(first,repeat);
 assert.notEqual(first.requestId,second.requestId);
 assert.ok(!JSON.stringify([first,second]).includes('session-one'));
 assert.equal(await resolve({operation:'sign-out',args:['unrelated']}),null);
 assert.equal(seen.length,4);
});
