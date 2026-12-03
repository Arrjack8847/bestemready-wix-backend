// Master V2 boundary: pure validation, not authentication or a provider adapter.
export const CONTRACT_VERSION = 'v2.1';
export const POLICY = Object.freeze({currency:'MYR',membershipMinor:36000,timezone:'Asia/Kuala_Lumpur',openHours:Object.freeze([10,11,13,14,15,16,17,19,20,21]),weekdays:Object.freeze([1,2,3,4,5]),capacityPerActivity:5,advanceDays:3,cancellationMs:7200000,lateGraceMs:600000,waitlistMs:1800000,learningMs:3600000,quizCount:5,quizPassCount:4,finalBuildMs:900000});
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=500;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const exact=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export const isVersion=token;
export const isCommand=x=>exact(x,['requestId','expectedVersion','input'])&&token(x.requestId)&&token(x.expectedVersion)&&plain(x.input);
export function principalScope(principal,role){
 if(!plain(principal)||principal.role!==role||!token(principal.version))return null;
 const field=role==='student'?'studentId':role==='admin'?'actorId':role==='parent'?'parentId':null;
 return field&&token(principal[field])?{role,[field]:principal[field],version:principal.version}:null;
}
export function learningBoundary({principal,membership,grant,deviceId,now}={}){
 const p=principalScope(principal,'student');
 if(!p||!stamp(now)||!token(deviceId))return 'unavailable';
 if(membership?.studentId!==p.studentId||!token(membership.id)||membership.status!=='active'||!stamp(membership.startAt)||!stamp(membership.endAtExclusive)||now<membership.startAt||now>=membership.endAtExclusive)return 'membership-required';
 if(!grant)return 'check-in-required';
 if(grant.studentId!==p.studentId||grant.membershipPeriodId!==membership.id||!token(grant.id)||!token(grant.version))return 'unavailable';
 if(grant.state==='revoked'||grant.state==='expired')return 'expired';
 if(grant.state!=='active'&&grant.state!=='authorized')return 'unavailable';
 if(grant.startsAt===null||grant.endsAt===null)return 'policy-pending';
 if(!stamp(grant.startsAt)||!stamp(grant.endsAt)||grant.endsAt<=grant.startsAt)return 'unavailable';
 if(now>=grant.endsAt)return 'expired';
 if(grant.deviceId!==deviceId)return 'other-device';
 if(now<grant.startsAt)return 'unavailable';
 return grant.state==='active'?'active':'authorized';
}
// Public rankings cannot leak underlying student identity or private fields.
export function publicRank(row){
 if(!plain(row)||!text(row.nickname)||!Number.isSafeInteger(row.rank)||row.rank<1||!Number.isSafeInteger(row.points)||row.points<0)throw Error('INVALID_RANK');
 return {nickname:row.nickname,rank:row.rank,points:row.points};
}
// Unknown results are not conflicts and must not be blindly retried.
export function mutationDisposition(result){
 if(result?.status==='committed'&&token(result.version)&&token(result.auditRef))return 'committed';
 if(result?.status==='conflict')return 'conflict';
 return 'reconcile';
}
