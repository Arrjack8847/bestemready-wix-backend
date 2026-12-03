// Trusted server completion evidence, in the existing centre aggregate. No browser endpoint.
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fields=['id','studentId','level','activityId','mode','contentVersion','grantId','attendanceId','policyVersion','verified'];
export function prepareVerifiedActivity({request,selector,state,principal,grant,ledger,catalog,now,resolveEvidence}){
 if(typeof resolveEvidence!=='function'||!selector||Object.keys(selector).length!==1||!token(selector.evidenceId)||!grant||!ledger||!Number.isSafeInteger(now))return null;
 const id=principal?.studentId;
 if(principal?.role!=='student'||!token(id)||ledger.studentId!==id||grant.studentId!==id||grant.state!=='active'||!token(grant.id)||!token(grant.attendanceId))return null;
 const records=state.verifiedActivityEvidence??[];
 if(!Array.isArray(records))return null;
 const matches=records.filter(e=>e.id===selector.evidenceId);
 if(matches.length>1)return null;
 // Only an explicitly configured synchronous trusted verifier may issue evidence.
 // It must use immutable server observations or the supplied authority snapshot, never browser completion flags.
 const raw=matches[0]??resolveEvidence(request,selector.evidenceId,structuredClone({state,studentId:id,grantId:grant.id,attendanceId:grant.attendanceId,now}));
 if(!raw||typeof raw.then==='function'||Object.keys(raw).length!==fields.length||!fields.every(k=>Object.hasOwn(raw,k)))return null;
 const e=Object.fromEntries(fields.map(k=>[k,raw[k]]));
 if(e.id!==selector.evidenceId||e.studentId!==id||e.grantId!==grant.id||e.attendanceId!==grant.attendanceId||e.verified!==true||!token(e.policyVersion)||!token(e.activityId)||!token(e.contentVersion)||!['learning','building'].includes(e.mode)||!Number.isInteger(e.level)||e.level<1||e.level>6)return null;
 let current=1;while(current<6&&ledger.completedLevels?.some(x=>x.level===current))current++;
 const levels=(catalog?.levels??[]).filter(x=>x.level===current&&x.approved===true&&x.version===e.contentVersion);
 if(e.level!==current||levels.length!==1||levels[0].activities.filter(a=>a.id===e.activityId&&a.mode===e.mode).length!==1)return null;
 const previous=ledger.progress.filter(p=>p.level===e.level&&p.activityId===e.activityId&&p.contentVersion===e.contentVersion);
 if(previous.length>1||previous.some(p=>p.completed&&p.evidenceId!==e.id)||matches.length!==Number(previous.some(p=>p.completed&&p.evidenceId===e.id)))return null;
 const existing=matches.length===1;
 return {evidence:e,existing,accept(result){
  if(!result||result.result?.ok!==true)return false;
  if(existing)return !result.ledger;
  const next=result.ledger;
  if(!next||next.studentId!==id||!token(next.version)||next.version===ledger.version||result.result.value?.version!==next.version||!Array.isArray(next.progress)||!Array.isArray(next.audit))return false;
  const marked=next.progress.filter(p=>p.level===e.level&&p.activityId===e.activityId&&p.contentVersion===e.contentVersion&&p.mode===e.mode&&p.completed===true&&p.evidenceId===e.id&&p.completedAt===now);
  if(marked.length!==1||!equal(next.completedLevels,ledger.completedLevels)||!equal(next.quizzes,ledger.quizzes)||!equal(next.builds,ledger.builds)||!equal(next.commands,ledger.commands)||next.audit.length!==ledger.audit.length+1||!equal(next.audit.slice(0,-1),ledger.audit)||next.audit.at(-1)?.op!=='internal/verified-activity'||next.audit.at(-1)?.evidenceId!==e.id||next.audit.at(-1)?.at!==now)return false;
  const other=p=>!(p.level===e.level&&p.activityId===e.activityId&&p.contentVersion===e.contentVersion);
  return equal(next.progress.filter(other),ledger.progress.filter(other));
 }};
}
