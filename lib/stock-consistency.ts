import {resolveStockData} from './stock-resolved';
import {decisionOverview} from './decision-scoring';
import {validateDataset,type DatasetKind} from './dataset-validation';

/** Uses exactly the page's resolved model; no provider fetch or membership writes. */
export function stockConsistency(input:any,overview?:{completeness:{key:string;status:string}[]}){
 const resolved=resolveStockData(input,input?.auditQuote?{quote:input.auditQuote}:{}),view=overview||decisionOverview(resolved),reasons:string[]=[];
 const present=Object.entries(resolved.resolvedDatasets).filter(([,v]:any)=>v.present).map(([k])=>k);
 for(const key of present){if(view.completeness.find(c=>c.key===key)?.status==='missing')reasons.push(key+'_PRESENT_BUT_COMPLETENESS_MISSING');}
 if(present.length>=3&&view.completeness.filter(c=>c.status!=='missing').length<2)reasons.push('OVERVIEW_CONTRADICTION');
 return {symbol:resolved.id,present,reasons,pass:reasons.length===0};
}
export function assertOverviewConsistency(input:any){const check=stockConsistency(input,input.decisionOverview);if(!check.pass)throw Error('OVERVIEW_CONSISTENCY_FAILED:'+check.reasons.join(','));return check;}

/** Frozen pre-fix availability rules solely for before/after audit comparisons. */
export function legacyCompleteness(input:any){
 const ds=input.datasets||{},raw=input.bars||[],values:any={rawPrice:ds.rawPrice?.value??raw,adjustedPrice:ds.adjustedPrice?.value??{adjusted:input.adjustedBars,revision:input.adjustmentVersion},institutional:ds.institutional?.value??{days:input.institutionalHistory||[]},revenue:{rows:input.revenueHistory||ds.revenue?.value?.rows||[]},valuation:input.valuation||ds.valuation?.value,news:input.newsSnapshot||ds.news?.value};
 const completeness=(['rawPrice','adjustedPrice','institutional','revenue','valuation','news'] as DatasetKind[]).map(key=>{const v=validateDataset(key,values[key],{symbol:input.id,market:input.market,raw});return {key,status:v.valid&&ds[key]?.validation?.valid!==false?(v.complete?'complete':'partial'):'missing'};});
 completeness.push({key:'history' as DatasetKind,status:completeness[0].status==='missing'?'missing':raw.length>=60?'complete':'partial'});
 return {completeness};
}
export function summarizeConsistency(inputs:any[],universeCount=inputs.length){
 const before:any[]=[],after:any[]=[],counts:Record<string,number>={},beforeCounts:Record<string,number>={};let withData=0;
 for(const input of inputs){const b=stockConsistency(input,legacyCompleteness(input)),a=stockConsistency(input);if(a.present.length)withData++;for(const reason of b.reasons)beforeCounts[reason]=(beforeCounts[reason]||0)+1;for(const reason of a.reasons)counts[reason]=(counts[reason]||0)+1;if(b.reasons.length)before.push(b);if(a.reasons.length)after.push(a);}
 return {universeCount,scannedCount:inputs.length,withDataCount:withData,withoutDataCount:inputs.length-withData,mismatchCountBefore:before.length,mismatchCountAfter:after.length,mismatchRate:inputs.length?after.length/inputs.length:0,topMismatchReasonsBefore:beforeCounts,topMismatchReasonsAfter:counts,sampleSymbolsBefore:before.slice(0,20).map(s=>s.symbol),sampleSymbolsAfter:after.slice(0,20).map(s=>s.symbol),scope:'read-only trusted D1 snapshots; missing stock snapshots are counted separately, not fetched or treated as verified'};
}
