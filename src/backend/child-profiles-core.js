// J2 child profile service — private backend core, not exposed as an HTTP handler.
// No live identity or Wix adapters are connected. All dependencies must fail closed.
// Use a verified parent session on each call; do not accept an account ID from the browser.
// Adapter maps parentId to the Wix Parents reference and ensures record primary IDs match.
// Date-time values use epoch milliseconds internally, converted by the adapter.
// listOwnedStrong must paginate all owned records; no unscoped query or silent truncation.
// No delete, transfer, payment or course authorization operations are provided.
// Birth year range 1900..current UTC year and 100-character name limit are proposed
// validation defaults, not a membership-age policy.
// ids.childId must be stable, collision-resistant, keyed and scoped to the parent.
export function createChildProfiles({identity,parents,children,consents,ids,clock,currentNoticeVersion}) {
  // identity.resolveParent receives server request context, never a body or claimed parent ID.
  // Adapter validates cookie, digest, account type, expiration and revocation on every request.
  const denied=()=>({ok:false,error:"NOT_AUTHORIZED"});
  const missing=()=>({ok:false,error:"CHILD_NOT_FOUND"});
  const invalid=()=>({ok:false,error:"INVALID_INPUT"});
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const validId=id=>typeof id==="string"&&uuid.test(id);
  const exact=(value,keys)=>value!==null&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(value,k));
  const view=row=>({childId:row.childId,name:row.name,birthYear:row.birthYear,accountStatus:row.accountStatus});
  async function authorize(context) {
    const session=await identity.resolveParent(context);
    if(!session||session.accountType!=="parent"||!validId(session.accountId))return null;
    const parent=await parents.getStrong(session.accountId);
    if(!parent||parent.parentId!==session.accountId||parent.emailVerified!==true||parent.accountStatus!=="Active")return null;
    return parent.parentId;
  }
  async function hasConsent(parentId) {
    const version=await currentNoticeVersion();
    if(typeof version!=="string"||!version.trim())return false;
    return (await consents.hasAcceptedStrong(parentId,version))===true;
  }
  function profileFields(input) {
    if(typeof input.name!=="string"||input.name.length>300)return null;
    const name=input.name.trim().normalize("NFC");
    const year=new Date(clock.now()).getUTCFullYear();
    if(!name||Array.from(name).length>100||/[\u0000-\u001f\u007f]/.test(name)||
      !Number.isInteger(input.birthYear)||input.birthYear<1900||input.birthYear>year)return null;
    return {name,birthYear:input.birthYear};
  }
  async function list(context) {
    const parentId=await authorize(context);
    if(!parentId)return denied();
    const rows=await children.listOwnedStrong(parentId);
    if(!Array.isArray(rows)||rows.some(row=>row.parentId!==parentId||!validId(row.childId)))throw new Error("INVALID_CHILD_SCOPE");
    return {ok:true,children:rows.map(view)};
  }
  async function get(context,childId) {
    const parentId=await authorize(context);
    if(!parentId)return denied();
    if(!validId(childId))return missing();
    const row=await children.getOwnedStrong(parentId,childId);
    if(!row||row.parentId!==parentId||row.childId!==childId)return missing();
    return {ok:true,child:view(row)};
  }
  async function create(context,input) {
    const parentId=await authorize(context);
    if(!parentId)return denied();
    if(!exact(input,["requestId","name","birthYear"])||!validId(input.requestId))return invalid();
    const fields=profileFields(input);
    if(!fields)return invalid();
    if(!await hasConsent(parentId))return {ok:false,error:"PRIVACY_CONSENT_REQUIRED"};
    // A server-generated ID derived from verified parent and idempotency key.
    const childId=ids.childId(parentId,input.requestId.toLowerCase());
    if(!validId(childId))throw new Error("INVALID_GENERATED_ID");
    const proposed={childId,parentId,...fields,accountStatus:"Active",createdAt:clock.now()};
    // insertOwnedOnce atomically inserts using the deterministic primary key or returns
    // the existing record. It must never save/upsert or overwrite on retry.
    const row=await children.insertOwnedOnce(proposed);
    if(!row||row.childId!==childId||row.parentId!==parentId)throw new Error("INVALID_CHILD_SCOPE");
    if(row.name!==fields.name||row.birthYear!==fields.birthYear)return {ok:false,error:"REQUEST_CONFLICT"};
    return {ok:true,child:view(row)};
  }
  async function update(context,childId,input) {
    const parentId=await authorize(context);
    if(!parentId)return denied();
    if(!validId(childId))return missing();
    if(!exact(input,["name","birthYear"]))return invalid();
    const fields=profileFields(input);
    if(!fields)return invalid();
    if(!await hasConsent(parentId))return {ok:false,error:"PRIVACY_CONSENT_REQUIRED"};
    // Adapter must perform a conditional partial update matching both childId and parentId,
    // and must never modify ownership, membership, status or educational progress.
    const row=await children.patchOwnedFields(parentId,childId,fields);
    if(!row||row.parentId!==parentId||row.childId!==childId)return missing();
    return {ok:true,child:view(row)};
  }
  return {list,get,create,update};
}
