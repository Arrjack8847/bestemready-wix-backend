// Reconcile the exact denied release; never retry, clear an intent, or infer deployment from preview.
import assert from 'node:assert/strict';
export const attempted='eb0103ad8c822027a60dd4e9651c697a17213863';
const site='09d613aa-3a95-42ff-9ee3-2aa0c706c447';
export function classifyRelease({healthStatus,healthBody,cacheControl,receiverStatus,receiverRevision}){
 const oldReceiver=receiverStatus===401&&receiverRevision==='j3-eight-events-v1';
 if(!oldReceiver)return 'EXISTING_RECEIVER_NOT_VERIFIED';
 if(healthStatus===404)return 'NEW_REVISION_NOT_VISIBLE_INTENT_RETAINED';
 if(healthStatus===200&&/no-store/i.test(cacheControl??'')&&healthBody?.site===site&&healthBody?.revision===attempted&&healthBody?.authority==='LIVE_AUTHORITY_NOT_ACCEPTED')return 'ATTEMPTED_REVISION_VISIBLE_INTENT_REQUIRES_REVIEW';
 return 'UNKNOWN_LIVE_STATE_INTENT_RETAINED';
}
export async function reconcile({request,githubToken,repo,ref}){
 assert.equal(repo,'Arrjack8847/bestemready-wix-backend');assert.equal(ref,'refs/heads/integration/v2-cloud-backend');
 const tag=await request('https://api.github.com/repos/'+repo+'/git/ref/tags/wix-v2-release-intent-'+attempted,{headers:{Authorization:'Bearer '+githubToken,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
 assert.equal(tag.status,200);assert.equal((await tag.json()).object.sha,attempted);
 const root='https://designerbestemread.wixstudio.com/my-site-1/_functions/';
 const [h,w]=await Promise.all([request(root+'v2CloudHealth',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)}),request(root+'hitpaySandbox',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})]);
 const result=classifyRelease({healthStatus:h.status,healthBody:h.status===200?await h.json().catch(()=>null):null,cacheControl:h.headers.get('cache-control'),receiverStatus:w.status,receiverRevision:w.headers.get('x-j3-receiver-revision')});
 return {result,healthStatus:h.status,receiverStatus:w.status,receiverRevision:w.headers.get('x-j3-receiver-revision'),intent:attempted};
}
