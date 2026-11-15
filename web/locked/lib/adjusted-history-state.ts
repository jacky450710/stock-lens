import {selectRawChartBars} from './stock-chart-state';
import {inspectAdjustedWindow} from './adjusted-window';
/** Nonempty is not the same as validated. A rejected cached array must not
 * permanently suppress the one bounded history request. */
export function adjustedHistoryState(source:any,history:any){
 const raw=selectRawChartBars(source,history)||[];
 const candidates=[{adjusted:history?.adjusted,revision:history?.adjustmentVersion},{adjusted:source?.adjustedBars,revision:source?.adjustmentVersion},source?.resolvedAdjustedData?.value,source?.datasets?.adjustedPrice?.value];
 const checks=candidates.map(c=>inspectAdjustedWindow(raw,c,String(source?.id||history?.symbol||''),source?.market));
 const selected=checks.filter(c=>c.window).sort((a,b)=>b.window!.through.localeCompare(a.window!.through)||b.window!.adjusted.length-a.window!.adjusted.length)[0];
 const failure=checks.find(c=>c.trace.sourceCount>0)||checks[0];
 const reason=selected?selected.trace.reason:source?.adjustmentTrace?.reason||history?.adjustmentTrace?.reason||failure.trace.reason;
 return {available:!!selected,window:selected?.window||null,trace:selected?.trace||{...failure.trace,reason},reason};
}
