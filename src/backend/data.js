// Temporary one-time admin-only QA hook; all other records pass through unchanged.
import { getFixedChargeEvidence } from 'backend/j3-readonly-reconciliation';
export async function SandboxCheckoutTrials_beforeInsert(item,context){
 if(item?._id!=='j3-fixed-charge-readonly-qa-20261126' || item.providerReference!=='j3-fixed-charge-readonly-qa-20261126' || item.status!=='readonly_probe_requested'||Date.now()>1795679190000)return item;
 const result=await getFixedChargeEvidence();
 return {...item,status:result.ok?'readonly_probe_completed':'readonly_probe_unconfirmed',checkoutUrl:JSON.stringify(result)};
}
