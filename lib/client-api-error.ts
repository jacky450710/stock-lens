/** Preserve the server message and stable safe code; never decode/guess mojibake. */
export function apiErrorMessage(data:unknown,fallback:string){
 const value=typeof data==='object'&&data!==null?data as {error?:unknown;errorCode?:unknown}:{};
 const message=typeof value.error==='string'?value.error:fallback;
 const code=typeof value.errorCode==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(value.errorCode)?value.errorCode:null;
 return code?`${message} [${code}]`:message;
}
