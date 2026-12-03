// Server-only first enrollment. No default catalog, client input, or completed progress.
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const empty=['progress','quizzes','builds','completedLevels','commands','audit'];
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function prepareAcademicEnrollment({state,studentId,now,initializeAcademic}){
 if(typeof initializeAcademic!=='function'||!token(studentId)||!Number.isSafeInteger(now)||now<=0)return null;
 const ledgers=state.learningLedgers??[],assignments=state.catalogAssignments??[];
 if(!Array.isArray(ledgers)||!Array.isArray(assignments)||ledgers.some(x=>x.studentId===studentId)||assignments.some(x=>x.studentId===studentId))return null;
 // Only the master-owned synchronous factory can select the assigned, approved catalog
 // and invoke Agent 5's empty ledger constructor. No user profile or payment data is passed.
 const generated=initializeAcademic({studentId,now});
 if(!exact(generated,['ledger','catalog'])||!exact(generated.ledger,['studentId','version',...empty])||generated.ledger.studentId!==studentId||!token(generated.ledger.version)||!empty.every(k=>Array.isArray(generated.ledger[k])&&generated.ledger[k].length===0))return null;
 const levels=generated.catalog?.levels;
 if(!Array.isArray(levels)||levels.length!==6||new Set(levels.map(x=>x.level)).size!==6)return null;
 for(let level=1;level<=6;level++){
  const c=levels.find(x=>x.level===level);
  if(!c||c.approved!==true||!token(c.version)||!Array.isArray(c.activities)||!c.activities.length||c.activities.some(a=>!token(a.id)||!['learning','building','quiz'].includes(a.mode))||new Set(c.activities.map(a=>a.id)).size!==c.activities.length||!['learning','building','quiz'].every(m=>c.activities.some(a=>a.mode===m)))return null;
 }
 try{return structuredClone({ledger:generated.ledger,assignment:{studentId,catalog:generated.catalog}});}catch{return null}
}
