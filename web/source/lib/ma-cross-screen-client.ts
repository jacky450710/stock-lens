import {MA_CROSS_PAGE_SIZE} from './screen-ma-cross';
import {readApiJson} from './client-api-error';
import {withRequestTimeout} from './request-timeout';
import type {ScreenMetric} from './smart-stock-screen';

type Page = {
 kind: string;
 asOf: string;
 generationId: string;
 totalShards: number;
 cursor: number;
 nextCursor: number | null;
 failed: string[];
 records: ScreenMetric[];
};

export async function loadMaCrossScreen(signal: AbortSignal, refresh: boolean, fetcher = fetch) {
 const request = async (cursor?: number, generation?: string): Promise<Page> => {
  const params = new URLSearchParams({screen:'ma-cross'});
  if(cursor!==undefined)params.set('cursor',String(cursor));
  if(generation)params.set('generation',generation);
  else if(refresh)params.set('refresh','1');
  return withRequestTimeout(11000,s=>fetcher('/api/today-dashboard?'+params,{signal:s}).then(readApiJson),signal);
 };
 const first = await request();
 if(first.kind!=='ma-cross'||first.cursor!==0||!first.generationId||!Number.isInteger(first.totalShards)||
    first.totalShards<0||first.totalShards>180||!Array.isArray(first.records)||!Array.isArray(first.failed)||
    first.nextCursor!==(first.totalShards>MA_CROSS_PAGE_SIZE?MA_CROSS_PAGE_SIZE:null))throw Error('R2_DAILY_CROSS_PAGE_INVALID');
 const offsets = Array.from({length:Math.max(0,Math.ceil(first.totalShards/MA_CROSS_PAGE_SIZE)-1)},(_,i)=>(i+1)*MA_CROSS_PAGE_SIZE);
 const remaining: Page[] = [];
 let cursor = 0;
 await Promise.all(Array.from({length:2},async()=>{
  while(!signal.aborted&&cursor<offsets.length){
   const offset=offsets[cursor++];
   const page=await request(offset,first.generationId);
   if(page.kind!=='ma-cross'||page.generationId!==first.generationId||page.asOf!==first.asOf||
        page.cursor!==offset||!Array.isArray(page.records)||!Array.isArray(page.failed))
    throw Error('R2_DAILY_CROSS_PAGE_INVALID');
   remaining.push(page);
  }
 }));
 const pages=[first,...remaining];
 const records: Record<string,ScreenMetric> = {};
 for(const page of pages)for(const row of page.records){
  if(row?.maCross&&/^[1-9][0-9]{3}$/.test(row.symbol)&&(row.market==='TWSE'||row.market==='TPEx')){
   records[row.market+':'+row.symbol]={symbol:row.symbol,market:row.market,date:row.date,maCross:row.maCross};
  }
 }
 return {asOf:first.asOf,records,missingShards:pages.reduce((n,p)=>n+p.failed.length,0)};
}
