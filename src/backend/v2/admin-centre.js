// Pure mapping/projection helpers for the existing master dispatcher; no new route or authority.
import {POLICY,membershipStatus} from './booking-fixture.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const failure=code=>({ok:false,code});
const operations=['admin/attendance/confirm','admin/grant/adjust','admin/grant/revoke','admin/final-build/decide'];
export function mapAdminAction(cmd){
 if(!exact(cmd,['requestId','expectedVersion','input'])||!token(cmd.requestId)||!token(cmd.expectedVersion))return failure('INVALID_INPUT');
 const i=cmd.input,adjust=['extend','shorten'].includes(i?.action);
 if(!exact(i,['action','targetId','reason',...(adjust?['minutes']:[])])||!token(i.targetId)||typeof i.reason!=='string'||!i.reason.trim()||i.reason.length>500)return failure('INVALID_INPUT');
 if(adjust&&(!Number.isSafeInteger(i.minutes)||i.minutes<=0||!Number.isSafeInteger(i.minutes*60000)))return failure('INVALID_INPUT');
 const reason=i.reason.trim(),base={requestId:cmd.requestId,expectedVersion:cmd.expectedVersion};let operation,input;
 switch(i.action){
  case 'checkIn':operation=operations[0];input={bookingId:i.targetId,reason};break;
  case 'extend':case 'shorten':operation=operations[1];input={grantId:i.targetId,minutes:i.action==='shorten'?-i.minutes:i.minutes,reason};break;
  case 'terminate':operation=operations[2];input={grantId:i.targetId,reason};break;
  case 'pass':case 'fail':operation=operations[3];input={attemptId:i.targetId,decision:i.action,reason};break;
  default:return failure('POLICY_PENDING');
 }
 return {ok:true,operation,command:{...base,input}};
}
export function locateAdminReceiptOperation(state,actorId,requestId){
 if(!token(actorId)||!token(requestId))return null;
 const hits=(state.v2Receipts??[]).filter(r=>r.role==='admin'&&r.actorId===actorId&&r.requestId===requestId);
 return hits.length===1&&operations.includes(hits[0].op)?hits[0].op:null;
}
export function centreAdminProjection({state,principal,module,version,now,extensionConfigured=false}){
 if(principal?.role!=='admin'||!token(principal.actorId)||!token(principal.version)||!principal.permissions?.includes('centre:operate'))return failure('FORBIDDEN');
 if(!['bookings','sessions'].includes(module))return failure('POLICY_PENDING');
 if(!token(version)||!Number.isSafeInteger(now)||now<=0)return failure('UNAVAILABLE');
 const rows=[],ids=new Set(),periodFor=id=>{const p=state.periods.filter(p=>p.studentId===id&&membershipStatus(p,state.strikes,id,now)==='active');return p.length===1?p[0]:null;};
 const stamp=n=>Number.isSafeInteger(n)&&n>0&&n<=8640000000000000;
 const label=id=>{const hits=state.students.filter(s=>s.id===id);return hits.length===1&&typeof hits[0].displayNickname==='string'&&hits[0].displayNickname.trim()&&hits[0].displayNickname.length<=80?hits[0].displayNickname:null;};
 const source=module==='bookings'?state.bookings:state.grants;
 for(const row of source){
  const title=label(row.studentId);if(!title||!token(row.id)||ids.has(row.id))return failure('UNAVAILABLE');ids.add(row.id);
  let detail,status,allowedActions=[];
  const paid=periodFor(row.studentId),eligible=paid?.id===row.periodId;
  if(module==='bookings'){
   if(!['robotics','drone'].includes(row.activity)||!stamp(row.startAt)||!stamp(row.endAt)||row.endAt-row.startAt!==3600000||!['booked','attended','no-show','cancelled'].includes(row.status))return failure('UNAVAILABLE');
   detail=row.activity+' | '+new Date(row.startAt).toISOString();status=row.status;
   if(status==='booked'&&eligible&&row.startAt<=now&&now<=row.startAt+POLICY.graceMs&&!state.attendance.some(a=>a.bookingId===row.id)&&!state.grants.some(g=>g.studentId===row.studentId&&['authorized','active'].includes(g.state)&&(g.endsAt===null||now<g.endsAt)))allowedActions=['checkIn'];
  }else{
   if(!['authorized','active','expired','revoked'].includes(row.state)||!(row.endsAt===null||stamp(row.endsAt)))return failure('UNAVAILABLE');
   status=row.state==='active'&&stamp(row.endsAt)&&row.endsAt<=now?'expired':row.state;
   detail=row.endsAt===null?'Timer not started':'Ends '+new Date(row.endsAt).toISOString();
   if(['active','authorized'].includes(status))allowedActions=['terminate'];
   if(status==='active'&&eligible&&stamp(row.endsAt)&&row.endsAt>now){if(row.endsAt-now>60000)allowedActions.unshift('shorten');if(extensionConfigured&&row.endsAt<paid.endAtExclusive)allowedActions.unshift('extend');}
  }
  rows.push({id:row.id,version,title,detail,status,allowedActions});if(rows.length>100)return failure('UNAVAILABLE');
 }
 return {ok:true,value:{actorLabel:'Centre operator',readable:[module],rows,cursor:null},version};
}
