import {isRequestAbort} from './request-timeout';

/** Preserve the server message and stable safe code; never decode/guess mojibake. */
export function apiErrorMessage(data:unknown,fallback:string){
 const value=typeof data==='object'&&data!==null?data as {error?:unknown;errorCode?:unknown}:{};
 const message=typeof value.error==='string'?value.error:fallback;
 const code=typeof value.errorCode==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(value.errorCode)?value.errorCode:null;
 return code?`${message} [${code}]`:message;
}

/** Edge/proxy errors can be HTML, including when a Worker is terminated. */
export async function readApiJson(response:Response){
 let data:any=null;
 if(/(?:\/|\+)json(?:[;\s]|$)/i.test(response.headers.get('content-type')||'')){
  try{data=await response.json();}catch(error){if(isRequestAbort(error))throw error;}
 }else{void response.body?.cancel().catch(()=>{});}
 if(response.ok&&data&&typeof data==='object')return data;
 const errorCode=typeof data?.errorCode==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(data.errorCode)?data.errorCode:response.ok?'API_INVALID_RESPONSE':'HTTP_'+response.status;
 throw Object.assign(Error(apiErrorMessage({...data,errorCode},'資料暫時無法取得')),{
  status:response.status,errorCode,nextRetryAt:data?.nextRetryAt||null,sourceStatus:data?.sourceStatus||null,
  upstreamStatus:typeof data?.upstreamStatus==='number'?data.upstreamStatus:null,
 });
}
