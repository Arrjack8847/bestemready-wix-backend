import {test} from "node:test";
import assert from "node:assert/strict";
import {validateCombinedRegistration,REGISTRATION_TERMS_VERSION} from "../src/backend/m1/combined-registration-validation.js";
import {NOTICE_VERSION} from "../src/backend/m1/parent-auth/family-preview.js";
const now=Date.parse("2026-12-03T18:00:00Z");
const valid={name:" Test  Student ",birthDate:"2016-02-29",guardianConsent:true,noticeVersion:NOTICE_VERSION,termsVersion:REGISTRATION_TERMS_VERSION};
const check=(patch={},clock=now)=>validateCombinedRegistration({...valid,...patch},clock);
test("REG2.1 normalizes a fictional student name, preserves full birthday and uses server-owned RM360 membership",()=>{
 assert.deepEqual(check(),{ok:true,registration:{name:"Test Student",birthDate:"2016-02-29",guardianConsent:true,noticeVersion:NOTICE_VERSION,termsVersion:REGISTRATION_TERMS_VERSION,consentedAt:now,amountMinor:36000,currency:"MYR",membership:"robotics-monthly",environment:"sandbox-qa"}});
 for(const name of ["Aye Chan","李 小明","နမူနာ ကျောင်းသား","Anne-Marie O’Neil"])assert.equal(check({name}).ok,true);
});
test("REG2.1 rejects missing, overlong, HTML and control-character names",()=>{
 for(const name of [null,"","   ","123","<script>","Test\nStudent","A".repeat(49)])assert.equal(check({name}).status,"INVALID_STUDENT_NAME");
});
test("REG2.1 validates real dates and Malaysia calendar boundaries",()=>{
 for(const birthDate of ["2015-02-29","2016-02-30","2016-04-31","2016-13-01","2016-2-01","1899-12-31","2026-12-05","2016-01-01T00:00:00Z",null])assert.equal(check({birthDate}).status,"INVALID_BIRTH_DATE");
 assert.equal(check({birthDate:"2026-12-04"}).ok,true);
 assert.equal(check({birthDate:"2026-12-04"},Date.parse("2026-12-03T15:59:59Z")).status,"INVALID_BIRTH_DATE");
 assert.equal(check({},NaN).status,"INVALID_CLOCK");
});
test("REG2.1 requires explicit guardian consent, current notice and membership terms",()=>{
 for(const guardianConsent of [false,"true",1,null])assert.equal(check({guardianConsent}).status,"CONSENT_REQUIRED");
 assert.equal(check({noticeVersion:"wrong"}).status,"CONSENT_REQUIRED");
 assert.equal(check({termsVersion:"wrong"}).status,"INVALID_MEMBERSHIP_TERMS");
 const {guardianConsent,...missing}=valid;
 assert.equal(validateCombinedRegistration(missing,now).ok,false);
});
test("REG2.1 rejects caller-controlled amount, currency, payment authority and student ID",()=>{
 for(const patch of [{amountMinor:1},{currency:"USD"},{paymentStatus:"paid"},{studentId:"foreign"},{consentedAt:now},{environment:"production"}])assert.equal(check(patch).status,"INVALID_INPUT");
});
