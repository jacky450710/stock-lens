import {analyze,type Bar} from './analysis';
import {aggregateBars,type Timeframe} from './timeframes';
const cache=new WeakMap<Bar[],{signature:string;views:Map<string,any>}>();
type MacdSeries=Record<'dif'|'dea'|'hist',readonly (number|null|undefined)[]>;

export function macdPlotWindow({dif,dea,hist}:MacdSeries,start=Math.max(0,hist.length-60),end=hist.length){
 while(start<end&&!(Number.isFinite(dif[start])&&Number.isFinite(dea[start])&&Number.isFinite(hist[start])))start++;
 return {dif:dif.slice(start,end),dea:dea.slice(start,end),hist:hist.slice(start,end)};
}

export function chartView(bars:Bar[],symbol:string,timeframe:Timeframe,priceMode:'raw'|'adjusted',adjustmentVersion='raw'){
 // Date/count alone miss same-date OHLC corrections. This is cache identity,
 // not a publication checksum or evidence of market completeness.
 const signature=JSON.stringify(bars.map(b=>[b.date,b.open,b.high,b.low,b.close,b.volume,b.turnoverValue,b.volumeBasis,b.volumeBasisPending,b.provider,b.source]));
 let entry=cache.get(bars);if(!entry||entry.signature!==signature){entry={signature,views:new Map()};cache.set(bars,entry);}
 const key=[symbol,timeframe,priceMode,adjustmentVersion].join(':');
 if(!entry.views.has(key)){
  const selected=aggregateBars(bars,timeframe),analysis=analyze(selected,symbol,timeframe,priceMode),n=selected.length;
  // Do not present seeded indicators as fully warmed-up signals on a short
  // weekly/monthly series or a single OTC quote. Formulas remain unchanged.
  const availability={ma5:n>=5,ma10:n>=10,ma20:n>=20,ma60:n>=60,kd:n>=9,macd:n>=34};
  entry.views.set(key,{bars:selected,analysis:{...analysis,kd:analysis.kd.map((v,i)=>i<8?null:v),dif:analysis.dif.map((v,i)=>i<25?null:v),dea:analysis.dea.map((v,i)=>i<33?null:v),hist:analysis.hist.map((v,i)=>i<33?null:v),up:n>=20?analysis.up:null,aligned:n>=60?analysis.aligned:null,score:n>=60?analysis.score:null,indicatorAvailability:availability}});
 }
 return entry.views.get(key);
}
