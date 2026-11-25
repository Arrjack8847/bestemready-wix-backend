// J2 passwordless authentication policy. Private server-only module.
// NOT a live endpoint. All dependencies must be validated before mounting.
// store.compareAndSet: atomic insert-if-absent / conditional stateVersion update;
// true only for committed write; false only for proven conflict; ambiguous errors throw.
// All timestamps use epoch milliseconds; persistence adapter maps to Wix DATETIME.
// crypto: keyed domain-separated HMAC digests, CSPRNG uniform sixDigits,
// unpredictable version IDs and 256-bit session tokens, constant-time equality.
// abuseGate: atomic per-identity and trusted network/global rate limits, fail closed.
// accounts: unique normalized email enforced by atomic identity-based insert.
// sessions: unique digest insert; no plaintext session tokens at rest.
// mailer: server-side provider, never log code or secrets. No delivery implementation.
// clock: trusted server time. No caller-supplied identity or timestamps.
// Do not return internal verification result directly to a browser.
export function createParentAuth(deps){
  const {store,crypto,abuseGate,mailer,accounts,sessions,clock}=deps;
  const policy={digits:6,ttlMs:300000,cooldownMs:60000,maxFailures:5,lockMs:900000,sessionMs:43200000};
  const accepted={accepted:true};
  const refused={verified:false};
  function emailOf(input){
    if(typeof input!=="string")return null;
    const email=input.trim().toLowerCase();
    return email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:null;
  }
  async function change(key,transition){
    for(let i=0;i<8;i++){
      const prev=await store.readStrong(key);
      const next=transition(prev,clock.now());
      if(!next)return null;
      next.stateVersion=crypto.newVersion();
      const won=await store.compareAndSet(key,prev?.stateVersion??null,next);
      if(won===true)return next;
      if(won!==false)throw new Error("Invalid atomic store result");
    }
    throw new Error("Concurrent authentication update");
  }
  async function requestCode(input,requestContext){
    const email=emailOf(input);
    if(!email)return accepted;
    const key=crypto.identityDigest("parent",email);
    if(!await abuseGate.allow("request",key,requestContext))return accepted;
    const code=crypto.sixDigits();
    if(typeof code!=="string"||!/^\d{6}$/.test(code))throw new Error("Invalid secure random output");
    const challengeId=crypto.newVersion();
    const digest=crypto.codeDigest(key,challengeId,code);
    const saved=await change(key,(old,now)=>{
      if(old&&((old.lockedUntil??0)>now||(old.lastRequestedAt??0)+policy.cooldownMs>now))return null;
      const failures=old&&old.lockedUntil&&old.lockedUntil<=now?0:(old?.failedAttempts??0);
      return {identityKey:key,challengeId,codeDigest:digest,failedAttempts:failures,
        expiresAt:now+policy.ttlMs,lockedUntil:null,consumedAt:null,lastRequestedAt:now};
    });
    if(saved)await mailer.sendParentCode(email,code,policy.ttlMs);
    return accepted;
  }
  async function verifyCode(input,code,requestContext){
    const email=emailOf(input);
    if(!email||typeof code!=="string"||!/^\d{6}$/.test(code))return refused;
    const key=crypto.identityDigest("parent",email);
    if(!await abuseGate.allow("verify",key,requestContext))return refused;
    const saved=await change(key,(old,now)=>{
      if(!old||old.consumedAt!==null||old.expiresAt<=now||
        (old.lockedUntil??0)>now||old.failedAttempts>=policy.maxFailures)return null;
      const candidate=crypto.codeDigest(key,old.challengeId,code);
      if(crypto.constantTimeEqual(candidate,old.codeDigest)){
        return {...old,codeDigest:"",consumedAt:now,failedAttempts:0,lockedUntil:null};
      }
      const failedAttempts=old.failedAttempts+1;
      return {...old,failedAttempts,lockedUntil:failedAttempts>=policy.maxFailures?now+policy.lockMs:null};
    });
    if(!saved||saved.consumedAt===null)return refused;
    // The code has already been consumed by the successful conditional write.
    // If account/session creation fails, fail closed and require a new code.
    const parent=await accounts.ensureVerifiedParent(email,key);
    if(!parent||parent.accountStatus!=="Active"||typeof parent.parentId!=="string"||!parent.parentId)return refused;
    const token=crypto.sessionToken();
    const issuedAt=clock.now();
    await sessions.insertUnique({
      sessionDigest:crypto.sessionDigest(token),accountId:parent.parentId,
      accountType:"parent",createdAt:issuedAt,expiresAt:issuedAt+policy.sessionMs,revokedAt:null
    });
    // Internal result only: HTTP adapter MUST set secure HttpOnly cookie, never JSON token.
    return {verified:true,sessionToken:token,expiresAt:issuedAt+policy.sessionMs};
  }
  return {requestCode,verifyCode,policy:Object.freeze(policy)};
}
