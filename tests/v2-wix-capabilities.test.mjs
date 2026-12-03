import test from 'node:test';
import assert from 'node:assert/strict';
import {createWixDiagnosticReader,createWixVersionProbe,requireAtomicBusinessTransport} from '../src/backend/v2/wix-capabilities.js';
const config={collection:'fixture',recordId:'fictional',store:{get:async()=>({stateVersion:'a'}),replaceIfVersion:async()=>true}};
test('diagnostic reader exposes no mutation',async()=>{const r=createWixDiagnosticReader(config);assert.equal((await r.readStrong()).stateVersion,'a');assert.equal(r.atomicGuardedReplace,undefined);assert.throws(()=>requireAtomicBusinessTransport(r));});
test('version probe requires isolated scope',()=>assert.throws(()=>createWixVersionProbe(config)));
test('version probe cannot become business authority',async()=>{const p=createWixVersionProbe({...config,scope:'isolated-fictional-probe'});assert.throws(()=>requireAtomicBusinessTransport(p));assert.equal((await p.probeReplace('a',{stateVersion:'b'})).status,'unconfirmed');});
test('missing atomic capability rejected even with method',()=>assert.throws(()=>requireAtomicBusinessTransport({readStrong(){},atomicGuardedReplace(){},capabilities:{consistentRead:true,conditionalWrite:true}})));
test('explicit complete injected contract accepted structurally',()=>{const t={readStrong(){},atomicGuardedReplace(){},capabilities:{consistentRead:true,conditionalWrite:true,atomicAuthorization:true}};assert.equal(requireAtomicBusinessTransport(t),t);});
