import {analyze,type Bar} from './analysis';
export const INTRADAY_ZONE='Asia/Taipei';
export type MinuteBar={startTime:string;open:number;high:number;low:number;close:number;volume:number;symbol:string;source:string};
export type HourBar=Bar&{startTime:string;endTime:string;tradeDate:string;timezone:typeof INTRADAY_ZONE;symbol:string;source:string;provisional:boolean;completeness:'complete'|'partial';inputCount:number;expectedCount:number;sessionKind?:'closing-auction'};
const local=(timestamp:string)=>new Date(Date.parse(timestamp)+8*3600000);
const iso=(date:string,minute:number)=>new Date(Date.parse(date+'T00:00:00+08:00')+minute*60000).toISOString();
const validOHLC=(r:any)=>[r.open,r.high,r.low,r.close,r.volume].every((v:any)=>typeof v==='number'&&Number.isFinite(v))&&r.open>0&&r.close>0&&r.low>0&&r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close)&&r.volume>=0;
function aggregateSession(input:MinuteBar[],symbol:string,intervalMinutes=5,now=new Date(),frame:5|15|60=60):HourBar[]{
 if(![1,5,15,30].includes(intervalMinutes))throw Error('INTRADAY_FINE_INTERVAL_REQUIRED');
 const seen=new Set<string>(),groups=new Map<string,MinuteBar[]>();
 for(const r of input){
  if(!Number.isFinite(Date.parse(r.startTime))||!/(Z|[+-]\d{2}:\d{2})$/.test(r.startTime)||r.symbol!==symbol||!r.source||!validOHLC(r)||Date.parse(r.startTime)>now.getTime())throw Error('INTRADAY_ROW_INVALID');
  const dt=local(r.startTime),minute=dt.getUTCHours()*60+dt.getUTCMinutes(),date=dt.toISOString().slice(0,10);
  if([0,6].includes(dt.getUTCDay())||minute<540||minute>=810)continue;
  if(dt.getUTCSeconds()!==0||dt.getUTCMilliseconds()!==0||(minute-540)%intervalMinutes)throw Error('INTRADAY_INTERVAL_ALIGNMENT');
  const timestamp=new Date(r.startTime).toISOString();if(seen.has(timestamp))throw Error('INTRADAY_DUPLICATE_TIMESTAMP');seen.add(timestamp);
  const start=540+Math.floor((minute-540)/frame)*frame,key=iso(date,start);
  groups.set(key,[...(groups.get(key)||[]),{...r,startTime:timestamp}]);
 }
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([startTime,rows])=>{
  rows.sort((a,b)=>a.startTime.localeCompare(b.startTime));
  const date=local(startTime).toISOString().slice(0,10),minute=local(startTime).getUTCHours()*60+local(startTime).getUTCMinutes(),endTime=iso(date,Math.min(minute+frame,810));
  const provisional=now.getTime()<Date.parse(endTime),expectedCount=(Date.parse(endTime)-Date.parse(startTime))/60000/intervalMinutes;
  const source=rows[0].source;if(rows.some(r=>r.source!==source))throw Error('INTRADAY_MIXED_SOURCE');
  return {date:startTime,startTime,endTime,tradeDate:date,timezone:INTRADAY_ZONE,symbol,source,open:rows[0].open,high:Math.max(...rows.map(r=>r.high)),low:Math.min(...rows.map(r=>r.low)),close:rows.at(-1)!.close,volume:rows.reduce((n,r)=>n+r.volume,0),provisional,completeness:rows.length===expectedCount?'complete':'partial',inputCount:rows.length,expectedCount};
 });
}
export function aggregateIntraday60(input:MinuteBar[],symbol:string,intervalMinutes=5,now=new Date()):HourBar[]{return aggregateSession(input,symbol,intervalMinutes,now,60);}
function yahooRows(payload:any,symbol:string,market:string,now=new Date(),hour=false){
 const providerError=payload?.chart?.error;
 if(providerError){
  const text=String(providerError.description||'');
  if(/(?:range|startTime|endTime|last \d+ days)/i.test(text)&&/(?:not available|within|limited|requested|invalid)/i.test(text))throw Error('INTRADAY_RANGE_UNAVAILABLE');
  if(/not found|delisted|symbol/i.test(text))throw Error('INTRADAY_PROVIDER_SYMBOL_INVALID');
  throw Error('INTRADAY_PROVIDER_ERROR');
 }
 const suffix=market==='上櫃'?'TWO':'TW',r=payload?.chart?.result?.[0],meta=r?.meta,q=r?.indicators?.quote?.[0];
 if(!/^\d{4,6}$/.test(symbol)||!['上市','上櫃'].includes(market))throw Error('INTRADAY_PROVIDER_IDENTITY_INVALID');
 if(meta?.symbol!==symbol+'.'+suffix||meta.currency!=='TWD'||meta.exchangeTimezoneName!==INTRADAY_ZONE||!(hour?['60m','1h']:['5m','15m']).includes(meta.dataGranularity)||!Array.isArray(r.timestamp)||!q)throw Error('INTRADAY_PROVIDER_IDENTITY_INVALID');
 if(!r.timestamp.length)throw Error('INTRADAY_SOURCE_EMPTY');
 if(!['open','high','low','close','volume'].every(k=>Array.isArray(q[k])&&q[k].length===r.timestamp.length))throw Error('INTRADAY_PROVIDER_SCHEMA_INVALID');
 if(r.timestamp.some((t:any)=>typeof t!=='number'||!Number.isSafeInteger(t)||!Number.isFinite(new Date(t*1000).getTime())))throw Error('INTRADAY_TIMESTAMP_INVALID');
 const source='Yahoo Finance 5 分鐘分時（可能延遲）',rows:MinuteBar[]=[];
 r.timestamp.forEach((t:number,i:number)=>{if([q.open?.[i],q.high?.[i],q.low?.[i],q.close?.[i],q.volume?.[i]].some(v=>v===null||v===undefined))return;rows.push({startTime:new Date(t*1000).toISOString(),symbol,source,open:q.open[i],high:q.high[i],low:q.low[i],close:q.close[i],volume:q.volume[i]});});
 return {rows,source,inputInterval:meta.dataGranularity==='15m'?15:5};
}
export function parseYahooIntraday(payload:any,symbol:string,market:string,now=new Date()){
 const {rows,source}=yahooRows(payload,symbol,market,now);const bars=aggregateIntraday60(rows,symbol,5,now);if(!bars.length)throw Error('INTRADAY_SOURCE_EMPTY');return {symbol,market,source,timezone:INTRADAY_ZONE,intervalMinutes:5,bars,fetchedAt:now.toISOString(),dataDate:bars.at(-1)!.tradeDate,validation:{valid:true,complete:bars.every(b=>b.completeness==='complete'&&!b.provisional)}};
}
/** Actual five-minute inputs only. Missing candles remain partial; no price or volume filling. */
export function parseYahooPublishedIntraday(payload:any,symbol:string,market:string,interval:5|15|60,now=new Date()){
 if(![5,15,60].includes(interval))throw Error('INTRADAY_INTERVAL_INVALID');const {rows,inputInterval}=yahooRows(payload,symbol,market,now),source=inputInterval===15?'yahoo-15m-aggregate':'yahoo-5m-aggregate';
 if(interval===5&&inputInterval!==5)throw Error('INTRADAY_FINE_INTERVAL_REQUIRED');
 const bars=aggregateSession(rows.map(r=>({...r,source})),symbol,inputInterval,now,interval);if(!bars.length)throw Error('INTRADAY_SOURCE_EMPTY');
 const value={symbol,market,source,sourceLabel:'Yahoo Finance '+inputInterval+' 分 K 聚合（可能延遲）',timezone:INTRADAY_ZONE,intervalMinutes:interval,bars,fetchedAt:now.toISOString(),dataDate:bars.at(-1)!.tradeDate,providerMetadata:{providerSymbol:symbol+(market==='上櫃'?'.TWO':'.TW'),inputGranularity:inputInterval+'m',aggregation:'session-start-fixed',volumeUnit:'shares',timestampConvention:'start',closingAuctionTickExcluded:true},validation:{valid:true,complete:bars.every(b=>b.completeness==='complete'&&!b.provisional)},persistence:'memory-only',autoRetry:false};
 assertIntradayPublication(value,undefined,now);return value;
}
export function parseYahooHour(payload:any,symbol:string,market:string,now=new Date()){
 const {rows}=yahooRows(payload,symbol,market,now,true);
 return publishedNativeHour(rows,symbol,market,'yahoo-60m-direct',now);
}
export function publishedNativeHour(rows:MinuteBar[],symbol:string,market:string,source:'nas-60m-direct'|'yahoo-60m-direct',now=new Date()){
 const bars=rows.flatMap(row=>{
  const t=local(row.startTime),minute=t.getUTCHours()*60+t.getUTCMinutes(),tradeDate=t.toISOString().slice(0,10);
  if([0,6].includes(t.getUTCDay())||minute<540||minute>=810||(minute-540)%60||!validOHLC(row))return [];
  const endTime=iso(tradeDate,Math.min(minute+60,810));
  if(Date.parse(endTime)>now.getTime())return [];
  return [{...row,source,date:row.startTime,endTime,tradeDate,timezone:INTRADAY_ZONE,inputCount:1,expectedCount:1,provisional:false,completeness:'complete'}];
 }).sort((a,b)=>a.startTime.localeCompare(b.startTime));
 const value={symbol,market,source,sourceLabel:source==='nas-60m-direct'?'NAS R2 · 60 分 K':'Yahoo Finance 60 分 K',timezone:INTRADAY_ZONE,intervalMinutes:60,bars,
  fetchedAt:now.toISOString(),dataDate:bars.at(-1)?.tradeDate,providerMetadata:{providerSymbol:symbol+(market==='上櫃'?'.TWO':'.TW'),inputGranularity:'60m',timestampConvention:'start',volumeUnit:'shares'},validation:{valid:true,complete:true}};
 assertIntradayPublication(value,undefined,now);return value;
}
export function completedHourBars(snapshot:any){
 return (snapshot?.bars||[]).filter((bar:HourBar)=>bar.completeness==='complete'&&!bar.provisional&&!bar.sessionKind&&Date.parse(bar.endTime)<=Date.now());
}
export function mergeResonanceHour(yahoo:any,published:any){
 if(!published)return yahoo;
 const source='nas-yahoo-60m',rows=new Map<string,HourBar>();
 for(const bar of [...completedHourBars(yahoo),...completedHourBars(published)]){
  rows.set(bar.startTime,{...bar,originalSource:bar.source,source,inputCount:1,expectedCount:1} as HourBar);
 }
 const bars=[...rows.values()].sort((a,b)=>a.startTime.localeCompare(b.startTime));
 const value={...yahoo,source,sourceLabel:'NAS R2 分 K／Yahoo 補缺',bars,dataDate:bars.at(-1)?.tradeDate};
 assertIntradayPublication(value);return value;
}
export function assertIntradayPublication(next:any,previous?:any,now=new Date()){
 const yahooAggregate=['yahoo-5m-aggregate','yahoo-15m-aggregate','verified-15m-aggregate'].includes(next?.source)&&[5,15,60].includes(next.intervalMinutes)&&(next.intervalMinutes!==5||next.source==='yahoo-5m-aggregate')&&next.providerMetadata?.providerSymbol===next.symbol+(next.market==='上櫃'?'.TWO':'.TW')&&next.providerMetadata?.inputGranularity===(next.source==='yahoo-5m-aggregate'?'5m':'15m')&&next.providerMetadata?.aggregation==='session-start-fixed'&&next.providerMetadata?.volumeUnit==='shares'&&next.providerMetadata?.timestampConvention==='start';
 const yahooHour=['yahoo-60m-direct','nas-60m-direct','nas-yahoo-60m'].includes(next?.source)&&next.intervalMinutes===60&&next.providerMetadata?.inputGranularity==='60m'&&next.providerMetadata?.timestampConvention==='start'&&next.providerMetadata?.volumeUnit==='shares'&&next.providerMetadata?.providerSymbol===next.symbol+(next.market==='上櫃'?'.TWO':'.TW');
 const direct60=next?.source==='fugle'&&[15,60].includes(next.intervalMinutes)&&next.providerMetadata?.timeframe===String(next.intervalMinutes)&&next.providerMetadata?.timestampConvention==='start'&&next.providerMetadata?.volumeUnit==='shares'&&next.providerMetadata?.inputVolumeUnit==='lots'&&next.providerMetadata?.endpoint==='historical/candles';
 if(!next?.validation?.valid||next.timezone!==INTRADAY_ZONE||next.intervalMinutes!==5&&!direct60&&!yahooAggregate&&!yahooHour||!/^\d{4,6}$/.test(next.symbol)||!['上市','上櫃'].includes(next.market)||!next.bars?.length)throw Error('INTRADAY_SNAPSHOT_INVALID');
 const interval=direct60||yahooAggregate||yahooHour?next.intervalMinutes:60;const seen=new Set<string>();
 for(const b of next.bars){const dt=local(b.startTime),minute=dt.getUTCHours()*60+dt.getUTCMinutes(),end=Math.min(minute+interval,810);if(!validOHLC(b)||b.symbol!==next.symbol||b.source!==next.source||b.timezone!==INTRADAY_ZONE||b.date!==b.startTime||b.tradeDate!==dt.toISOString().slice(0,10)||[0,6].includes(dt.getUTCDay())||minute<540||(direct60?minute>810:minute>=810)||(direct60&&minute===810?b.sessionKind!=='closing-auction':(minute-540)%interval!==0)||b.endTime!==iso(b.tradeDate,end)||seen.has(b.startTime)||Date.parse(b.startTime)>now.getTime()||!Number.isInteger(b.inputCount)||b.inputCount<=0||b.expectedCount!==((direct60||yahooHour)?1:(end-minute)/(next.providerMetadata?.inputGranularity==='15m'?15:5))||b.inputCount>b.expectedCount||b.completeness!==(b.inputCount===b.expectedCount?'complete':'partial')||Date.parse(b.endTime)>now.getTime()&&!b.provisional||(direct60||yahooHour)&&(dt.getUTCSeconds()!==0||dt.getUTCMilliseconds()!==0||b.provisional))throw Error('INTRADAY_BAR_INVALID');seen.add(b.startTime);}
 if(next.dataDate!==next.bars.at(-1).tradeDate||next.bars.some((b:HourBar,i:number)=>i&&b.startTime<=next.bars[i-1].startTime))throw Error('INTRADAY_ORDER_INVALID');
 const old=previous?.data||previous;if(old&&old.intervalMinutes!==next.intervalMinutes)throw Error('INTRADAY_INTERVAL_MISMATCH');
 if(old?.symbol&&old.symbol!==next.symbol||old?.market&&old.market!==next.market||old?.dataDate&&next.dataDate<old.dataDate)throw Error('INTRADAY_DATE_REGRESSION');
 if(old?.bars?.at(-1)?.startTime>next.bars.at(-1).startTime)throw Error('INTRADAY_HISTORY_REGRESSION');
 for(const b of old?.bars||[]){const compared=next.bars.find((r:HourBar)=>r.startTime===b.startTime);if(compared&&compared.volume<b.volume)throw Error('INTRADAY_VOLUME_REGRESSION');if(b.completeness==='complete'&&!b.provisional){const n=next.bars.find((r:HourBar)=>r.startTime===b.startTime);if(n&&n.completeness!=='complete')throw Error('INTRADAY_COMPLETENESS_DOWNGRADE');}}
}
export function intradayTechnical(bars:HourBar[],symbol:string,interval:15|60=60){
 if(!bars.length)return null;
 // Identical indicator mathematics, applied to actual sixty-minute observations,
 // never to the daily indicator arrays. Dates keep the exact bar timestamp.
 const a=analyze(bars,symbol,'day','raw');
 const ma5=a.m5.at(-1),ma10=a.m10.at(-1),ma20=a.m20.at(-1);
 const shortStructure=[ma5,ma10,ma20].every(Number.isFinite)
  ?ma5!>ma10!&&ma10!>ma20!?'bullish':ma5!<ma10!&&ma10!<ma20!?'bearish':'neutral'
  :null;
 return {...a,shortStructure,kd:a.kd.map((v,i)=>i<8?null:v),dif:a.dif.map((v,i)=>i<33?null:v),dea:a.dea.map((v,i)=>i<33?null:v),hist:a.hist.map((v,i)=>i<33?null:v),score:bars.length>=60?a.score:null,aligned:bars.length>=60?a.aligned:null,up:bars.length>=20?a.up:null,support:bars.length>=20?a.support:null,resistance:bars.length>=20?a.resistance:null,timeframe:interval===15?'minute15':'hour60',modeLabel:interval+' 分 K',priceDate:bars.at(-1)!.startTime,indicatorInputDate:bars.at(-1)!.startTime,provisional:bars.at(-1)!.provisional,deductions:null,tradePlan:null,formations:null};
}
export function chartTimeLabel(value:string){return value.includes('T')?new Date(value).toLocaleString('zh-TW',{timeZone:INTRADAY_ZONE,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):value;}

/** Derive60 from actual complete15-minute observations; never split60 into invented15s. */
export function aggregatePublished15To60(input:any){assertIntradayPublication(input);if(input.intervalMinutes!==15)throw Error('INTRADAY_FINE_INTERVAL_REQUIRED');const source='verified-15m-aggregate',bars=aggregateSession(input.bars.filter((b:any)=>b.completeness==='complete'&&!b.provisional).map((b:any)=>({...b,source})),input.symbol,15,new Date(),60);if(!bars.length)throw Error('INTRADAY_SOURCE_EMPTY');const value={...input,source,sourceLabel:'已驗證15分K聚合60分K',intervalMinutes:60,bars,dataDate:bars.at(-1)!.tradeDate,providerMetadata:{providerSymbol:input.symbol+(input.market==='上櫃'?'.TWO':'.TW'),inputGranularity:'15m',aggregation:'session-start-fixed',volumeUnit:'shares',timestampConvention:'start',originalSource:input.source},validation:{valid:true,complete:bars.every(b=>b.completeness==='complete')}};assertIntradayPublication(value);return value;}

/** Complete session candles only, same chart MA calculation; slope is total change over3 bars. */
export function doubleBurger(fifteen:any,hour?:any){
 assertIntradayPublication(fifteen);const sixty=hour||aggregatePublished15To60(fifteen);assertIntradayPublication(sixty);
 if(fifteen.symbol!==sixty.symbol||fifteen.market!==sixty.market||fifteen.intervalMinutes!==15||sixty.intervalMinutes!==60)throw Error('INTRADAY_INTERVAL_MISMATCH');
 const frame=(v:any)=>{const b=v.bars.filter((r:HourBar)=>!r.provisional&&r.completeness==='complete').slice(-13);if(b.length<13)return null;const a=analyze(b),n=b.length-1,m5=a.m5[n]!,m10=a.m10[n]!,s5=(m5/a.m5[n-3]!-1)*100,s10=(m10/a.m10[n-3]!-1)*100;return {date:b[n].tradeDate,end:b[n].endTime,close:b[n].close,ma5:m5,ma10:m10,slope5:s5,slope10:s10,pass:b[n].close+Math.max(1,Math.abs(Math.max(m5,m10)))*1e-10>=Math.max(m5,m10)&&[s5,s10].every(v=>Number.isFinite(v)&&v>=-.5-1e-10)};};
 return doubleBurgerFrames(frame(fifteen),frame(sixty));
}

/** Same predicate for observed candles and NAS-exported actual MA/three-bar slopes. */
export function doubleBurgerFrames(f:any,h:any){
 const valid=(v:any)=>v&&/^\d{4}-\d{2}-\d{2}$/.test(String(v.date))&&['close','ma5','ma10','slope5','slope10'].every(k=>typeof v[k]==='number'&&Number.isFinite(v[k]))&&v.close>0&&v.ma5>0&&v.ma10>0;
 const complete=!!valid(f)&&!!valid(h)&&f.date===h.date,max=complete?Math.max(f.ma5,f.ma10,h.ma5,h.ma10):Infinity;
 return {fifteen:f,sixty:h,date:f?.date,complete,match:complete&&f.close+Math.max(1,Math.abs(max))*1e-10>=max&&[f.slope5,f.slope10,h.slope5,h.slope10].every(v=>v>=-.5-1e-10)};
}

/** NAS15 inputs already denote actual completed candles; normal session aggregation is shared with Yahoo. */
export function publishedMinuteRows(rows:MinuteBar[],symbol:string,market:string,now=new Date()){
 const source='verified-15m-aggregate',bars=aggregateSession(rows.map(r=>({...r,source})),symbol,15,now,15);
 const value={symbol,market,source,sourceLabel:'NAS R2 · 實際15分K',timezone:INTRADAY_ZONE,intervalMinutes:15,bars,dataDate:bars.at(-1)?.tradeDate,fetchedAt:now.toISOString(),providerMetadata:{providerSymbol:symbol+(market==='上櫃'?'.TWO':'.TW'),inputGranularity:'15m',aggregation:'session-start-fixed',volumeUnit:'shares',timestampConvention:'start',originalSource:'nas-r2'},validation:{valid:true,complete:bars.every(b=>b.completeness==='complete'&&!b.provisional)}};
 assertIntradayPublication(value);return value;
}

/** Screening can roll smaller candles up, but must not split a larger observation. */
export function completedScreenCandles(input:any,frame:5|15|60,now=new Date()):HourBar[]{
 assertIntradayPublication(input,undefined,now);
 const interval=input.intervalMinutes;
 if(interval>frame||frame%interval!==0)return [];
 // The legacy Yahoo report calls its hourly aggregate "5" to describe its input.
 if(interval===5&&(input.source!=='yahoo-5m-aggregate'||input.providerMetadata?.inputGranularity!=='5m'))return [];
 const complete:HourBar[]=input.bars.filter((bar:HourBar)=>bar.completeness==='complete'&&!bar.provisional&&!bar.sessionKind);
 if(interval===frame)return complete;
 return aggregateSession(complete,input.symbol,interval,now,frame)
  .filter(bar=>bar.completeness==='complete'&&!bar.provisional);
}
