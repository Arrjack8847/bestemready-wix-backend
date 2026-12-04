// REG 2.1: server-owned validation for combined private QA registration.
import {NOTICE_VERSION} from "./parent-auth/family-preview.js";
export const REGISTRATION_TERMS_VERSION="preview-initial-membership-v1";
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function validateCombinedRegistration(input,now){
 const invalid=status=>({ok:false,status});
 if(!exact(input,["name","birthDate","guardianConsent","noticeVersion","termsVersion"]))return invalid("INVALID_INPUT");
 if(input.guardianConsent!==true||input.noticeVersion!==NOTICE_VERSION)return invalid("CONSENT_REQUIRED");
 if(input.termsVersion!==REGISTRATION_TERMS_VERSION)return invalid("INVALID_MEMBERSHIP_TERMS");
 if(typeof input.name!=="string"||input.name.length>256)return invalid("INVALID_STUDENT_NAME");
 const name=input.name.trim().replace(/ +/g," ");
 if(name.length>48||!(/^[\p{L}\p{M} .'’ -]+$/u.test(name)&&/\p{L}/u.test(name)||/^(Test|Sample|Demo)(?: [A-Za-z0-9 -]{1,40})?$/.test(name)))return invalid("INVALID_STUDENT_NAME");
 const birthDate=input.birthDate;
 if(typeof birthDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)||birthDate<"1900-01-01")return invalid("INVALID_BIRTH_DATE");
 const date=new Date(birthDate+"T00:00:00Z");
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==birthDate)return invalid("INVALID_BIRTH_DATE");
 if(!Number.isSafeInteger(now)||now<0||!Number.isFinite(new Date(now+28800000).getTime()))return invalid("INVALID_CLOCK");
 const today=new Date(now+28800000).toISOString().slice(0,10);
 if(birthDate>today)return invalid("INVALID_BIRTH_DATE");
 return {ok:true,registration:{name,birthDate,guardianConsent:true,noticeVersion:NOTICE_VERSION,termsVersion:REGISTRATION_TERMS_VERSION,consentedAt:now,amountMinor:36000,currency:"MYR",membership:"robotics-monthly",environment:"sandbox-qa"}};
}
