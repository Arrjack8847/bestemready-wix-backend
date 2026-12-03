// Canonical grant projection binding; reads the existing local authority, never grants access.
import {membershipStatus} from './booking-fixture.js';
const failure=code=>({ok:false,code});
const same=(a,b)=>a?.principal?.role==='student'&&b?.principal?.role==='student'&&a.principal.studentId===b.principal.studentId&&a.principal.version===b.principal.version&&a.deviceId===b.deviceId;
export function createGrantReader({store,auth,clock,projectGrant}){
 return async function readGrant(request){
  if(typeof projectGrant!=='function')return failure('UNAVAILABLE');
  const first=await store.read(),initial=auth.resolveSnapshot(request,first.state,clock());
  if(initial?.principal?.role!=='student')return failure('UNAUTHENTICATED');
  const snap=await store.read(),now=clock(),s=snap.state,ctx=auth.resolveSnapshot(request,s,now);
  if(!same(initial,ctx))return failure('UNAUTHENTICATED');
  if(first.version!==snap.version)return failure('CONFLICT');
  const id=ctx.principal.studentId,periods=s.periods.filter(p=>p.studentId===id&&membershipStatus(p,s.strikes,id,now)==='active');
  if(periods.length>1)return failure('CONFLICT');
  const paid=periods[0],membership=paid?{...paid,status:'active',version:snap.version}:null;
  const current=paid?s.grants.filter(g=>g.studentId===id&&g.periodId===paid.id&&['authorized','active'].includes(g.state)):[];
  const eligible=current.filter(g=>g.endsAt===null||now<g.endsAt);
  if(eligible.length>1)return failure('CONFLICT');
  // An expired grant may still be projected as expired, but never as a live authorization.
  const g=eligible[0]??(current.length===1?current[0]:null);
  if(g&&!s.attendance.some(a=>a.id===g.attendanceId&&a.studentId===id&&a.periodId===paid.id&&s.bookings.some(b=>b.id===a.bookingId&&b.studentId===id&&b.periodId===paid.id&&b.status==='attended')))return failure('FORBIDDEN');
  const grant=g?{id:g.id,studentId:id,membershipPeriodId:g.periodId,attendanceId:g.attendanceId,state:g.state,version:snap.version,authorizedAt:g.authorizedAt,startsAt:g.startsAt,endsAt:g.endsAt,deviceId:g.deviceBinding}:null;
  // The injected master projection is the sole DTO/policy implementation. Never invent a deadline or expose a device identifier.
  const value=projectGrant({principal:ctx.principal,deviceId:ctx.deviceId,now,membership,grant});
  return {ok:true,value,version:snap.version};
 };
}
