import {adjustmentFailure,requestMarketJSON,UpstreamRequestError} from './upstream-data';
import {validHistoryTail} from './history-rows';
import {validatedAdjusted} from './timeframes';
import {canonicalDaily,type DailyRecord} from './canonical-daily';
import {readSnapshot,writeSnapshot} from './server-snapshot';
export const HISTORY_VERSION='history-v3b.1';
const inFlight=new Map<string,Promise<any>>();
export async function historyView(id:string,force:boolean,fm:(dataset:string,id:string,start:string)=>Promise<any[]>){
 const snapshot=await readSnapshot<any>(`stock:${id}`),base=snapshot?.data;
 if(!base?.bars?.length)throw Error('請先完成個股分析，再載入歷史 K 線。');
 const latest=base.bars.at(-1).date,key=`${HISTORY_VERSION}:${id}:${latest}:${base.fetchedAt}`;
 if(!force){const saved=await readSnapshot<any>(key);if(saved&&Date.now()-saved.updatedAt<3600000)return {...saved.data,cacheStatus:'snapshot'};}
 const requestKey=key+(force?':force':'');if(inFlight.has(requestKey))return inFlight.get(requestKey);
 const request=(async()=>{
  const start=new Date(Date.now()-11*366*86400000).toISOString().slice(0,10);
  const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),fm('TaiwanStockPriceAdj',id,start)]);
  let raw:DailyRecord[]=base.bars,warnings:string[]=[];
  if(result[0].status==='fulfilled'){
   const rows=result[0].value;if(rows.some(r=>String(r.stock_id)!==id))throw Error('HISTORY_SYMBOL_MISMATCH');
   const old=rows.filter(r=>r.date<base.bars[0].date).map(r=>({date:r.date,open:r.open,high:r.max,low:r.min,close:r.close,volume:r.Trading_Volume,turnoverValue:r.Trading_money,source:'FinMind TaiwanStockPrice'}));
   const checked=validHistoryTail(old);if(checked.invalidDates.length){warnings.push('部分較早歷史未通過價格驗證，僅顯示後續連續有效資料。');console.error('historical_ohlcv_validation',{symbol:id,market:base.market,invalidDates:checked.invalidDates,timestamp:new Date().toISOString()})}raw=canonicalDaily([...checked.bars,...base.bars],id,base.market,base.source);
  }else warnings.push('延伸歷史暫時無法取得，保留最近有效資料。');
  let adjusted:null|ReturnType<typeof validatedAdjusted>=null,adjustmentStatus='VALIDATED',adjustmentSource='FinMind TaiwanStockPriceAdj';
  try{if(result[1].status!=='fulfilled')throw result[1].reason;adjusted=validatedAdjusted(raw,result[1].value,id)}catch(e){
   adjustmentStatus=adjustmentFailure(e);
   // Existing Yahoo daily source supplies adjusted close; never ask for adjusted weekly/monthly.
   try{
    const suffix=base.market==='上櫃'?'TWO':'TW',url=new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${suffix}`);
    url.search=new URLSearchParams({period1:String(Math.floor(new Date(raw[0].date+'T00:00:00Z').getTime()/1000)),period2:String(Math.floor(Date.now()/1000)),interval:'1d',events:'div,splits'}).toString();
    const j=await requestMarketJSON(url,{symbol:id,market:base.market}),r=j?.chart?.result?.[0],q=r?.indicators?.quote?.[0],adj=r?.indicators?.adjclose?.[0]?.adjclose;
    if(r?.meta?.symbol!==`${id}.${suffix}`||!adj||!q)throw Error('YAHOO_ADJUSTMENT_UNAVAILABLE');
    const rows=r.timestamp.map((t:number,i:number)=>{const factor=adj[i]/q.close[i];return {stock_id:id,date:new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),open:q.open[i]*factor,max:q.high[i]*factor,min:q.low[i]*factor,close:adj[i]}});
    adjusted=validatedAdjusted(raw,rows,id).map(b=>({...b,source:'Yahoo Finance adjusted daily OHLC'}));adjustmentSource='Yahoo Finance adjusted daily OHLC';adjustmentStatus='VALIDATED';
   }catch(fallback){if(fallback instanceof UpstreamRequestError)adjustmentStatus='REQUEST_FAILED';console.error('adjustment_fallback',{symbol:id,market:base.market,status:adjustmentStatus,reason:fallback instanceof Error?fallback.message:'validation failed',timestamp:new Date().toISOString()})}
  }
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(adjusted?.map(b=>[b.date,b.adjustmentFactor])||[])));
  const adjustmentVersion=HISTORY_VERSION+'-'+Array.from(new Uint8Array(hash)).map(n=>n.toString(16).padStart(2,'0')).join('');
  const data={symbol:id,latestDataDate:latest,raw,adjusted,adjustmentVersion,adjustmentSource,adjustmentStatus,warnings,checkedAt:new Date().toISOString()};
  await writeSnapshot(key,data,latest);return data;
 })().finally(()=>inFlight.delete(requestKey));inFlight.set(requestKey,request);return request;
}
