import {validateParentEmailSubmission} from "./parent-email-submission.js";
import {reserveIntegratedEmail} from "./parent-auth/preview-email-budget.js";
import {createPreviewOtp} from "./parent-auth/preview-otp.js";
// Parent-test OTP namespace, distinct from student email proof. Never expose plaintext code or challenge ID.
export async function requestParentOtp({input,store,crypto,clock,mailerFor}){
 const reply=(http,status)=>({http,body:{ok:http===200,status}});
 if(input?.action!=="parent-otp-request"||!validateParentEmailSubmission({...input,action:"parent-email-submit"}).body.ok)return reply(400,"INVALID_INPUT");
 const email=input.email.trim().toLowerCase();
 try{
  const mailer=mailerFor(email);
  const limited=await reserveIntegratedEmail({store,crypto,clock,email});
  if(limited)return reply(429,limited);
  const result=await createPreviewOtp({store,crypto,clock,recipient:email,accountType:"parent-test",mailer}).requestCode();
  if(result.ok&&result.status==="CODE_SENT")return reply(200,"CODE_SENT");
  return reply(["LOCKED","COOLDOWN","HOURLY_LIMIT"].includes(result.status)?429:503,result.status);
 }catch{return reply(503,"AUTH_UNAVAILABLE");}
}
