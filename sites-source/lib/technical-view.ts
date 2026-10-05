import {chartView} from './chart-view';
import {validDailyBar} from './canonical-daily';
import type {Timeframe} from './timeframes';
export type PriceMode='raw'|'adjusted';
// Requested and effective modes are distinct: a failed adjusted source must not
// erase native indicators or silently label native candles as restored prices.
export function technicalView(stock:any,history:any,timeframe:Timeframe,requestedMode:PriceMode){
 if(!stock?.bars?.length)return null;
 const latest=stock.bars.at(-1).date;
 const current=history?.symbol===stock.id&&history?.latestDataDate===latest;
 const raw=current&&history.raw?.length?history.raw:stock.bars;
 if(!raw.every(validDailyBar))throw Error('INVALID_TECHNICAL_RAW_SERIES');
 const adjusted=current&&history.adjustmentStatus==='VALIDATED'&&history.adjusted?.length===raw.length&&history.adjusted.every((b:any,i:number)=>validDailyBar(b)&&b.date===raw[i].date)&&["open","high","low","close"].every(k=>history.adjusted.at(-1)[k]===raw.at(-1)[k])?history.adjusted:null;
 const effectiveMode:PriceMode=requestedMode==='adjusted'&&adjusted?'adjusted':'raw';
 const bars=effectiveMode==='adjusted'?adjusted:raw;
 const sourceRevision=current?history.sourceRevision||history.adjustmentVersion:stock.sourceRevision||stock.fetchedAt||latest;
 const calculated=chartView(bars,stock.id,timeframe,effectiveMode,sourceRevision);
 return {...calculated,requestedMode,effectiveMode,sourceRevision,dataDate:latest,
  source:effectiveMode==='adjusted'?history.adjustmentSource:bars.at(-1)?.source||stock.source,
  fallbackUsed:requestedMode!==effectiveMode,
  errorReason:requestedMode==='adjusted'&&!adjusted?(current?history.errorReason||history.adjustmentStatus:'ADJUSTED_NOT_LOADED'):null};
}
