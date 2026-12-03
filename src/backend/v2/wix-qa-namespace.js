// Fixed, independent native QA namespace. Existing Vercel and Wix records are not migrated.
export const nativeQaProfile=Object.freeze({id:'native-qa-20261203-v1',collection:'V2NativeQa20261203',prefix:'qa-v2-native-',dataSecret:'DEV_DATA_API_KEY',shardSecret:'V2_NATIVE_QA_SHARD_KEY',parentSecret:'V2_NATIVE_QA_PARENT_AUTH_SECRET',studentSecret:'V2_NATIVE_QA_STUDENT_AUTH_SECRET'});
export const legacyQaProfile=Object.freeze({id:'legacy-fixture',collection:'V2Phase2AuthorityShards',prefix:'qa-v2-shard-',dataSecret:'WIX_DEV_DATA_API_KEY',shardSecret:'V2_PHASE2_SHARD_KEY',parentSecret:'PARENT_AUTH_SECRET',studentSecret:'STUDENT_AUTH_SECRET'});
export function validQaKey(x){return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&new Set(Buffer.from(x,'hex')).size>=16;}
export function qaKeysDistinct(keys){return keys.every(validQaKey)&&new Set(keys).size===keys.length;}
export const namespaceAnchorId='qa-v2-native-namespace-anchor-v1';
