import {premiumAssessment} from './premium-assessment';
import {decisionEngine} from './decision-engine';
import {resolveStockData} from './stock-resolved';
import {decisionOverview} from './decision-scoring';
import {validateDataset,type DatasetKind} from './dataset-validation';

/** Uses exactly the page's resolved model; no provider fetch or membership writes. */
export function stockConsistency(input:any,overview?:{completeness:{key:string;status:string}[]},includeDecision=true){
 const resolved=resolveStockData(input,input?.auditQuote?{quote:input.auditQuote}:{}),view=overview||(includeDecision?decisionOverview(resolved):{completeness:Object.entries(resolved.resolvedDatasets).map(([key,d]:any)=>({key,status:d.status}))}),reasons:string[]=[];
 const present=Object.entries(resolved.resolvedDatasets).filter(([,v]:any)=>v.present).map(([k])=>k);
 for(const key of present){if(view.completeness.find(c=>c.key===key)?.status==='missing')reasons.push(key+'_PRESENT_BUT_COMPLETENESS_MISSING');}
 const state=includeDecision?decisionEngine(resolved,(view as any).diagnostics?view as ReturnType<typeof decisionOverview>:undefined):null,energy=state?.bullBearEnergy;
 if(state&&energy){
 for(const c of energy.completeness){const p=c.key==='etf'?resolved.resolvedEtfData:resolved.resolvedDatasets[c.key];if(p?.present&&c.status==='missing')reasons.push(c.key+'_PARTIAL_TREATED_AS_UNAVAILABLE');}
 if(resolved.resolvedEtfData.present&&resolved.resolvedEtfData.value.funds.some((f:any)=>f.sharesDelta!==0)&&!state.capitalFlowNarrative.narratives.some(n=>n.evidence.some(e=>e.dataset==='etf')))reasons.push('ETF_PRESENT_BUT_NARRATIVE_IGNORED');
 const availableInstitution=state.capitalFlowNarrative.periods.find(p=>p.sums&&p.sums.total!==0);
 if(availableInstitution&&!state.capitalFlowNarrative.narratives.some(n=>n.evidence.some(e=>e.dataset==='institutional')))reasons.push('INSTITUTIONAL_PRESENT_BUT_NARRATIVE_IGNORED');
 if(availableInstitution?.ratio!==null&&availableInstitution?.sums&&!energy.factors.some(f=>f.key==='institutional'))reasons.push('PARTIAL_INSTITUTIONAL_ENERGY_IGNORED');
 }
 if(includeDecision){
 const assessment=premiumAssessment(resolved,input.peerPe),node=(key:string)=>assessment.nodes.find(n=>n.key===key)!;
 if(assessment.industry.sector&&node('industry').dataStatus==='unavailable')reasons.push('INDUSTRY_CLASSIFICATION_IGNORED');
 if(resolved.resolvedRevenueData.present&&resolved.resolvedRevenueData.validation.valid&&!resolved.resolvedRevenueData.validation.publicationFailed&&node('revenue').dataStatus==='unavailable')reasons.push('VALID_REVENUE_IGNORED');
 const v=resolved.resolvedValuationData,eps=v.value.pe?.eps??resolved.valuation?.eps??resolved.per?.EPS;
 if(v.validation.valid&&!v.validation.publicationFailed&&v.value.pe?.value>0&&(eps==null||typeof eps==='number'&&eps>0)&&node('valuation').dataStatus==='unavailable')reasons.push('VALID_PE_IGNORED');
 const breakdown=assessment.engine.movingAverageRisk.breakdown;
 if(breakdown.ma===null&&['first','continued','reclaimed'].includes(breakdown.state))reasons.push('MA10_SIGNAL_WITHOUT_MA10');
 if(assessment.overview.total!==decisionOverview(resolved).total)reasons.push('CANONICAL_SCORE_CONTRADICTION');
 for(const n of assessment.nodes){const detail=n.details.flatMap(s=>s.notes).join('；');if(detail===n.summary)reasons.push('SUMMARY_DETAIL_DUPLICATED');}
 }
 if(present.length>=3&&view.completeness.filter(c=>c.status!=='missing').length<2)reasons.push('OVERVIEW_CONTRADICTION');
 return {symbol:resolved.id,present,reasons,pass:reasons.length===0,decision:state&&energy?{energyScore:energy.score,dataCompleteness:energy.dataCompleteness,narrative:state.capitalFlowNarrative.summary,institutionalDate:state.capitalFlowNarrative.institutionalDate,etfDate:state.capitalFlowNarrative.etfDate,availableRiskCount:state.visibleRisks.length,statuses:energy.completeness.map(c=>({key:c.key,status:c.status}))}:null};
}
export function assertOverviewConsistency(input:any,includeDecision=true){const check=stockConsistency(input,input.decisionOverview,includeDecision);if(!check.pass)throw Error('OVERVIEW_CONSISTENCY_FAILED:'+check.reasons.join(','));return check;}

