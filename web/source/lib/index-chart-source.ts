import {batchMemo} from './screen-market-source';
import {indexSymbols, type IndexInterval, type IndexTape} from './index-tape';
import type {MarketName} from './today-dashboard-model';
import {taipeiStamp} from './index-tape';
import type {Bar} from './analysis';

const queries:Record<IndexInterval,string> = {
 tape:'interval=1m&range=1d', '15m':'interval=15m&range=1mo', '60m':'interval=60m&range=3mo',
 daily:'interval=1d&range=10y',
};

export function readIndexChart(screen:string):Promise<IndexTape> {
 const [, market, interval] = screen.split('-') as [string,MarketName,IndexInterval];
 const symbol=indexSymbols[market];
 return batchMemo(screen, async () => {
  const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?'+queries[interval];
  const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(6500)});
  if(!response.ok){await response.body?.cancel();throw Error('INDEX_CHART_UNAVAILABLE');}
  const result=(await response.json()).chart?.result?.[0], meta=result?.meta, q=result?.indicators?.quote?.[0];
  if(meta?.symbol!==symbol||!Array.isArray(result.timestamp)||!q)throw Error('INDEX_CHART_UNAVAILABLE');
  const bars:Bar[]=[];
  let time='';
  for(const [i, stamp] of result.timestamp.entries()){
   const close=q.close?.[i],open=q.open?.[i],high=q.high?.[i],low=q.low?.[i];
   if(!Number.isSafeInteger(stamp)||![close,open,high,low].every(v=>Number.isFinite(v)&&v>0)||low>Math.min(open,close)||high<Math.max(open,close))continue;
   const local=taipeiStamp(stamp),clock=local.slice(11,16);
   if(interval!=='daily'&&(clock<'09:00'||clock>'13:30'))continue;
   const date=interval==='daily'?local.slice(0,10):local+'+08:00';
   const volume=q.volume?.[i], validVolume=Number.isFinite(volume)&&volume>=0;
   const bar={date,open,high,low,close,volume:validVolume?volume:0,volumeBasisPending:!validVolume};
   if(bars.at(-1)?.date===date)bars[bars.length-1]=bar;
   else bars.push(bar);
   time=local;
  }
  if(!bars.length)throw Error('INDEX_NO_OBSERVATIONS');
  const asOf=time.slice(0,10);
  // chartPreviousClose is the previous session only for the one-day tape query.
  const reference=meta.previousClose??meta.chartPreviousClose;
  return {asOf,time:time.slice(11,16),previous:interval==='tape'&&Number.isFinite(reference)&&reference>0?reference:null,
   bars:interval==='tape'?bars.filter(b=>b.date.startsWith(asOf)):bars};
 },v=>v?.bars?.length>0);
}
