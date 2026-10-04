import {analyze,type Bar} from './analysis';
import {aggregateBars,type Timeframe} from './timeframes';
const cache=new WeakMap<Bar[],Map<string,any>>();
export function chartView(bars:Bar[],symbol:string,timeframe:Timeframe,priceMode:'raw'|'adjusted',adjustmentVersion='raw'){
 let views=cache.get(bars);if(!views){views=new Map();cache.set(bars,views)}
 const key=[symbol,timeframe,priceMode,bars.at(-1)?.date,adjustmentVersion].join(':');
 if(!views.has(key)){const selected=aggregateBars(bars,timeframe);views.set(key,{bars:selected,analysis:analyze(selected,symbol,timeframe,priceMode)})}
 return views.get(key);
}
