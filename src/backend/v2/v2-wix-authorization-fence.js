// Shared V2 Wix disclosure fence. No document transport or additional authority.
export function isFreshWixAuthorization(result, now, signal) {
 if(signal?.aborted||result?.ok!==true||!Number.isSafeInteger(now)||now<0)return false;
 const value=result.value;
 return typeof result.version==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(result.version)&&result.version===result.version.trim()&&result.version!=='absent'&&Number.isSafeInteger(result.serverNow)&&result.serverNow>=0&&value?.serverNow===result.serverNow&&Number.isSafeInteger(value.validUntil)&&result.serverNow<=now&&now<value.validUntil;
}
