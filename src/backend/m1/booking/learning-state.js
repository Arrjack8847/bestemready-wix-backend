// A7: one durable learning session per booking, bound to a verified check-in revision.
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
export const learningRows=s=>s.learning??[];
export function validateLearning(s){
 const rows=learningRows(s),keys=["bookingId","passRevision","staffId","authorizedAt","startedAt","endsAt","endedAt"];
 if(!Array.isArray(rows)||rows.length>1000||new Set(rows.map(r=>r.bookingId)).size!==rows.length)throw Error("INVALID_LEARNING");
 for(const r of rows){
  const b=s.bookings.find(b=>b.bookingId===r.bookingId&&b.activity==="robotics");
  if(!r||Object.keys(r).length!==keys.length||!keys.every(k=>Object.hasOwn(r,k))||!b||!id(r.passRevision)||!id(r.staffId)||!time(r.authorizedAt)||r.authorizedAt<b.startAt||r.authorizedAt>=b.endAt)throw Error("INVALID_LEARNING");
  if(r.startedAt===null?r.endsAt!==null:!time(r.startedAt)||r.startedAt<r.authorizedAt||!time(r.endsAt)||r.endsAt<=r.startedAt||r.endsAt>b.endAt||r.endsAt-r.startedAt>3600000)throw Error("INVALID_LEARNING");
  if(r.endedAt!==null&&(!time(r.endedAt)||r.endedAt<(r.startedAt??r.authorizedAt)))throw Error("INVALID_LEARNING");
 }
}
