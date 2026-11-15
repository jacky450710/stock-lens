import {resolveStockData} from './stock-resolved';
import {resolvedIndustry,premiumAssessment} from './premium-assessment';
import {resolveCdpReference,buildCdpResonance} from './cdp-resonance';
import {assertIntradayPublication} from './intraday-candles';
import {verifiedEps} from './fundamental-normalization';
const count=(v:any)=>Array.isArray(v)?v.length:Array.isArray(v?.rows)?v.rows.length:Array.isArray(v?.days)?v.days.length:v?1:0;
/** Read-only diagnostics for the same presentation model, not a second data source. */
export function stockDataDiagnostics(input:any,intraday:any=null,errors:{revenue?:any;intraday?:any}={}){
 const d=resolveStockData(input),industry=resolvedIndustry(d),nodes=premiumAssessment(d).nodes;
 const entry=(key:string,r:any,source:any=r?.source,reason:string|null=null)=>{
  const error=reason||r?.issues?.[0]||input.datasets?.[key]?.errorReason||null,present=!!r?.present,valid=r?.validation?.valid!==false;
  const status=present?(valid?r.status==='complete'?'available':'partial':'validation_failed'):/timeout|aborted/i.test(error||'')?'source_timeout':error==='RESOLVER_IGNORED_PERSISTED_VALUE'?'resolver_error':'missing';
  return {source:source||null,effectiveDate:r?.dataDate||null,latestAvailableDate:null,latestValidatedDate:present&&valid?r?.dataDate||null:null,recordCount:present?count(r.value):0,completeness:status==='available'?'complete':present?'partial':'unavailable',fetchStatus:present?'stored':error||'not_observed',writerStatus:present?'persisted':'not_observed',publishStatus:r?.validation?.publicationFailed?'rejected':present&&valid?'validated':'not_observed',resolverStatus:status,lastError:error};
 };
 const fields:any={Quote:entry('rawPrice',d.resolvedQuoteData),Market:entry('rawPrice',d.resolvedQuoteData),Institutional:entry('institutional',d.resolvedInstitutionalData),Revenue:entry('revenue',d.resolvedRevenueData,null,errors.revenue?.lastError||null)};
 fields.Revenue.source=d.revenueHistory.at(-1)?.source||d.resolvedRevenueData.source;fields.Revenue.providerErrors=errors.revenue?.providerErrors||[];
 fields.Industry=entry('companyProfile',{present:!!industry.sector,status:industry.sector?'complete':'missing',value:industry.classification,dataDate:industry.date},industry.source);
 fields.Business=entry('companyProfile',{present:!!industry.business,status:industry.infoStatus==='complete'?'complete':'partial',value:industry.business,dataDate:industry.date},industry.source,industry.business?null:'NO_VERIFIED_BUSINESS_DISCLOSURE');
 for(const [label,key]of [['PE','pe'],['PB','pb']]){const v=d.valuation?.[key],valid=typeof v?.value==='number'&&v.value>0&&d.resolvedValuationData.validation.valid;fields[label]=entry('valuation',{...d.resolvedValuationData,present:valid,value:valid?v:null,dataDate:v?.dataDate,status:d.resolvedValuationData.status},v?.source,v?.notApplicable?'PE_NOT_APPLICABLE':!valid?'METRIC_OR_DISCLOSURE_MISSING':null);}
 const eps=verifiedEps(d.valuation);fields.EPS=entry('valuation',{present:!!eps,value:eps,status:'complete',dataDate:eps?.dataDate},eps?.source,eps?null:'NO_PERIOD_VERIFIED_EPS');
 let bars:any=null;try{if(intraday){assertIntradayPublication(intraday);bars=intraday;}}catch{}
 fields['60m']=entry('intraday',{present:!!bars,value:bars?.bars,status:bars?.status==='complete'?'complete':'partial',dataDate:bars?.dataDate},bars?.source||errors.intraday?.source,errors.intraday?.status||(!bars?'NO_VERIFIED_MINUTE_SOURCE':null));
 const ref=resolveCdpReference(d),resonance=buildCdpResonance(ref,bars);
 fields.CDP=entry('rawPrice',{present:!!ref,value:ref,status:'complete',dataDate:ref?.sourceTradeDate},d.source,ref?null:'PREVIOUS_TRADING_REFERENCE_MISSING');
 fields.Resonance=entry('intraday',{present:resonance.status!=='unavailable',value:resonance.zones,status:resonance.status,dataDate:resonance.dataDate},bars?.source,resonance.reason);
 const mismatches=Object.entries(fields).filter(([,v]:any)=>v.resolverStatus==='resolver_error').map(([key])=>key);
 return {version:'stock-data-flow-v29',symbol:d.id,market:d.market,fields,aspects:nodes.map(n=>({key:n.key,summary:n.summary,effectiveDate:n.effectiveDate,source:n.source,completeness:n.dataStatus,unavailableReason:n.unavailableReason,scoringEligibility:n.scoringEligibility})),mismatches};
}
