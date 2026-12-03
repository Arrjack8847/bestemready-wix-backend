// A verified parent identity alone does not authorize a different registration attempt.
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
export function checkoutConsentMatches(principal,attempt){
 return principal?.role==='parent'&&['parentId','version','attemptId','studentId','consentVersion'].every(k=>token(principal[k]))&&!!attempt&&principal.parentId===attempt.parentId&&principal.attemptId===attempt.id&&principal.studentId===attempt.studentId&&principal.consentVersion===attempt.consentVersion;
}
