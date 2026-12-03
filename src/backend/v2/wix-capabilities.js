// Explicit capability separation: diagnostic reads are not a writable authority.
export function createWixDiagnosticReader({store,collection,recordId}){
 if(typeof store?.get!=='function'||typeof collection!=='string'||!collection||typeof recordId!=='string'||!recordId)throw Error('WIX_READ_CONFIGURATION_REQUIRED');
 return Object.freeze({capabilities:Object.freeze({consistentRead:true,conditionalWrite:false,atomicAuthorization:false}),async readStrong(){return store.get(collection,recordId)}});
}
// A version-only CAS is useful for isolated provider probes, not V2 business mutations.
export function createWixVersionProbe({store,collection,recordId,scope}){
 if(scope!=='isolated-fictional-probe'||typeof store?.replaceIfVersion!=='function')throw Error('WIX_PROBE_CONFIGURATION_REQUIRED');
 const reader=createWixDiagnosticReader({store,collection,recordId});
 return Object.freeze({...reader,capabilities:Object.freeze({consistentRead:true,conditionalWrite:true,atomicAuthorization:false}),async probeReplace(expected,next){
 if(typeof expected!=='string'||!expected||typeof next?.stateVersion!=='string'||!next.stateVersion||expected===next.stateVersion)throw Error('INVALID_PROBE_VERSION');
 try{const result=await store.replaceIfVersion(collection,recordId,expected,next);return result===false?{status:'conflict'}:{status:'unconfirmed'};}catch{return {status:'unconfirmed'}}
 }});
}
// Never promote a version-only adapter to an atomic business authority.
export function requireAtomicBusinessTransport(transport){
 if(transport?.capabilities?.atomicAuthorization!==true||transport.capabilities.conditionalWrite!==true||transport.capabilities.consistentRead!==true||typeof transport.readStrong!=='function'||typeof transport.atomicGuardedReplace!=='function')throw Error('WIX_ATOMIC_AUTHORIZATION_REQUIRED');
 return transport;
}
