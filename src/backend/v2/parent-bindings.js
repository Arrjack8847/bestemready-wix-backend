// Master-owned local composition: one store, existing OTP engine and parent consent authority.
import {createPreviewOtp,createPreviewSessionAccess} from './preview-otp.js';
import {createParentConsentAuthority} from './parent-consent.js';
import {createParentV2Http} from './parent-http.js';
import {createRegistrationService,createRegistrationHttp} from './registration-http.js';
export function createLocalParentBindings({scope,store,crypto,clock=Date.now,selectApprovedConsent,selectRecipient,reserveEmail,mailerFor,authorizeRecoveryView,resolveRecoverySnapshot,resolveParentContext}){
 if(scope!=='isolated-local-test')throw Error('LOCAL_SCOPE_REQUIRED');
 const consent=createParentConsentAuthority({scope,store,crypto,clock,selectApprovedConsent});
 const accountType='student-email-proof-v2',otpClock={now:clock},sessionAccess=createPreviewSessionAccess({store:consent.otpStore,crypto,clock:otpClock,accountType});
 async function resolveOtp(request,email,action){
  if(typeof selectRecipient!=='function'||await selectRecipient(request,email,action)!==true)return null;
  // Mandatory budget and explicit mailer only for sending; verification never sends.
  if(action==='otp/request'&&(typeof reserveEmail!=='function'||typeof mailerFor!=='function'||await reserveEmail(request,email)!==true))return null;
  const mailer=action==='otp/request'?await mailerFor(email):null;
  if(action==='otp/request'&&typeof mailer?.sendParentCode!=='function')return null;
  return createPreviewOtp({store:consent.otpStore,crypto,clock:otpClock,recipient:email,accountType,mailer});
 }
 const createRegistrationHandler=({origin,accounts,effects,approveAction,isAllowedCheckoutUrl})=>createRegistrationHttp({scope,origin,clock,service:createRegistrationService({scope,store,clock,resolveProofSnapshot:consent.resolveProofSnapshot,accounts,effects,approveAction,isAllowedCheckoutUrl,requireFencedAuthorities:true})});
 const createHandler=({origin,accounts})=>createParentV2Http({scope,origin,clock,store,sessionAccess,consent,accounts,resolveOtp,authorizeRecoveryView,resolveParentContext});
 return {consent,sessionAccess,resolveOtp,resolveParentProof:consent.resolveParentProof,resolveParentProofSnapshot:consent.resolveProofSnapshot,resolveParentSnapshot:consent.resolveParentSnapshot,resolveRecoverySnapshot,createHandler,createRegistrationHandler};
}
