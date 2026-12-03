// QA-only global sandbox payment reservation. No payment or membership is created here.
import {createHmac,randomUUID} from 'crypto';
import {requireQaRuntime} from './wix-qa-runtime.js';
import {requireNativeSettlementReader} from './native-settlement-reader.js';
import {nativeCheckoutReference} from './native-settlement-isolation.js';
import {createWixRestTransport} from './wix-rest-transport.js';
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&x!=='absent';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const valid=(o,now)=>o?.authenticated===true&&o.environment==='sandbox'&&o.kind==='manual-membership'&&o.state==='succeeded'&&o.currency==='MYR'&&o.amountMinor===36000&&o.refundedMinor===0&&Number.isSafeInteger(o.paidAt)&&o.paidAt>0&&o.paidAt<=now&&hex(o.evidenceRef)&&['businessId','providerRef','checkoutProviderRef','checkoutOperationId','attemptId','studentId','parentId'].every(k=>token(o[k]));
const bound=['businessId','providerRef','checkoutProviderRef','checkoutOperationId','attemptId','studentId','parentId','amountMinor','currency','paidAt'];
export function createPhase2SettlementClaims({runtime,resolveVerifiedSettlement,nativeReader}={}){
 const {shardKey,clock,profile}=requireQaRuntime(runtime);
 const collection=profile.collection;
 if(nativeReader!==undefined)requireNativeSettlementReader(runtime,nativeReader);
 if(typeof resolveVerifiedSettlement!=='function'&&!nativeReader)throw Error('SETTLEMENT_RESOLVER_REQUIRED');
 const key=Buffer.from(shardKey,'hex');
 const digest=(domain,parts)=>createHmac('sha256',key).update(JSON.stringify([domain,...parts])).digest('hex');
 return Object.freeze({async reserve(input){
  try{
   if(profile.id!=='legacy-fixture'&&!nativeReader)return {status:'denied'};
   if(!token(input?.attemptId)||!valid(input.observation,clock())||input.observation.attemptId!==input.attemptId)return {status:'denied'};
   // Resolver MUST independently retrieve the authenticated sandbox settlement, accepted checkout and verified inbox from server-owned authority.
   const o=profile.id==='legacy-fixture'?await resolveVerifiedSettlement(input.attemptId):(await nativeReader.observe(input.attemptId))?.observation;
   if(profile.id!=='legacy-fixture'&&(!o||o.referenceNumber!==nativeCheckoutReference(o.checkoutOperationId)||input.observation.referenceNumber!==o.referenceNumber))return {status:'denied'};
   if(!valid(o,clock())||o.attemptId!==input.attemptId||bound.some(k=>o[k]!==input.observation[k]))return {status:'denied'};
   const tenantDigest=digest('sandbox-payment-reference-v1',[o.businessId,o.providerRef]);
   const ownerDigest=digest('sandbox-payment-owner-v1',bound.map(k=>o[k]));
   const recordId=profile.prefix+tenantDigest;
   const transport=createWixRestTransport({runtime,recordId,collectionName:collection,tenantDigest});
   const deadline=clock()+5000;
   const initial={schemaVersion:1,tenantDigest,stateVersion:randomUUID(),stateJson:JSON.stringify({kind:'sandbox-settlement-claim-v1',ownerDigest})};
   let row;
   try{row=await transport.readStrong({collection,recordId,deadline})}
   catch(error){if(error?.message!=='WIX_NOT_FOUND')throw error;row=(await transport.initializeShard({collection,recordId,initial,deadline})).row}
   const saved=JSON.parse(row.stateJson);
   if(row.schemaVersion!==1||saved?.kind!=='sandbox-settlement-claim-v1'||!hex(saved.ownerDigest)||!token(row.stateVersion))return {status:'unconfirmed'};
   return saved.ownerDigest===ownerDigest?{status:'reserved',claimId:recordId}:{status:'conflict'};
  }catch{return {status:'unconfirmed'}}
 }});
}
