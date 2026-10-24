import {adjustedWindow} from './adjusted-window';
import {chartView} from './chart-view';
import type {Timeframe} from './timeframes';
export function stockChartView(source:any,history:any,timeframe:Timeframe,mode:'raw'|'adjusted'){
 if(!source)return null;
 const candidate=history?.adjusted?.length?{adjusted:history.adjusted,revision:history.adjustmentVersion}:{adjusted:source.adjustedBars,revision:source.adjustmentVersion};
 const bars=mode==='adjusted'?adjustedWindow(source.bars,candidate,source.id,source.market)?.adjusted:history?.raw||source.bars;
 if(!bars?.length)return null;
 return chartView(bars,source.id,timeframe,mode,history?.adjustmentVersion||source.adjustmentVersion);
}
