// Policy-gated rewards projections; no live publication or award issuance.
// Approved policy must explicitly supply scoring, repeat scope, ranking and certificate rules.
const token=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const fail=code=>({ok:false,code});
export function rewardPlan({policy,event,existing=[]}){
 if(policy?.status!=="approved"||!token(policy.version)||typeof policy.evaluate!=="function")return fail("POLICY_PENDING");
 if(!event||event.verified!==true||!token(event.studentId)||!token(event.id)||!token(event.activityId)||!["learning","building","quiz","final-build","level"].includes(event.kind)||!Number.isInteger(event.level)||event.level<1||event.level>6)return fail("INVALID_INPUT");
 const rule=policy.evaluate(Object.freeze({...event}));
 if(!rule||!token(rule.awardKey)||!token(rule.repeatScope)||!Number.isSafeInteger(rule.points)||rule.points<0)return fail("POLICY_PENDING");
 const key=JSON.stringify([event.studentId,rule.awardKey,rule.repeatScope]);
 if(existing.some(x=>x.key===key||x.studentId===event.studentId&&x.sourceId===event.id&&x.awardKey===rule.awardKey))return {ok:true,duplicate:true};
 return {ok:true,duplicate:false,event:{key,sourceId:event.id,studentId:event.studentId,level:event.level,awardKey:rule.awardKey,policyVersion:policy.version,points:rule.points}};
}
// Only approved privacy, cutoff, tie and scoring policy may publish a ranking.
export function rankingProjection({policy,rows,scope,period,publicRank}){
 if(policy?.status!=="approved"||policy.publicationApproved!==true||typeof policy.rank!=="function"||typeof publicRank!=="function")return fail("POLICY_PENDING");
 if(!["monthly","all-time"].includes(period?.kind)||period.kind==="monthly"&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(period.month)||!(scope==="overall"||Number.isInteger(scope)&&scope>=1&&scope<=6)||!Array.isArray(rows))return fail("INVALID_INPUT");
 try{const ranked=policy.rank({rows,scope,period});if(!Array.isArray(ranked))return fail("UNAVAILABLE");return {ok:true,rows:ranked.map(publicRank)};}catch{return fail("UNAVAILABLE");}
}
// Certificates/badges/top-three awards require explicit criteria and immutable unique keys.
export function credentialPlan({policy,achievement,existing=[]}){
 if(policy?.status!=="approved"||!token(policy.version)||typeof policy.credential!=="function")return fail("POLICY_PENDING");
 if(achievement?.verified!==true||!token(achievement.studentId)||!token(achievement.id))return fail("INVALID_INPUT");
 const c=policy.credential(Object.freeze({...achievement}));
 if(!c||!["badge","certificate"].includes(c.kind)||!token(c.awardKey)||!token(c.eligibilityScope))return fail("POLICY_PENDING");
 const key=JSON.stringify([achievement.studentId,c.kind,c.awardKey,c.eligibilityScope]);
 if(existing.some(x=>x.key===key))return {ok:true,duplicate:true};
 return {ok:true,duplicate:false,credential:{key,studentId:achievement.studentId,kind:c.kind,awardKey:c.awardKey,policyVersion:policy.version,sourceId:achievement.id}};
}
