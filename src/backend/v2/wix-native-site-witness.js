// Non-secret site witness created and independently read via authenticated Wix site API.
import {nativeQaProfile} from './wix-qa-namespace.js';
export const witnessId='qa-v2-native-site-witness-v1';
export const witnessData=Object.freeze({schemaVersion:1,namespace:nativeQaProfile.id,stateVersion:'witness-v1',stateJson:JSON.stringify({kind:'native-site-witness',siteId:'09d613aa-3a95-42ff-9ee3-2aa0c706c447',source:'5f38aaeb9cbb5d929e5df8d6447bdadd57115e07'})});
export const matchesWitness=data=>!!data&&Object.keys(witnessData).every(k=>data[k]===witnessData[k]);
export const matchesRestWitness=item=>item?.id===witnessId&&item.dataCollectionId===nativeQaProfile.collection&&matchesWitness(item.data);
export const matchesNativeWitness=item=>item?._id===witnessId&&matchesWitness(item);
