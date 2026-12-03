import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyRelease,attempted} from '../scripts/v2-ci/release-reconciliation-core.mjs';
const old={receiverStatus:401,receiverRevision:'j3-eight-events-v1'};
test('404 retains intent and verifies old unsigned receiver',()=>assert.equal(classifyRelease({...old,healthStatus:404}),'NEW_REVISION_NOT_VISIBLE_INTENT_RETAINED'));
test('exact new marker is not permission to clear intent or retry',()=>assert.equal(classifyRelease({...old,healthStatus:200,cacheControl:'no-store',healthBody:{site:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',revision:attempted,authority:'LIVE_AUTHORITY_NOT_ACCEPTED'}}),'ATTEMPTED_REVISION_VISIBLE_INTENT_REQUIRES_REVIEW'));
test('unknown revision or legacy receiver failure remains blocked',()=>{assert.equal(classifyRelease({...old,healthStatus:200}),'UNKNOWN_LIVE_STATE_INTENT_RETAINED');assert.equal(classifyRelease({healthStatus:404,receiverStatus:500}),'EXISTING_RECEIVER_NOT_VERIFIED')});
