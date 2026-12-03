// N6: private student notification centre. Source events remain owned by existing Wix services.
import {createHash,randomBytes} from "node:crypto";
import {readBookingHistory} from "./booking/booking-notices.js";
import {readMembershipHistory} from "./membership-status.js";
import {snapshot} from "./performance-analytics.js";
import {projectAcademicNotices} from "./academic-notices.js";
const C="SandboxBillingState",SCOPE="n6-student-notification-state-v1",DAY=86400000,MAX_READ=2000,LIMIT=100;
const exact=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex"),id=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const actorOK=a=>a?.environment==="private-preview"&&/^qa-j2-[a-f0-9]{64}$/.test(a.studentId??"")&&/^s1-[a-f0-9]{64}$/.test(a.accountId??"")&&typeof a.accountVersion==="string";
const optional=k=>k==="academic"||k==="reminder",prefs=x=>exact(x,["academic","reminder"])&&typeof x.academic==="boolean"&&typeof x.reminder==="boolean";
const fail=status=>({ok:false,status});
export function projectNotificationItems(booking,history,academic,now){
 const items=[];
 const add=(category,kind,key,at,{subject=null,targetAt=null,amountMinor=0,xp=0}={})=>{
  if(!Number.isSafeInteger(at)||at<=0||at>now)throw Error("INVALID_NOTICE_TIME");
  items.push({id:hash([SCOPE,category,kind,key]),category,kind,at,subject,targetAt,amountMinor,xp});
 };
 for(const n of booking.notices)if(["booking-confirmed","booking-rescheduled","booking-cancelled","waitlist-accepted"].includes(n.kind))add("booking",n.kind,n.id,n.at,{targetAt:n.startAt});
 // N1 active confirmations can be older than the bounded history page.
 for(const n of booking.confirmations??[])if(!items.some(x=>x.id===hash([SCOPE,"booking",n.kind,n.id])))add("booking",n.kind,n.id,n.at,{targetAt:n.startAt});
 for(const n of booking.reminders??[])if(n.startAt>now&&n.startAt-now<=DAY)add("reminder","session-upcoming",n.id,n.eligibleAt,{targetAt:n.startAt});
 const m=history.membership;
 if(m.status!=="not_enrolled"){
  const remaining=m.expiresAt-now;
  if(remaining<=7*DAY){
   const kind=remaining<=0?"membership-expired":remaining<=DAY?"membership-urgent":"membership-expiring";
   const at=Math.max(m.activatedAt,m.expiresAt-(remaining<=0?0:remaining<=DAY?DAY:7*DAY));
   add("membership",kind,m.expiresAt,at,{targetAt:m.expiresAt});
  }
 }
 for(const e of history.entries)add("payment",e.kind==="initial"?"payment-initial":"payment-renewal",e.startsAt,e.recordedAt,{targetAt:e.expiresAt,amountMinor:e.amountMinor});
 for(const n of academic.items)add("academic",n.kind,n.id,n.at,{subject:n.badgeId??(n.level!==null?String(n.level):n.projectId),xp:n.xp});
 if(new Set(items.map(x=>x.id)).size!==items.length)throw Error("DUPLICATE_NOTICE");
 return items.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
}
function decode(row,a){
 const blank={scope:SCOPE,studentId:a.studentId,accountId:a.accountId,preferences:{academic:true,reminder:true},readIds:[]};
 if(row==null)return {version:null,state:blank};
 if(row.environment!=="sandbox-qa"||!/^[a-f0-9]{32}$/.test(row.stateVersion??"")||typeof row.stateJson!=="string"||row.stateJson.length>150000)throw Error("INVALID_NOTICE_STATE");
 const s=JSON.parse(row.stateJson);
 if(!exact(s,["scope","studentId","accountId","preferences","readIds"])||s.scope!==SCOPE||s.studentId!==a.studentId||s.accountId!==a.accountId||!prefs(s.preferences)||!Array.isArray(s.readIds)||s.readIds.length>MAX_READ||!s.readIds.every(id)||new Set(s.readIds).size!==s.readIds.length)throw Error("INVALID_NOTICE_STATE");
 return {version:row.stateVersion,state:s};
}
const key=a=>"n6-notice-"+hash([a.accountId,a.studentId]);
const read=async(db,a)=>decode(await db.get(C,key(a)),a);
async function save(db,a,prior,state){
 const row={environment:"sandbox-qa",stateVersion:randomBytes(16).toString("hex"),stateJson:JSON.stringify(state)};decode(row,a);
 const won=prior.version===null?await db.insert(C,key(a),row):await db.replaceIfVersion(C,key(a),prior.version,row);
 if(won!==true)return false;
 const fresh=await read(db,a);if(fresh.version!==row.stateVersion||JSON.stringify(fresh.state)!==JSON.stringify(state))throw Error("NOTICE_WRITE_UNCONFIRMED");return true;
}
function feed(items,state,now){
 const filtered=items.filter(n=>!optional(n.category)||state.preferences[n.category]),readIds=new Set(state.readIds),visible=filtered.slice(0,LIMIT).map(n=>({...n,read:readIds.has(n.id)}));
 return {policy:"student-notification-centre-v1",observedAt:now,preferences:state.preferences,total:filtered.length,unread:visible.filter(n=>!n.read).length,items:visible};
}
export async function studentNotificationCentre({input,db,clock,resolveAccount,membershipCryptoFor,loadSources}){
 const action=input?.action,view=action==="nickname-notification-centre",mark=action==="nickname-notification-read",all=action==="nickname-notification-read-all",pref=action==="nickname-notification-preference";
 if(!(view||mark||all||pref)||!(mark?exact(input,["action","id"])&&id(input.id):pref?exact(input,["action","category","enabled"])&&optional(input.category)&&typeof input.enabled==="boolean":exact(input,["action"])))return fail("INVALID_INPUT");
 try{
  const a=await resolveAccount();if(!actorOK(a))return fail("STUDENT_AUTH_REQUIRED");
  const still=async()=>JSON.stringify(a)===JSON.stringify(await resolveAccount());
  const args={db,clock,studentId:a.studentId,accountId:a.accountId};
  for(let i=0;i<4;i++){
   const prior=await read(db,a);
   const sources=loadSources?await loadSources(args):await Promise.all([readBookingHistory(args),readMembershipHistory({...args,crypto:await membershipCryptoFor()}),snapshot(db,a.studentId,clock,projectAcademicNotices)]);
   if(!sources[2])return fail("NOTICES_CHANGED");
   const now=clock.now(),items=projectNotificationItems(...sources,now),visible=feed(items,prior.state,now);
   if(!await still())return fail("STUDENT_AUTH_REQUIRED");
   if(view){if((await read(db,a)).version!==prior.version)continue;return {ok:true,status:"STUDENT_NOTIFICATION_CENTRE",centre:visible};}
   const state=structuredClone(prior.state);
   if(pref)state.preferences[input.category]=input.enabled;
   else {
    if(mark&&!visible.items.some(n=>n.id===input.id))return fail("NOTICE_NOT_AVAILABLE");
    state.readIds=[...new Set([...state.readIds,...(mark?[input.id]:visible.items.map(n=>n.id))])];
    if(state.readIds.length>MAX_READ)return fail("NOTICE_READ_LIMIT");
   }
   if(JSON.stringify(state)!==JSON.stringify(prior.state)){if(!await still())return fail("STUDENT_AUTH_REQUIRED");if(!await save(db,a,prior,state))continue;}
   else if((await read(db,a)).version!==prior.version)continue;
   if(!await still())return fail("STUDENT_AUTH_REQUIRED");
   return {ok:true,status:"STUDENT_NOTIFICATION_CENTRE",centre:feed(items,state,now)};
  }
  return fail("NOTICES_CHANGED");
 }catch{return fail("NOTICES_UNAVAILABLE");}
}
