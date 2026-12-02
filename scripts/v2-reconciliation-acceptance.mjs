import assert from 'node:assert/strict';
import {test} from 'node:test';
// Acceptance oracle only; not a production authority.
export function classify(item, expected) {
 if (!item || item.id !== expected.recordId || item.dataCollectionId !== expected.collection) return 'HOLD_UNKNOWN';
 let state;
 try { state=JSON.parse(item.data.stateJson); } catch { return 'HOLD_UNKNOWN'; }
 if (!Array.isArray(state.operations)) return 'HOLD_UNKNOWN';
 const matches=state.operations.filter(o=>o.id===expected.id);
 if (!matches.length) return 'HOLD_UNKNOWN';
 if(matches.length!==1) return 'REJECT_CONFLICT';
 const o=matches[0];
 if(['identity','action','expectedVersion','fingerprint'].some(k=>typeof expected[k]!=='string'||o[k]!==expected[k])) return 'REJECT_CONFLICT';
 if(!Object.hasOwn(o,'result')) return 'HOLD_UNKNOWN';
 return 'RETURN_RECORDED_RESULT_WITHOUT_WRITE';
}
const expected={recordId:'synthetic',collection:'V2ProviderAcceptance',id:'op',identity:'student',action:'increment',expectedVersion:'0',fingerprint:'request-1'};
const item=(operations)=>({id:expected.recordId,dataCollectionId:expected.collection,data:{stateVersion:'2',stateJson:JSON.stringify({operations})}});
const operation={...expected,result:1};
test('matching durable evidence survives later version',()=>assert.equal(classify(item([operation]),expected),'RETURN_RECORDED_RESULT_WITHOUT_WRITE'));
test('missing evidence holds',()=>assert.equal(classify(item([]),expected),'HOLD_UNKNOWN'));
test('unavailable read holds',()=>assert.equal(classify(null,expected),'HOLD_UNKNOWN'));
test('wrong collection holds',()=>assert.equal(classify({...item([operation]),dataCollectionId:'other'},expected),'HOLD_UNKNOWN'));
test('wrong record holds',()=>assert.equal(classify({...item([operation]),id:'other'},expected),'HOLD_UNKNOWN'));
for(const key of ['identity','action','expectedVersion','fingerprint']) test('conflicting '+key,()=>assert.equal(classify(item([{...operation,[key]:'other'}]),expected),'REJECT_CONFLICT'));
test('duplicate evidence rejects',()=>assert.equal(classify(item([operation,operation]),expected),'REJECT_CONFLICT'));
test('missing outcome holds',()=>{const {result,...rest}=operation;assert.equal(classify(item([rest]),expected),'HOLD_UNKNOWN');});
test('malformed snapshot holds',()=>assert.equal(classify({...item([]),data:{stateJson:'invalid'}},expected),'HOLD_UNKNOWN'));
