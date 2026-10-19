import {chartView} from './chart-view';
import type {Timeframe} from './timeframes';
export function stockChartView(source:any,history:any,timeframe:Timeframe,mode:'raw'|'adjusted'){
 if(!source)return null;
 const bars=mode==='adjusted'?(history?.adjusted?.length?history.adjusted:source.adjustedBars):history?.raw||source.bars;
 if(!bars?.length)return null;
 return chartView(bars,source.id,timeframe,mode,history?.adjustmentVersion||source.adjustmentVersion);
}
