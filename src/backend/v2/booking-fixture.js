// Agent 3 V2 isolated fixture rules; not wired to live routes or Wix. Legacy paths are preserved.
const HOUR=3600000, DAY=24*HOUR, MYT=8*HOUR;
const POLICY=Object.freeze({membershipMinor:36000,currency:'MYR',openHours:Object.freeze([10,11,13,14,15,16,17,19,20,21]),activities:Object.freeze(['robotics','drone']),capacity:5,advanceDays:3,cancelMs:2*HOUR,graceMs:10*60000,offerMs:30*60000});
function stamp(n){return Number.isSafeInteger(n)&&n>=0&&n<8640000000000000-10*DAY}

function dayOf(n){if(!stamp(n))throw Error("INVALID_TIME");return new Date(n+MYT).toISOString().slice(0,10)}

function dayStart(day){if(typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error("INVALID_DAY");const n=Date.parse(day+"T00:00:00+08:00");if(!stamp(n)||dayOf(n)!==day)throw Error("INVALID_DAY");return n}

function slotFor(day,hour,activity){const d=dayStart(day), weekday=new Date(d+MYT).getUTCDay();if(weekday===0||weekday===6||!POLICY.openHours.includes(hour)||!POLICY.activities.includes(activity))throw Error("INVALID_SLOT");return {day,activity,startAt:d+hour*HOUR,endAt:d+(hour+1)*HOUR,slotId:`${day}/${hour}/${activity}`}}

function bookingWindow(slot,now){return stamp(now)&&slot.startAt>now&&dayStart(slot.day)<=dayStart(dayOf(now))+POLICY.advanceDays*DAY}

function membershipStatus(period,strikes,studentId,now){if(!period||period.studentId!==studentId||period.status!=="paid"||!stamp(now)||!stamp(period.startAt)||!stamp(period.endAtExclusive)||period.startAt>=period.endAtExclusive)return "inactive";if(now>=period.endAtExclusive)return "expired";if(now<period.startAt)return "inactive";return strikes.filter(s=>s.periodId===period.id&&s.studentId===studentId&&!s.excusedBy).length>=2?"suspended":"active"}

function normalizeNickname(nickname){if(typeof nickname!=="string")throw Error("INVALID_NICKNAME");const n=nickname.normalize("NFKC").trim().toLowerCase();if(!n||n.length>80||/[\u0000-\u001f\u007f]/.test(n))throw Error("INVALID_NICKNAME");return n}

function copy(x){return JSON.parse(JSON.stringify(x))}

function failure(error){return {ok:false,error}}

function createFixtureStore(initial){let state=copy(initial),version=0;return {async read(){return {state:copy(state),version}},async compareAndSet(expected,next){if(expected!==version)return {status:"conflict"};state=copy(next);version++;return {status:"committed",version}}}}

function createBookingFixture({repository,resolvePrincipal,clock,newId}){
 // This factory is deliberately not a provider, HTTP route or production identity resolver.
 // Only server-side trusted fixture dependencies may be passed here.
 async function mutate(actor,key,action,input){
  if(typeof key!=="string"||!key||key.length>128)return failure("INVALID_REQUEST");
  const principal=await resolvePrincipal(actor);
  if(!principal||!["student","admin"].includes(principal.role)||typeof principal.id!=="string"||!principal.id)return failure("UNAUTHENTICATED");
  if((action==="create"||action==="cancel")&&principal.role!=="student")return failure("FORBIDDEN");
  if((action==="noShow"||action==="excuse")&&principal.role!=="admin")return failure("FORBIDDEN");
  // Fingerprint only accepted fields; client-supplied principal, clock and membership are ignored.
  const fingerprint=JSON.stringify([action,input]);
  for(let i=0;i<8;i++){
   let snapshot;try{snapshot=await repository.read()}catch{return failure("PROVIDER_UNVERIFIED")}
   const s=copy(snapshot.state),now=clock();
   if(!stamp(now))return failure("INVALID_TIME");
   const prior=s.commands.find(x=>x.actorId===principal.id&&x.role===principal.role&&x.key===key);
   if(prior)return prior.fingerprint===fingerprint?copy(prior.result):failure("CONFLICT");
   const fresh=await resolvePrincipal(actor);
   if(!fresh||fresh.id!==principal.id||fresh.role!==principal.role||fresh.version!==principal.version)return failure("FORBIDDEN");
   let result;
   if(action==="create"){
    let slot;try{slot=slotFor(input.day,input.hour,input.activity)}catch{return failure("INVALID_SLOT")}
    if(!bookingWindow(slot,now))return failure("INVALID_SLOT");
    const active=s.periods.filter(p=>p.studentId===principal.id&&membershipStatus(p,s.strikes,principal.id,now)==="active");
    if(active.length!==1)return failure("MEMBERSHIP_REQUIRED");
    const period=active[0];
    if(slot.startAt<period.startAt||slot.endAt>period.endAtExclusive)return failure("MEMBERSHIP_REQUIRED");
    const ongoing=s.bookings.filter(b=>b.studentId===principal.id&&b.status==="booked"&&b.endAt>now);
    if(ongoing.some(b=>b.slotId===slot.slotId))return failure("CONFLICT");
    // Overlap/consecutive rules require approval. Other non-adjacent sessions stay unlimited.
    if(ongoing.some(b=>b.startAt<=slot.endAt&&slot.startAt<=b.endAt))return failure("POLICY_PENDING");
    const holds=(s.offers??[]).filter(o=>o.slotId===slot.slotId&&o.status==="offered"&&now<o.expiresAt);
    if(holds.some(o=>o.studentId===principal.id))return failure("CONFLICT");
    if(s.bookings.filter(b=>b.slotId===slot.slotId&&["booked","attended","no-show"].includes(b.status)).length+holds.length>=POLICY.capacity)return failure("CAPACITY");
    const b={...slot,id:newId(),studentId:principal.id,periodId:period.id,status:"booked",version:1};
    s.bookings.push(b);
    s.outbox.push({key:`booking:${b.id}`,studentId:b.studentId,kind:"booking-confirmed"});
    result={ok:true,booking:copy(b)};
   }else{
    const b=s.bookings.find(x=>x.id===input.bookingId);
    if(!b||(principal.role==="student"&&b.studentId!==principal.id))return failure("FORBIDDEN");
    if(b.version!==input.version)return failure("CONFLICT");
    if(action==="cancel"&&(b.status!=="booked"||now>=b.startAt))return failure("CONFLICT");
    if(action==="noShow"&&(b.status!=="booked"||now<=b.startAt+POLICY.graceMs))return failure("CONFLICT");
    if(action==="excuse"){
     const strike=s.strikes.find(x=>x.bookingId===b.id&&!x.excusedBy);
     if(!strike)return failure("CONFLICT");
     strike.excusedBy=principal.id;strike.excusedAt=now;
    }else{
     b.status=action==="cancel"?"cancelled":"no-show";
     if(action==="noShow"||b.startAt-now<POLICY.cancelMs){
      if(s.strikes.some(x=>x.bookingId===b.id))return failure("CONFLICT");
      s.strikes.push({bookingId:b.id,studentId:b.studentId,periodId:b.periodId,reason:action==="cancel"?"late-cancellation":"no-show",excusedBy:null,at:now});
      const count=s.strikes.filter(x=>x.studentId===b.studentId&&x.periodId===b.periodId&&!x.excusedBy).length;
      if(count===1||count===2)s.outbox.push({key:`strike:${b.id}`,studentId:b.studentId,kind:count===1?"attendance-warning":"membership-suspension"});
     }
     if(action==="cancel")s.outbox.push({key:`cancel:${b.id}`,studentId:b.studentId,kind:"booking-cancelled"});
    }
    b.version++;
    if(principal.role==="admin")s.audit.push({actorId:principal.id,action,bookingId:b.id,version:b.version,at:now});
    result={ok:true,booking:copy(b)};
   }
   s.commands.push({actorId:principal.id,role:principal.role,key,fingerprint,result:copy(result)});
   let saved;try{saved=await repository.compareAndSet(snapshot.version,s)}catch{return failure("PROVIDER_UNVERIFIED")}
   if(saved?.status==="conflict")continue;
   if(saved?.status!=="committed")return failure("PROVIDER_UNVERIFIED");
   return result;
  }
  return failure("CONFLICT");
 }
 return {create:(actor,key,{day,hour,activity})=>mutate(actor,key,"create",{day,hour,activity}),cancel:(actor,key,{bookingId,version})=>mutate(actor,key,"cancel",{bookingId,version}),noShow:(actor,key,{bookingId,version})=>mutate(actor,key,"noShow",{bookingId,version}),excuse:(actor,key,{bookingId,version})=>mutate(actor,key,"excuse",{bookingId,version})};
}
export { POLICY, dayOf, dayStart, slotFor, bookingWindow, membershipStatus, normalizeNickname, createFixtureStore, createBookingFixture };
