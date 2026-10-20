/** Preserve the server message and stable safe code; never decode/guess mojibake. */
export function apiErrorMessage(data:any,fallback:string){
 const message=typeof data?.error==='string'?data.error:fallback;
 const code=typeof data?.errorCode==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(data.errorCode)?data.errorCode:null;
 return code?`${message} [${code}]`:message;
}
