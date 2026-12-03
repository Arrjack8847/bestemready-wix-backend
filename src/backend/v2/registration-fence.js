// Internal request-scoped authority fence. Never deserialize this capability from HTTP.
const capabilities=new WeakMap();
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
export function createRegistrationFence({store,expectedVersion,action,attemptId,actor,authorize}){
 if(!store||!token(expectedVersion)||!token(attemptId)||typeof actor!=='string'||!actor||!['begin','checkout/open','checkout/recover','checkout/reconcile','complete'].includes(action)||typeof authorize!=='function')throw Error('INVALID_REGISTRATION_FENCE');
 const fence=Object.freeze({});let version=expectedVersion,closed=false;
 function allowed(state){try{return !closed&&authorize(structuredClone(state),version)===true;}catch{return false;}}
 async function read(){if(closed)throw Error('REGISTRATION_CONFLICT');const snap=await store.read();if(snap.version!==version){closed=true;throw Error('REGISTRATION_CONFLICT');}if(!allowed(snap.state)){closed=true;throw Error('REGISTRATION_FORBIDDEN');}return snap;}
 async function advance(saved,next){
  if(saved?.status==='committed'&&token(saved.version)&&saved.version!==version&&(next===undefined||next===saved.version)){version=saved.version;return saved;}
  if(saved?.status==='already-committed'&&token(saved.version)&&saved.version!==version){
   try{const snap=await store.read();if(snap.version===saved.version&&allowed(snap.state)){version=saved.version;return saved;}}catch{}
  }
  closed=true;return {status:saved?.status==='conflict'?'conflict':'unconfirmed'};
 }
 async function compareAndSet(expected,state,next,guard=()=>true){
  if(closed||expected!==version||typeof guard!=='function'){closed=true;return {status:'conflict'};}
  let saved;try{saved=await store.compareAndSet(expected,state,next,current=>allowed(current)&&guard(current)===true);}catch{closed=true;return {status:'unconfirmed'};}
  return advance(saved,next);
 }
 async function commit(expected,state,mutate){
  if(closed||expected!==version||typeof mutate!=='function'){closed=true;return {status:'conflict'};}
  let saved;try{saved=await mutate({expectedVersion:expected,state,guard:current=>allowed(current)});}catch{closed=true;return {status:'unconfirmed'};}
  return advance(saved,saved?.version);
 }
 capabilities.set(fence,{store,action,attemptId,actor,scoped:Object.freeze({read,compareAndSet,commit})});return fence;
}
export function registrationStore(store,fence,action,attemptId,actor){
 if(fence===undefined)return store; // Legacy internal methods; canonical parent composition always supplies a fence.
 const bound=capabilities.get(fence);if(!bound||bound.store!==store||bound.action!==action||bound.attemptId!==attemptId||(actor!==undefined&&bound.actor!==actor))throw Error('REGISTRATION_FORBIDDEN');return bound.scoped;
}
