// Request-scoped, read-only configuration loading. No shared cache or credential logging.
export async function readParallelConfig(readSecret, mapping){
 const entries=Object.entries(mapping);
 const values=await Promise.all(entries.map(([,vaultName])=>readSecret(vaultName)));
 return Object.fromEntries(entries.map(([name],i)=>[name,values[i]]));
}
