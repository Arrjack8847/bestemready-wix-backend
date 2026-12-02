// Isolated Wix provider acceptance; never use a business collection.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
export async function verifyProvider({request, collection, siteId, allowSyntheticWrites=false}) {
  assert.equal(siteId,'09d613aa-3a95-42ff-9ee3-2aa0c706c447');
  assert.equal(collection,'V2ProviderAcceptance');
  assert.equal(allowSyntheticWrites,true);
  const id=randomUUID(), base='https://www.wixapis.com/wix-data/v2/items';
  const data=(version, marker)=>({stateVersion:version,stateJson:JSON.stringify({marker,audit:[marker]})});
  const read=()=>request('GET',base+'/'+id+'?dataCollectionId='+collection+'&consistentRead=true');
  const update=(expected,version,marker)=>request('PUT',base+'/'+id,{dataCollectionId:collection,dataItem:{id,data:data(version,marker)},condition:{filter:{stateVersion:{$eq:expected}}}});
  const check=(r,version,marker)=>{
    assert.equal(r.status,200);
    assert.equal(r.body.dataItem.id,id);
    assert.equal(r.body.dataItem.dataCollectionId,collection);
    assert.equal(r.body.dataItem.data.stateVersion,version);
    assert.equal(r.body.dataItem.data.stateJson,data(version,marker).stateJson);
  };
  const initial=await request('POST',base,{dataCollectionId:collection,dataItem:{id,data:data('0','initial')}});
  assert.ok(initial.status===200||initial.status===201);
  check(await read(),'0','initial');
  const results=await Promise.all([update('0','1','revocation'),update('0','2','protected-write')]);
  assert.equal(results.filter(r=>r.status===200).length,1);
  const winner=results[0].status===200?0:1;
  assert.ok([409,412,428].includes(results[1-winner].status));
  const version=winner===0?'1':'2', marker=winner===0?'revocation':'protected-write';
  check(await read(),version,marker);
  const stale=await update('0','3','stale-replay');
  assert.ok([409,412,428].includes(stale.status));
  check(await read(),version,marker);
  // Synthetic record retained for evidence; no automatic deletion or business writes.
  return {id,version,marker,conditionalRace:'PASS',consistentRead:'PASS',staleReplay:'PASS'};
}
