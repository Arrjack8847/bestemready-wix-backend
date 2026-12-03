import {validPreviewEmail} from "./parent-auth/secure-auth-transport.js";
// P1 is only email syntax submission. No parent identity, consent, OTP or CMS record is created.
export function validateParentEmailSubmission(input){
 const valid=input&&typeof input==="object"&&!Array.isArray(input)&&Object.keys(input).length===2&&input.action==="parent-email-submit"&&Object.hasOwn(input,"email")&&typeof input.email==="string"&&input.email.length<=254&&validPreviewEmail(input.email.trim().toLowerCase());
 return valid?{http:200,body:{ok:true,status:"PARENT_EMAIL_ACCEPTED"}}:{http:400,body:{ok:false,status:"INVALID_INPUT"}};
}
