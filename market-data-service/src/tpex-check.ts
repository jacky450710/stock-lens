import {publishedTpexCsv,publishedTpexPrices,publishedTpexInstitutional} from './adapters/tpex-official-published';
import {checkDate} from './twse';
import {priceIntegrity} from '../../lib/data-integrity';
import type {Env} from './types';
import {HttpError} from './format';
export async function checkTpex(env:Env,input:any){
  if(env.ALLOW_OFFICIAL_FETCH!=='1')throw new HttpError(403,'OFFICIAL_FETCH_DISABLED');
  if(!['price','institutional'].includes(input?.kind))throw new HttpError(400,'DATASET_INVALID');
  checkDate(input.date);
  let sourceHttp:number|null=null;
  try {
    const text=await publishedTpexCsv(input.kind); // one request; no fallback/retry
    sourceHttp=200;
    if(input.kind==='institutional'){
      const result=publishedTpexInstitutional(text,input.date);
      return {sourceHttp:200,valid:true,completeness:'unverified',publishEligible:false,validation:'exact published date and 24-field schema; NOT full institutional accounting gate',date:input.date,rows:result.tables[0].data.length,persisted:false};
    }
    const rows=publishedTpexPrices(text,input.date),rejections:Record<string,number>={};let valid=0;
    const symbols=new Set<string>();
    for(const row of rows){
      if(symbols.has(row.symbol))throw Error('TPEX_DUPLICATE_SYMBOL');symbols.add(row.symbol);
      try {priceIntegrity(row,{market:'上櫃',tradeDate:input.date});valid++;}
      catch {rejections.OHLCV_OR_REFERENCE_VALIDATION_FAILED=(rejections.OHLCV_OR_REFERENCE_VALIDATION_FAILED||0)+1;}
    }
    return {sourceHttp:200,valid:valid>0&&valid===rows.length,date:input.date,parsedRows:rows.length,validRows:valid,rejections,persisted:false,completeness:'unverified',note:'No TPEx publication; parser canonical symbol scope still applies'};
  }catch(error){
    const message=error instanceof Error?error.message:'';
    return {sourceHttp:/^TPEX_PUBLISHED_HTTP_\d+$/.test(message)?Number(message.split('_').at(-1)):sourceHttp,valid:false,error:/^[A-Z0-9_]+$/.test(message)?message:'TPEX_SOURCE_NETWORK_OR_PARSE_ERROR',persisted:false};
  }
}
