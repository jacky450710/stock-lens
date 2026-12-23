import {readApiJson} from './client-api-error';
import {withRequestTimeout} from './request-timeout';
import type {ScreenMetric} from './smart-stock-screen';

export async function loadMaCrossScreen(signal: AbortSignal, refresh: boolean, fetcher = fetch) {
 const path='/api/today-dashboard?screen=ma-cross-market'+(refresh?'&refresh=1':'');
 const result=await withRequestTimeout(48000,s=>fetcher(path,{signal:s}).then(readApiJson),signal);
 if(result?.kind!=='ma-cross-market'||typeof result.asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(result.asOf)||
    typeof result.generationId!=='string'||!result.generationId||!Number.isInteger(result.totalShards)||
    result.totalShards<1||!Array.isArray(result.sources)||result.sources.length!==result.totalShards||
    !Array.isArray(result.records)||!result.records.length)throw Error('R2_DAILY_CROSS_MARKET_INVALID');
 const records: Record<string,ScreenMetric> = {};
 for(const row of result.records){
  if(row?.maCross&&/^[1-9][0-9]{3}$/.test(row.symbol)&&(row.market==='TWSE'||row.market==='TPEx')){
   records[row.market+':'+row.symbol]={symbol:row.symbol,market:row.market,date:row.date,maCross:row.maCross};
  }
 }
 return {asOf:result.asOf,records};
}
