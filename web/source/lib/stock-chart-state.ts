import {adjustedWindow} from './adjusted-window';
import {chartView} from './chart-view';
import {provisionalSeries} from './live-market';
import {validateDataset} from './dataset-validation';
import type {Timeframe} from './timeframes';
/** Select one validated price basis; a stale/invalid history reply cannot hide
 * a newer usable source window. Adjusted mode never falls back to raw. */
export function selectRawChartBars(source:any,history:any){
 if(!source)return null;
 const valid=(bars:any)=>{if(!Array.isArray(bars)||!bars.length)return false;const base=bars.at(-1).provisional?bars.slice(0,-1):bars;if(base.some((b:any)=>b.provisional)||!validateDataset('rawPrice',base,{symbol:source.id,market:source.market}).valid)return false;if(base.length!==bars.length){const live=provisionalSeries(base,source.quote);if(!live.provisional||['date','open','high','low','close','volume'].some(k=>live.bars.at(-1)[k]!==bars.at(-1)[k]))return false;}return true;};
 const primary=valid(source.bars)?source.bars:null,byDate=new Map<string,any>((primary||[]).map((b:any)=>[b.date,b]));
 const raw=[primary,history?.raw].filter(valid).filter((bars:any)=>!primary||bars===primary||bars.at(-1).date>primary.at(-1).date||bars.every((b:any)=>{const known=byDate.get(b.date);return !known||['open','high','low','close','volume'].every(k=>b[k]===known[k]);})).sort((a:any,b:any)=>b.at(-1).date.localeCompare(a.at(-1).date)||b.length-a.length)[0];
 return raw||null;
}
export function stockChartView(source:any,history:any,timeframe:Timeframe,mode:'raw'|'adjusted'){
 const raw=selectRawChartBars(source,history);if(!raw)return null;
 const candidates=[{adjusted:history?.adjusted,revision:history?.adjustmentVersion},{adjusted:source.adjustedBars,revision:source.adjustmentVersion},source.resolvedAdjustedData?.value,source.datasets?.adjustedPrice?.value];
 const adjusted=mode==='adjusted'?candidates.map(candidate=>adjustedWindow(raw,candidate,source.id,source.market)).filter(Boolean).sort((a:any,b:any)=>b.through.localeCompare(a.through)||b.adjusted.length-a.adjusted.length)[0]:null;
 if(mode==='adjusted'&&!adjusted)return null;
 const bars=adjusted?.adjusted||raw,revision=adjusted?.revision||'raw';
 return {...chartView(bars,source.id,timeframe,mode,revision),adjustmentVersion:revision,priceBasis:{mode,source:bars[0]?.source||null,from:bars[0].date,through:bars.at(-1).date,recordCount:bars.length,revision,completeness:adjusted?.validation.complete===false?'partial':mode==='raw'?'coverage-unverified':'complete'},...(adjusted?{resolvedAdjustedData:{value:adjusted,validation:adjusted.validation}}:{})};
}

/** Keep the strict adjusted reader separate from the UI's explicitly labelled fallback. */
export function stockDisplayView(source:any,history:any,timeframe:Timeframe,requested:'raw'|'adjusted'){
 if(requested==='adjusted'){
  const chart=stockChartView(source,history,timeframe,'adjusted');
  if(chart&&chart.priceBasis.through===source.bars?.at(-1)?.date)return chart;
 }
 return stockChartView(source,history,timeframe,'raw');
}
