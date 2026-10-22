import type {Env} from './types';
import {HttpError} from './format';
import {engineStep} from './daily-engine';
/** Compatibility endpoint: force and scheduled updates execute the same fenced engine.
 * No flags are synthesized: the dataset engine and bounded schedule must be explicitly enabled.
 */
export async function dailyUpdateStep(env:Env,input:{date?:string;scheduled?:boolean}={}){
 if(env.SERVICE_ENABLED!=='1'||env.ALLOW_OFFICIAL_FETCH!=='1'||env.ALLOW_FIXTURES!=='0')throw new HttpError(503,'OFFICIAL_UPDATE_DISABLED');
 if(input.scheduled&&env.DAILY_UPDATE_ENABLED!=='1')return {status:'disabled',steps:0};
 const result=await engineStep(env,{...input,...(!input.scheduled?{dataset:'TWSE:price' as const}:{})});
 return {...result,...('dataset' in result&&result.dataset==='TWSE:price'?{market:'TWSE'}:{}),completeness:'partial' as const};
}
