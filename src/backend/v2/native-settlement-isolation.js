// Pure namespace binding for independently fetched sandbox evidence; no live lookup or credit.
import {nativeQaProfile} from './wix-qa-namespace.js';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function nativeCheckoutReference(operationId){if(!uuid(operationId))throw Error('INVALID_CHECKOUT_OPERATION');return 'bes-v2-nqa-20261203-'+operationId}
export function verifyNativeSettlementIsolation({namespace,merchantId,attempt,checkout,evidence,observation}={}){
 if(namespace!==nativeQaProfile.id||!token(merchantId)||!attempt||!checkout||!evidence||!observation)return false;
 const o=observation;
 return checkout.kind==='checkout'&&checkout.state==='accepted'&&checkout.key==='checkout:'+attempt.id&&uuid(checkout.operationId)&&uuid(checkout.receipt?.providerRef)&&o.authenticated===true&&o.environment==='sandbox'&&o.kind==='manual-membership'&&o.state==='succeeded'&&o.businessId===merchantId&&o.referenceNumber===nativeCheckoutReference(checkout.operationId)&&o.checkoutOperationId===checkout.operationId&&o.checkoutProviderRef===checkout.receipt.providerRef&&token(o.providerRef)&&o.attemptId===attempt.id&&o.parentId===attempt.parentId&&o.studentId===attempt.studentId&&o.amountMinor===36000&&o.currency==='MYR'&&o.refundedMinor===0&&evidence.environment==='sandbox'&&evidence.businessId===merchantId&&evidence.operationId===checkout.operationId&&evidence.checkoutProviderRef===checkout.receipt.providerRef&&evidence.eventKey===o.evidenceRef&&/^[a-f0-9]{64}$/.test(evidence.eventKey)&&['pending','processed'].includes(evidence.state);
}
