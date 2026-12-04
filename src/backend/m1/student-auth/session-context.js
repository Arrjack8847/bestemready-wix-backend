// J2 reusable server-side identity composition. No browser-trusted identities.
import {createPreviewOtp,createPreviewSessionAccess} from "../parent-auth/preview-otp.js";
import {createFamilyPreview} from "../parent-auth/family-preview.js";
import {createStudentIdentity} from "./identity.js";
import {createStudentRateLimit} from "./rate-limit.js";
const tokenValid=t=>typeof t==="string"&&/^[a-zA-Z0-9_-]{43}$/.test(t);
export function createStudentContext({db,auth,crypto,clock,emails,mailerFor,open=false}){
  const svc=(email,student)=>createPreviewOtp({store:db,crypto:auth,clock,recipient:email,accountType:student?(open?"student-email-proof-v2":"student-email-proof"):"parent-test",mailer:mailerFor(email)});
  const directPayer=createPreviewSessionAccess({store:db,crypto:auth,clock}),directProof=createPreviewSessionAccess({store:db,crypto:auth,clock,accountType:"student-email-proof-v2"});
  async function locate(token,student){
   if(!tokenValid(token))return null;
   if(open){const service=student?directProof:directPayer;const found=await service.resolveIdentity(token);return found?{service,parentId:"qa-j2-"+found.accountId}:null;}
   for(const email of emails){const service=svc(email,student);if(await service.resolveIdentity(token))return {email,service,parentId:"qa-j2-"+auth.identityDigest("parent-preview-session",email)};}
   return null;
  }
  // Open-email sessions use one strongly read, fully validated snapshot per authorization.
  // Separate authorization calls and proof consumption still perform fresh reads.
  async function loadRole(token,student){
   if(open){
    if(!tokenValid(token))return null;
    const service=student?directProof:directPayer;
    const snapshot=await service.resolveSessionSnapshot(token);
    return snapshot?{found:{service,parentId:"qa-j2-"+snapshot.row.accountId},row:snapshot.row}:null;
   }
   const found=await locate(token,student);
   if(!found)return null;
   return {found,row:await db.get("AuthSessions",auth.sessionDigest(token))};
  }
  async function payer(token){const loaded=await loadRole(token,false);if(!loaded)return null;const {found,row}=loaded;const created=Date.parse(typeof row?.createdAt==="string"?row.createdAt:row?.createdAt?.$date);if(row?.accountType!=="parent-test"||row.accountId!==found.parentId.slice(6)||row.sessionDigest!==auth.sessionDigest(token)||row.revokedAt!=null||!Number.isFinite(created)||created>clock.now()||clock.now()-created>600000)return null;return {role:"payer",parentId:found.parentId};}
  async function proof(token){const loaded=await loadRole(token,true);if(!loaded)return null;const {found,row}=loaded;const created=Date.parse(typeof row?.createdAt==="string"?row.createdAt:row?.createdAt?.$date);if(row?.accountType!==(open?"student-email-proof-v2":"student-email-proof")||row.accountId!==(open?found.parentId.slice(6):auth.identityDigest("student-proof/parent-preview-session",found.email))||row.sessionDigest!==auth.sessionDigest(token)||!Number.isFinite(created)||created>clock.now()||clock.now()-created>=300000||row.revokedAt!=null)return null;return {role:"student-email-proof",parentId:found.parentId,stateVersion:row.stateVersion};}
  async function consume(token,expected){const current=await proof(token);if(!current||current.parentId!==expected.parentId||current.stateVersion!==expected.stateVersion)return false;const digest=auth.sessionDigest(token),row=await db.get("AuthSessions",digest);if(!row||row.stateVersion!==expected.stateVersion||row.revokedAt!=null)return false;const next={sessionDigest:row.sessionDigest,accountId:row.accountId,accountType:row.accountType,createdAt:row.createdAt,expiresAt:row.expiresAt,revokedAt:{$date:new Date(clock.now()).toISOString()},stateVersion:auth.newVersion()};return await db.replaceIfVersion("AuthSessions",digest,row.stateVersion,next)===true;}
  const familyFor=(parentId)=>createFamilyPreview({db,crypto:auth,clock,resolveSession:async()=>({accountType:"parent-test",accountId:parentId.slice(6)})});
  const allowedParents=new Set(emails.map(email=>"qa-j2-"+auth.identityDigest("parent-preview-session",email)));
  async function owned(parentId,id){return (open?/^qa-j2-[a-f0-9]{64}$/.test(parentId):allowedParents.has(parentId))&&(await familyFor(parentId).handle("internal","family-child-get",{childId:id})).ok===true;}
  const rate=createStudentRateLimit({db,crypto,clock});
  const identity=createStudentIdentity({db,crypto,clock,resolvePayer:payer,resolveEmailProof:proof,consumeEmailProof:consume,getOwnedStudent:owned,
   reservePinAttempt:async(token,parentId)=>await rate.reserve("proof",token,5,300000)&&await rate.reserve("payer",parentId,10,900000)});

 return {identity,svc,locate,proof,payer,familyFor,rate};
}
