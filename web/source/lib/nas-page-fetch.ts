import {withRequestTimeout} from './request-timeout';

/** Finite retries for temporary transport errors only; authorization and rate limits are never retried. */
export async function nasPageJson(url:string,transport:typeof fetch=fetch,pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))){
 let last:any;for(let attempt=0;attempt<3;attempt++)try{return await withRequestTimeout(30000,async signal=>{const response=await transport(url,{cache:'no-store',signal});let value:any;try{value=await response.json();}catch{if(!response.ok)throw Object.assign(Error('NAS_HTTP_'+response.status),{status:response.status});throw Object.assign(Error('NAS_RESPONSE_INVALID'),{status:502});}if(!response.ok)throw Object.assign(Error(value?.errorCode||'NAS_HTTP_'+response.status),{status:response.status});return value;});}catch(e){last=e;const status=(e as any)?.status;if(attempt===2||status&&![408,500,502,503,504].includes(status))throw e;await pause(250*(attempt+1));}throw last;
}
export const NAS_ANALYTICS_BATCH_SIZE=1;
