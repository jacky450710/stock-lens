import {readApiJson} from './client-api-error';
import {hotTrendBatchSize,type HotTrendRow} from './hot-stock-ranking';
import {resultStockKey} from './screen-result-filters';
import {withRequestTimeout} from './request-timeout';

let activeKey='';
const known=new Map<string,HotTrendRow>();
const inflight=new Map<string,Promise<unknown>>();
let queue=Promise.resolve();
const getKey=(generation:string,date:string)=>generation+':'+date;

export function cachedHotTrends(generation:string,date:string){
 return new Map(activeKey===getKey(generation,date)?known:undefined);
}

export async function loadHotTrends(generation:string,date:string,keys:string[],onBatch:(rows:Map<string,HotTrendRow>)=>void,
 active:()=>boolean,fetcher:typeof fetch=fetch){
 const key=getKey(generation,date);
 if(activeKey!==key){activeKey=key;known.clear();}
 const missing=[...new Set(keys)].filter(symbol=>!known.has(symbol));
 for(let offset=0;offset<missing.length&&active()&&activeKey===key;offset+=hotTrendBatchSize){
  const batch=missing.slice(offset,offset+hotTrendBatchSize);
  const remaining=batch.filter(symbol=>!known.has(symbol)&&!inflight.has(key+':'+symbol));
  if(remaining.length){
   const params=new URLSearchParams({screen:'hot-trends',date,symbols:remaining.sort().join(',')});
   const request=queue.then(async()=>{
     if(activeKey!==key)return;
     const report=await withRequestTimeout(14_000,signal=>fetcher('/api/today-dashboard?'+params,{signal}).then(readApiJson));

     if(report?.kind!=='hot-trends'||report.asOf!==date||!Array.isArray(report.records))throw Error('HOT_TRENDS_UNAVAILABLE');
     const records=new Map<string,HotTrendRow>();
     for(const row of report.records){
      const id=resultStockKey(row);
      if(remaining.includes(id)&&Array.isArray(row.prices))records.set(id,row);
     }
     if(activeKey===key)for(const [id,row] of records)known.set(id,row);
    }).finally(()=>{for(const symbol of remaining)inflight.delete(key+':'+symbol);});
   queue=request.catch(()=>{});
   for(const symbol of remaining)inflight.set(key+':'+symbol,request);
  }
  const tasks=new Set(batch.flatMap(symbol=>{const current=inflight.get(key+':'+symbol);return current?[current]:[];}));
  await Promise.allSettled(tasks);
  if(active()&&activeKey===key)onBatch(new Map(known));
 }
}
