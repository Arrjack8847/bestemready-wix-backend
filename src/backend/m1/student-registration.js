import {createHash,randomBytes} from "crypto";
// S1: independent fictional QA accounts only; no parent OTP, session or learning access.
export const normalizeNickname=value=>typeof value==="string"?value.trim().toLowerCase():"";
export const nicknameRecordId=value=>"s1-"+createHash("sha256").update(normalizeNickname(value)).digest("hex");
const reply=(http,status)=>({http,body:{ok:http===201,status}});
export async function registerStudent({input,db,crypto,clock,rate}){
 if(!input||Object.keys(input).length!==4||!["action","nickname","pin","confirmPin"].every(k=>Object.hasOwn(input,k))||input.action!=="register")return reply(400,"INVALID_INPUT");
 const nickname=typeof input.nickname==="string"?input.nickname.trim():"",nicknameKey=normalizeNickname(nickname);
 if(!/^[A-Za-z][A-Za-z0-9_-]{2,23}$/.test(nickname)||typeof input.pin!=="string"||!/^\d{6}$/.test(input.pin)||input.pin!==input.confirmPin)return reply(400,"INVALID_INPUT");
 if(/^(\d)\1{5}$/.test(input.pin)||"0123456789012345".includes(input.pin)||"9876543210987654".includes(input.pin))return reply(400,"WEAK_PIN");
 try{
  if(!await rate.reserve("global","m1-s1-registration-v1",30,3600000))return reply(429,"REGISTRATION_LIMIT");
  const id=nicknameRecordId(nicknameKey);
  if(await db.get("M1StudentAccounts",id))return reply(409,"NICKNAME_TAKEN");
  const studentId="qa-j2-"+randomBytes(32).toString("hex"),registeredAt=clock.now();
  const row={studentId,nickname,nicknameKey,pinHash:await crypto.hashPin(studentId,input.pin),registeredAt,accountStatus:"preview-test",stateVersion:crypto.newVersion()};
  if(!Number.isSafeInteger(registeredAt)||registeredAt<=0||!(/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(row.pinHash)))throw Error("INVALID_RECORD");
  if(await db.insert("M1StudentAccounts",id,row)!==true)return reply(409,"NICKNAME_TAKEN");
  const saved=await db.get("M1StudentAccounts",id);
  if(!saved||Object.keys(row).some(k=>saved[k]!==row[k]))throw Error("REGISTRATION_UNCONFIRMED");
  return reply(201,"REGISTERED");
 }catch{return reply(503,"REGISTRATION_UNCONFIRMED");}
}
