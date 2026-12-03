import {n4} from "./automation-state.js";
const time=x=>Number.isSafeInteger(x)&&x>0,hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export function validateDeliveries(s){
 const rows=s.noticeDelivery??[];
 if(!Array.isArray(rows)||rows.length>2000||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error("INVALID_NOTICE_DELIVERY");
 for(const x of rows){
  if(!x||!hash(x.id)||!n4(s).notices.some(n=>n.id===x.id)||!["claimed","pending","accepted","review","obsolete"].includes(x.status)||!Number.isInteger(x.attempts)||x.attempts<1||x.attempts>3||!time(x.firstAt)||!time(x.leaseUntil)||!hash(x.payloadDigest)||typeof x.claimId!=="string"||!x.claimId||x.status==="accepted"&&(typeof x.providerId!=="string"||!x.providerId||!time(x.acceptedAt)))throw Error("INVALID_NOTICE_DELIVERY");
 }
}