/** Frozen pre-fix availability rules solely for before/after audit comparisons. */
export function legacyCompleteness(input:any){
 const ds=input.datasets||{},raw=input.bars||[],values:any={rawPrice:ds.rawPrice?.value??raw,adjustedPrice:ds.adjustedPrice?.value??{adjusted:input.adjustedBars,revision:input.adjustmentVersion},institutional:ds.institutional?.value??{days:input.institutionalHistory||[]},revenue:{rows:input.revenueHistory||ds.revenue?.value?.rows||[]},valuation:input.valuation||ds.valuation?.value,news:input.newsSnapshot||ds.news?.value};
 const completeness=(['rawPrice','adjustedPrice','institutional','revenue','valuation','news'] as DatasetKind[]).map(key=>{const v=validateDataset(key,values[key],{symbol:input.id,market:input.market,raw});return {key,status:v.valid&&ds[key]?.validation?.valid!==false?(v.complete?'complete':'partial'):'missing'};});
 completeness.push({key:'history' as DatasetKind,status:completeness[0].status==='missing'?'missing':raw.length>=60?'complete':'partial'});
 return {completeness};
}
export function summarizeConsistency(inputs:any[],universeCount=inputs.length){
 const before:any[]=[],after:any[]=[],counts:Record<string,number>={},beforeCounts:Record<string,number>={};const controls:any[]=[];let withData=0;
 for(const input of inputs){const b=stockConsistency(input,legacyCompleteness(input),false),a=stockConsistency(input);
  const rd=resolveStockData(input),legacy=legacyCompleteness(input),inst=rd.resolvedInstitutionalData;
  if(rd.resolvedQuoteData.present&&legacy.completeness.find(c=>c.key==='rawPrice')?.status==='missing')b.reasons.push('LEGACY_PRICE_ENGINE_GATE');
  if(inst.present&&inst.value.days.length<10)b.reasons.push('LEGACY_PARTIAL_INSTITUTIONAL_IGNORED');
  if(rd.resolvedEtfData.present&&(!rd.bars.length||rd.resolvedEtfData.value.funds.some((f:any)=>f.currentDate>rd.bars.at(-1)?.date||f.adjustmentStatus==='unverified')))b.reasons.push('LEGACY_ETF_GATE_IGNORED');if(['1303','2308','2330','2303','2313','6139','4958','6488'].includes(a.symbol))controls.push({symbol:a.symbol,pass:a.pass,present:a.present,...a.decision});if(a.present.length)withData++;for(const reason of b.reasons)beforeCounts[reason]=(beforeCounts[reason]||0)+1;for(const reason of a.reasons)counts[reason]=(counts[reason]||0)+1;if(b.reasons.length)before.push(b);if(a.reasons.length)after.push(a);}
 return {controlSamples:controls,universeCount,scannedCount:inputs.length,withDataCount:withData,withoutDataCount:inputs.length-withData,mismatchCountBefore:before.length,mismatchCountAfter:after.length,mismatchRate:inputs.length?after.length/inputs.length:0,topMismatchReasonsBefore:beforeCounts,topMismatchReasonsAfter:counts,sampleSymbolsBefore:before.slice(0,20).map(s=>s.symbol),sampleSymbolsAfter:after.slice(0,20).map(s=>s.symbol),scope:'read-only trusted D1 snapshots; missing stock snapshots are counted separately, not fetched or treated as verified'};
}
