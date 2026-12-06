import {readTpexDaily} from './index-tpex-source';
import {dailyIndexAmounts,minuteIndexAmounts} from './index-turnover';
import {dashboardMemo} from './screen-market-source';
import {boundedText} from './json-response';
import {indexSymbols,publishedIndexTape, type IndexInterval, type IndexTape, type IndexBar} from './index-tape';
import type {MarketName} from './today-dashboard-model';
import {taipeiStamp} from './index-tape';
import {readMarketChips} from './nas-daily-prices';


const queries:Record<IndexInterval,string> = {
 tape:'interval=1m&range=1d', '15m':'interval=15m&range=1mo', '60m':'interval=60m&range=3mo',
 daily:'interval=1d&range=10y',
};

export async function readIndexChart(screen:string,refresh=false):Promise<IndexTape> {
 const [, market, interval] = screen.split('-') as [string,MarketName,IndexInterval];
 if(interval==='tape'){
  const chips=await dashboardMemo('market-chips',120,()=>readMarketChips(refresh),value=>!!value.report,refresh).catch(()=>null);
  const official=publishedIndexTape(chips?.report,market);
  if(official)return official;
 }
 if(market==='TPEx'){
  if(interval==='daily')return readTpexDaily();
  return {asOf:'',bars:[],previous:null,time:''};
 }
 const symbol=indexSymbols[market];
 return dashboardMemo<IndexTape>(screen,interval==='tape'?120:180,async () => {
  const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?'+queries[interval];
  const deadline=AbortSignal.timeout(5000);
  const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal:deadline,redirect:'manual'});
  if(!response.ok){await response.body?.cancel();throw Error('INDEX_CHART_UNAVAILABLE');}
  const result=JSON.parse(await boundedText(response,650_000)).chart?.result?.[0], meta=result?.meta, q=result?.indicators?.quote?.[0];
  if(meta?.symbol!==symbol||!Array.isArray(result.timestamp)||!q)throw Error('INDEX_CHART_UNAVAILABLE');
  const bars:IndexBar[]=[];
  let time='';
  for(const [i, stamp] of result.timestamp.entries()){
   const close=q.close?.[i],open=q.open?.[i],high=q.high?.[i],low=q.low?.[i];
   if(!Number.isSafeInteger(stamp)||![close,open,high,low].every(v=>Number.isFinite(v)&&v>0)||low>Math.min(open,close)||high<Math.max(open,close))continue;
   const local=taipeiStamp(stamp),clock=local.slice(11,16);
   if(interval!=='daily'&&(clock<'09:00'||clock>'13:30'))continue;
   const date=interval==='daily'?local.slice(0,10):local+'+08:00';
   const volume=q.volume?.[i], validVolume=Number.isFinite(volume)&&volume>=0;
   const sessionEnd=Date.parse(local.slice(0,10)+'T13:30:00+08:00');
   const provisional=(interval==='15m'||interval==='60m')&&Date.now()<Math.min(sessionEnd,stamp*1000+(interval==='15m'?15:60)*60000);
   const bar={date,open,high,low,close,provisional,volume:validVolume?volume:0,volumeBasisPending:!validVolume};
   if(bars.at(-1)?.date===date)bars[bars.length-1]=bar;
   else bars.push(bar);
   time=local;
  }
  if(!bars.length)throw Error('INDEX_NO_OBSERVATIONS');
  const asOf=time.slice(0,10);
  if(!deadline.aborted&&interval==='daily'&&bars.length>=2){
   const amounts=await dailyIndexAmounts(market,bars.at(-2)!.date,deadline).catch(()=>null);
   for(const bar of bars){const amount=amounts?.get(bar.date.replaceAll('-',''));if(amount!=null)bar.turnoverValue=amount;}
  }else if(!deadline.aborted&&interval==='tape'){
   const session=bars.filter(bar=>bar.date.startsWith(asOf));
   const [amounts,fiveMinute]=await Promise.all([
    minuteIndexAmounts(market,asOf,deadline).catch(()=>null),
    session.some(b=>b.volume>0)?null:fiveMinuteVolume(symbol,asOf,deadline).catch(()=>null),
   ]);
   for(const bar of session){
    const minute=bar.date.slice(11,16);
    bar.turnoverValue=amounts?.get(minute)??null;
    bar.fiveMinuteVolume=fiveMinute?.get(minute);
   }
  }
  // chartPreviousClose is the previous session only for the one-day tape query.
  const reference=meta.previousClose??meta.chartPreviousClose;
  return {asOf,time:time.slice(11,16),previous:interval==='tape'&&Number.isFinite(reference)&&reference>0?reference:null,
   bars:interval==='tape'?bars.filter(b=>b.date.startsWith(asOf)):bars};
 },v=>v?.bars?.length>0,refresh);
}

async function fiveMinuteVolume(symbol:string,day:string,deadline:AbortSignal){
 const url='https://query2.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=5m&range=1d';
 const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal:AbortSignal.any([deadline,AbortSignal.timeout(2500)]),redirect:'manual'});
 if(!response.ok){await response.body?.cancel();return null;}
 const result=JSON.parse(await boundedText(response,650_000)).chart?.result?.[0],volumes=result?.indicators?.quote?.[0]?.volume;
 const rows=new Map<string,number>();
 if(result?.meta?.symbol!==symbol||result.meta.dataGranularity!=='5m'||!Array.isArray(volumes))return rows;
 for(const [i,stamp] of (result.timestamp??[]).entries()){
  if(!Number.isSafeInteger(stamp)||!Number.isFinite(volumes[i])||volumes[i]<0)continue;
  const local=taipeiStamp(stamp);
  if(local.startsWith(day))rows.set(local.slice(11,16),volumes[i]);
 }
 return rows;
}
