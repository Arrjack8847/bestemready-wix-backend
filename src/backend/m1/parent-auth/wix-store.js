// J2 private server-only Wix REST adapter, scoped to the development site.
// Not mounted to a browser endpoint; requires a least-privileged Wix API key.
// Conditional update semantics were checked with a temporary Wix QA record.
const SITE="09d613aa-3a95-42ff-9ee3-2aa0c706c447";
const ROOT="https://www.wixapis.com/wix-data/v2/items";
const allowed=new Set(["AuthenticationChallenges","Parents","AuthSessions","PrivacyConsents","Children","StudentAuthCredentials","StudentAuthSessions","StudentAuthRateLimits","StudentRegistrationRequests","SandboxBillingState","M1StudentProgress","M1StudentAccounts","M1StudentSessions","M1QuizAttempts","NizarSchedulingPreview"]);
export function createWixStore(env,request=fetch){
  if(env.VERCEL_ENV==="production"||env.VERCEL_TARGET_ENV==="production"||env.WIX_DEV_SITE_ID!==SITE||!env.WIX_DEV_DATA_API_KEY?.trim())throw Error("DEV_DATABASE_NOT_CONFIGURED");
  const validate=(collection,id)=>{
    if(collection==="NizarSchedulingPreview"&&id!=="combined-scheduling-preview-v1")throw Error("INVALID_SCHEDULE_ID");
    if(collection==="M1QuizAttempts"&&!/^s8-[a-f0-9]{64}$/.test(id))throw Error("INVALID_QUIZ_ATTEMPT_ID");
    if(collection==="M1StudentSessions"&&!/^[a-f0-9]{64}$/.test(id))throw Error("INVALID_SESSION_ID");
    if(collection==="M1StudentAccounts"&&!/^s1-[a-f0-9]{64}$/.test(id))throw Error("INVALID_ACCOUNT_ID");
    if(collection==="M1StudentProgress"&&!/^m1-qa-j2-[a-f0-9]{64}-(robot|drone)$/.test(id))throw Error("INVALID_PROGRESS_ID");
    if(!allowed.has(collection)||typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw Error("INVALID_RECORD_ID");
  };
  async function call(url,method,body){
    const r=await request(url,{method,headers:{Authorization:env.WIX_DEV_DATA_API_KEY,"wix-site-id":SITE,"Content-Type":"application/json",Accept:"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!r.ok)return {ok:false,status:r.status}; // no raw error bodies or credentials
    return {ok:true,payload:await r.json()};
  }
  function validateResponse(r,collection,id){
    const row=r.payload?.dataItem;
    if(row?.id!==id||row?.dataCollectionId!==collection||!row.data||typeof row.data!=="object")throw Error("INVALID_WIX_RESPONSE");
    return row.data;
  }
  async function get(collection,id){
    validate(collection,id);
    const r=await call(ROOT+"/"+encodeURIComponent(id)+"?dataCollectionId="+encodeURIComponent(collection)+"&consistentRead=true","GET");
    if(r.status===404)return null;
    if(!r.ok)throw Error("WIX_READ_FAILED");
    return validateResponse(r,collection,id);
  }
  async function insert(collection,id,data){
    validate(collection,id);
    const r=await call(ROOT,"POST",{dataCollectionId:collection,dataItem:{id,data}});
    if(!r.ok){if(r.status===409)return false;throw Error("WIX_INSERT_UNCONFIRMED");}
    validateResponse(r,collection,id);
    return true;
  }
  async function replaceIfVersion(collection,id,expectedVersion,data){
    validate(collection,id);
    if(typeof expectedVersion!=="string"||!expectedVersion||typeof data.stateVersion!=="string"||data.stateVersion===expectedVersion)throw Error("INVALID_VERSION");
    const r=await call(ROOT+"/"+encodeURIComponent(id),"PUT",{dataCollectionId:collection,dataItem:{data},condition:{filter:{stateVersion:{$eq:expectedVersion}}}});
    // Wix returns 428 WDE0193 for an unmet update condition (verified on the QA collection).
    if(!r.ok){if(r.status===409||r.status===412||r.status===428)return false;throw Error("WIX_UPDATE_UNCONFIRMED");}
    const row=validateResponse(r,collection,id);
    if(row.stateVersion!==data.stateVersion)throw Error("WIX_UPDATE_UNCONFIRMED");
    return true;
  }
  const date=x=>x==null?null:{$date:new Date(x).toISOString()};
  function epoch(x){
    if(x==null)return null;
    const t=Date.parse(typeof x==="string"?x:x.$date);
    if(!Number.isFinite(t))throw Error("INVALID_WIX_TIMESTAMP");
    return t;
  }
  const dateFields=["expiresAt","lockedUntil","consumedAt","lastRequestedAt"];
  const serialize=record=>{const row={...record};for(const k of dateFields)row[k]=date(row[k]);return row;};
  const deserialize=record=>{const row={...record};for(const k of dateFields)row[k]=epoch(row[k]);return row;};
  async function listFixtureChildren(parentId){
    validate("Parents",parentId);
    if(!/^qa-j2-[a-f0-9]{64}$/.test(parentId))throw Error("FIXTURE_ONLY");
    const r=await call(ROOT+"/query","POST",{dataCollectionId:"Children",query:{filter:{parentId,accountStatus:"preview-test"},paging:{limit:50}},consistentRead:true,returnTotalCount:true});
    const rows=r.payload?.dataItems,meta=r.payload?.pagingMetadata;
    if(!r.ok||!Array.isArray(rows)||!Number.isInteger(meta?.total)||meta.total!==rows.length||rows.length>50)throw Error("CHILD_LIST_UNCONFIRMED");
    return rows.map(row=>{if(row.dataCollectionId!=="Children"||row.id!==row.data?.childId)throw Error("INVALID_WIX_RESPONSE");return row.data;});
  }
  // Bounded, internal reconciliation query; never returns raw webhook payloads or browser-selected events.
  // Limit global charge candidates to receipt times after the student's checkout reservation.
  // If the window is too busy or incomplete, fail closed and require a dedicated worker.
  // A1 fixed-purpose count: never return account rows, hashes or identifiers.
  async function countPreviewStudents(){
    const r=await call(ROOT+"/query","POST",{dataCollectionId:"M1StudentAccounts",query:{filter:{accountStatus:"preview-test"},paging:{limit:1},fields:["accountStatus"]},consistentRead:true,returnTotalCount:true});
    const rows=r.payload?.dataItems,total=r.payload?.pagingMetadata?.total;
    if(!r.ok||!Number.isSafeInteger(total)||total<0||!Array.isArray(rows)||rows.length!==Math.min(total,1)||rows.some(x=>x.dataCollectionId!=="M1StudentAccounts"||!/^s1-[a-f0-9]{64}$/.test(x.id??"")||x.data?.accountStatus!=="preview-test"))throw Error("STUDENT_COUNT_UNCONFIRMED");
    return total;
  }
  async function listPreviewStudents(page){
    if(!Number.isInteger(page)||page<1||page>1000)throw Error("INVALID_PAGE");
    const offset=(page-1)*10;
    const r=await call(ROOT+"/query","POST",{dataCollectionId:"M1StudentAccounts",query:{filter:{accountStatus:"preview-test"},sort:[{fieldName:"nicknameKey",order:"ASC"}],paging:{limit:10,offset},fields:["studentId","nickname","nicknameKey","registeredAt","stateVersion","accountStatus"]},consistentRead:true,returnTotalCount:true});
    const rows=r.payload?.dataItems,total=r.payload?.pagingMetadata?.total;
    if(!r.ok||!Number.isSafeInteger(total)||total<0||!Array.isArray(rows)||rows.length!==Math.min(10,Math.max(0,total-offset))||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error("DIRECTORY_UNCONFIRMED");
    return {total,items:rows.map(x=>{if(x.dataCollectionId!=="M1StudentAccounts"||!/^s1-[a-f0-9]{64}$/.test(x.id??"")||x.data?.accountStatus!=="preview-test")throw Error("INVALID_ACCOUNT");return {accountId:x.id,studentId:x.data.studentId,nickname:x.data.nickname,nicknameKey:x.data.nicknameKey,registeredAt:x.data.registeredAt,stateVersion:x.data.stateVersion,accountStatus:x.data.accountStatus};})};
  }
  async function listPreviewPaymentParents(page){
    if(!Number.isInteger(page)||page<1||page>1000)throw Error("INVALID_PAGE");
    const offset=(page-1)*10,r=await call(ROOT+"/query","POST",{dataCollectionId:"Parents",query:{filter:{accountStatus:"preview-test",emailVerified:true},sort:[{fieldName:"parentId",order:"ASC"}],paging:{limit:10,offset},fields:["parentId","accountStatus","emailVerified","email"]},consistentRead:true,returnTotalCount:true});
    const rows=r.payload?.dataItems,total=r.payload?.pagingMetadata?.total;
    if(!r.ok||!Number.isSafeInteger(total)||total<0||!Array.isArray(rows)||rows.length!==Math.min(10,Math.max(0,total-offset))||new Set(rows.map(x=>x.id)).size!==rows.length||rows.some(x=>x.dataCollectionId!=="Parents"||!/^qa-j2-[a-f0-9]{64}$/.test(x.id??"")||x.data?.parentId!==x.id||x.data?.accountStatus!=="preview-test"||x.data?.emailVerified!==true||x.data?.email!==x.id+"@example.invalid"))throw Error("PAYMENT_PARENT_DIRECTORY_UNCONFIRMED");
    return {total,items:rows.map(x=>x.id)};
  }
  return {
    get,insert,replaceIfVersion,listFixtureChildren,countPreviewStudents,listPreviewStudents,listPreviewPaymentParents,
    challengeStore:{
      async readStrong(key){
        const row=await get("AuthenticationChallenges",key);
        if(!row)return null;
        if(row.identityKey!==key||typeof row.stateVersion!=="string"||!Number.isSafeInteger(row.failedAttempts))throw Error("INVALID_CHALLENGE");
        return deserialize(row);
      },
      async compareAndSet(key,expected,next){
        if(next.identityKey!==key)throw Error("INVALID_CHALLENGE");
        return expected===null?insert("AuthenticationChallenges",key,serialize(next)):replaceIfVersion("AuthenticationChallenges",key,expected,serialize(next));
      }
    }
  };
}
