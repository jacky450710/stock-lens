import {chineseStockName} from './stock-display';
import {marketMovement} from './market-movement';
import {withDailyChange} from './daily-change';
import {adjustedWindow} from './adjusted-window';
import {revenueWindow} from './revenue-window';
import {stockAnalysisData} from './stock-analysis-data';
import {verifiedEps,epsComparableToPe} from './fundamental-normalization';
import {recentVolume} from './volume-comparison';
import {analyze} from './analysis';
import {numberOrNull,priceIntegrity,validDate,latestCompletedDate} from './data-integrity';
import {validateDataset,type Validation,type DatasetKind} from './dataset-validation';
import {validateLiveQuote} from './live-market';
import {revenueSeries} from './revenue-series';
import {analyzeFlow} from './flow-analysis';

export const RESOLVED_VERSION='resolved-stock-v1';
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const list=(v:any)=>Array.isArray(v)?v:[];
const ohlcv=(r:any)=>!!r&&validDate(r.date)&&r.date<=latestCompletedDate()&&[r.open,r.high,r.low,r.close,r.volume].every(finite)&&r.low>0&&r.open>0&&r.close>0&&r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close)&&r.volume>=0;
/** Supplement only a dated previous close for this exact R2 quote.
 * Leave the selected source and its OHLCV intact. */
export function withNasPreviousClose(quote:any,reference:any){
 const date=quote?.tradeDate||quote?.date, close=quote?.price??quote?.close;
 if(!quote||reference?.provider!=='nas-r2'||reference.canonical!==true||date!==reference.tradeDate||
    !validDate(reference.previousTradeDate)||reference.previousTradeDate>=date||
    !finite(close)||Math.abs(close-reference.price)>1e-6||!finite(reference.previous)||reference.previous<=0||
    (quote.id||quote.symbol)&&(quote.id||quote.symbol)!==reference.id||
    quote.market&&quote.market!==reference.market||
    validDate(quote.previousTradeDate)&&quote.previousTradeDate<date&&finite(quote.previous??quote.previousClose))return quote;
 const percent=quote.changePercent??quote.changePct;
 if(finite(quote.change)&&Math.abs(quote.change-reference.change)>.011||
    finite(percent)&&Math.abs(percent-reference.changePercent)>.011)return quote;
 return {...quote,previous:reference.previous,previousClose:reference.previous,
  previousTradeDate:reference.previousTradeDate,change:quote.change??reference.change,
  changePercent:percent??reference.changePercent,changePct:percent??reference.changePercent,changeUnavailable:false};
}

export type ResolvedDataset={value:any;present:boolean;status:'complete'|'partial'|'missing';ratio:number;validation:Validation;dataDate:string|null;source:string|null;stale:boolean;issues:string[]};

/** One immutable presentation model for the page, completeness, and scoring.
 * Optional change/reference metadata never erases valid OHLC. Invalid prices
 * are excluded; rejected publication and stale flags remain visible in quality.
 */
export function resolveStockData(input:any,overrides:{history?:any;news?:any;quote?:any;secondary?:any}={}){
 if(input?.resolvedVersion===RESOLVED_VERSION&&!Object.keys(overrides).length)return input;
 const secondary=overrides.secondary&&!overrides.secondary.secondaryError?overrides.secondary:{},data={...(input||{}),...secondary,datasets:{...input?.datasets,...secondary.datasets}},id=String(data.id||'');
 // A late secondary hydration must not erase a newer, fully validated continuation.
 // Only choose histories for this exact stock/market; never change price authority.
 if(input?.id===id&&input?.market===data.market){
  for(const kind of ['institutional','revenue']){const primary=input.datasets?.[kind],other=secondary.datasets?.[kind],key=kind==='institutional'?'days':'rows',a=primary?.value?.[key],b=other?.value?.[key];
   if(!Array.isArray(a)||!a.length||!validateDataset(kind as DatasetKind,primary.value,{symbol:id,market:data.market}).valid||!primary.dataDate||primary.dataDate<(other?.dataDate||'')||a.length<(Array.isArray(b)?b.length:0))continue;
   if(kind==='institutional'&&primary.value.calendarVerified===true){data.datasets.institutional=primary;Object.assign(data,{institutionalHistory:a,institutionalHistoryDays:a.length,institutionalCalendar:primary.value.calendarDates,institutionalDate:primary.dataDate,institutionalDataDate:primary.dataDate,flowAnalysis:input.flowAnalysis});}
   if(kind==='revenue'&&primary.value.symbol===id&&primary.value.expectedMonths?.length===24&&a.every((r:any)=>r.verified===true)){data.datasets.revenue=primary;Object.assign(data,{revenue:a,revenueHistory:a,revenueMonth:primary.dataDate,revenueTrends:input.revenueTrends});}
  }
 }
 const ds={...(data.datasets||{})};
 const context={symbol:id,market:data.market},issues:string[]=[];
 const priceCandidates=[overrides.history?.raw,data.bars,input?.bars,ds.rawPrice?.value?.bars||ds.rawPrice?.value].filter(Array.isArray);
 const candidates=priceCandidates.map((rows:any[])=>{
  const seen=new Set<string>(),accepted:any[]=[],rejected:string[]=[];
  for(const r of rows){
   if(!r){rejected.push('PRICE_ROW_REJECTED');continue;}
   const b={...r,date:r.date||r.tradeDate,...Object.fromEntries(['open','high','low','close','volume'].map(k=>[k,numberOrNull(r[k])]))};
   if(!ohlcv(b)||r.symbol&&String(r.symbol)!==id||r.market&&r.market!==data.market||seen.has(b.date)){rejected.push('PRICE_ROW_REJECTED');continue;}seen.add(b.date);accepted.push(b);
  }
  return {rows:accepted.sort((a,b)=>a.date.localeCompare(b.date)),issues:rejected};
 });
 // Prefer the newest useful series, not a non-null but empty hydrated field.
 candidates.sort((a,b)=>(b.rows.at(-1)?.date||'').localeCompare(a.rows.at(-1)?.date||'')||b.rows.length-a.rows.length);
 issues.push(...(candidates[0]?.issues||[]));
 // A stale history override may have identical OHLC but lack newer official
 // gap proof. Carry only exact-row verified metadata; never replace any price.
 const proofRows=new Map<string,any[]>();for(const candidate of candidates)for(const p of candidate.rows){if(p.referenceSessionVerified===true&&p.previousSource)proofRows.set(p.date,[...(proofRows.get(p.date)||[]),p]);}
 const chosen=(candidates[0]?.rows||[]).map(r=>{
  const proof=proofRows.get(r.date)?.find(p=>['open','high','low','close','volume'].every(k=>p[k]===r[k]));
  return proof?{...r,previousClose:proof.previousClose,previousTradeDate:proof.previousTradeDate,previousSource:proof.previousSource,referenceSessionVerified:true,providerChange:proof.providerChange,gapPriceBasis:proof.gapPriceBasis}:r;
 }),bars=chosen.map((r,i)=>{
  const previous=chosen[i-1],reference=r.previousTradeDate||previous?.date||null;
  const previousClose=numberOrNull(r.previousClose)??previous?.close??null;
  const inconsistent=previous&&reference===previous.date&&previousClose!==null&&Math.abs(previousClose-previous.close)>1e-6;
  if(inconsistent)issues.push('PRICE_REFERENCE_REJECTED');
  try{return priceIntegrity({...r,symbol:id,market:data.market,previousTradeDate:inconsistent?null:reference,previousClose:inconsistent?null:previousClose},{symbol:id,market:data.market});}
  catch{issues.push('PRICE_IDENTITY_REJECTED');return null;}
 }).filter(Boolean);
 const failed=(key:string)=>!!ds[key]?.validation?.publicationFailed;
 const quality=(key:string,value:any,present:boolean,validation:Validation,date:string|null,extra:string[]=[],targetRatio?:number):ResolvedDataset=>{
  const stored=ds[key],rejected=stored?.validation?.valid===false&&!/MISSING|EMPTY|UNAVAILABLE|REQUEST_FAILED/.test(stored?.validation?.reason||''),stale=!!(stored?.stale||stored?.fallbackUsed||stored?.errorReason),publicationFailed=failed(key);
  const complete=present&&validation.valid&&validation.complete&&!stale&&!publicationFailed&&!rejected&&!extra.length;
  // Availability and integrity are separate: a trusted fallback is not "missing".
  const ratio=present&&!rejected&&validation.valid?(complete?1:Math.min(.75,Math.max(.05,targetRatio??validation.ratio))):0;
  return {value,present,status:complete?'complete':present?'partial':'missing',ratio,validation:{...validation,valid:validation.valid&&!rejected,complete,publicationFailed},dataDate:date,source:stored?.source||data.source||null,stale,issues:[...extra,...(validation.reason?[validation.reason]:[]),...(publicationFailed?['PUBLICATION_FAILED']:[])]};
 };
 let quote:any=null;
 // Prefer the latest verified quote and give R2 priority on the same date.
 const references:any[]=[];
 for(const candidate of [data.latestOfficialQuote,overrides.quote])if(candidate?.id===id&&candidate.market===data.market)try{const q=validateLiveQuote(candidate);const published=q.provider==='nas-r2',previousPublished=quote?.provider==='nas-r2';
  if(published&&q.previousTradeDate)references.push(q);
  const newerPublication=published&&previousPublished&&(Date.parse(q.fetchedAt||'')||0)>=(Date.parse(quote.fetchedAt||'')||0);
  if((published||q.tradeDate>(bars.at(-1)?.date||'')||q.canonical&&q.tradeDate===bars.at(-1)?.date)&&
   (!quote||q.tradeDate>quote.tradeDate||q.tradeDate===quote.tradeDate&&(published&&!previousPublished||newerPublication||!published&&!previousPublished)))quote=q;}catch{}
 for(const reference of references)quote=withNasPreviousClose(quote,reference);
 const historySourceDate=bars.at(-1)?.date||null;
 // A verified closing snapshot can supply its own candle while history catches up.
 if(quote?.provider==='nas-r2'&&quote.canonical===true&&quote.quoteType==='official-daily'&&
  quote.hasTrade!==false&&quote.tradeDate>(historySourceDate||'')){
  const closingBar={date:quote.tradeDate,open:quote.open,high:quote.high,low:quote.low,close:quote.price,volume:quote.volume};
  if(ohlcv(closingBar))bars.push(priceIntegrity({...closingBar,symbol:id,market:data.market,source:quote.source,
   provider:quote.provider,volumeBasis:'official',previousTradeDate:quote.previousTradeDate,previousClose:quote.previous,
   // The closing price is verified. Its volume is not comparable with a different or unknown historical feed.
   volumeBasisPending:recentVolume({...closingBar,provider:quote.provider,source:quote.source,volumeBasis:'official'},bars).basisPending},context));
 }
 if(quote)quote=withDailyChange(quote,quote.provider==='nas-r2'&&!quote.changeUnavailable?[]:bars);
 const rawValidation=validateDataset('rawPrice',bars,context),historyValidation={...rawValidation,complete:rawValidation.valid&&bars.length>=60,ratio:Math.min(1,bars.length/60)};
 const history=quality('rawPrice',bars,bars.length>0,historyValidation,bars.at(-1)?.date||null,issues,historyValidation.ratio);
 const daily=quote?{...quote,date:quote.tradeDate,close:quote.price}:withDailyChange(bars.at(-1)||null,bars);
 const quoteValidation=quote?{...rawValidation,valid:true,complete:!quote.changeUnavailable&&!quote.failed,ratio:quote.changeUnavailable?.5:1,reason:null}:rawValidation;
 const resolvedQuoteData=quality('rawPrice',daily,!!daily,quoteValidation,daily?.date||null,issues);
 if(quote?.provider==='nas-r2'){resolvedQuoteData.validation.valid=true;resolvedQuoteData.validation.publicationFailed=false;}
 if(quote&&!quote.canonical){resolvedQuoteData.status='partial';resolvedQuoteData.ratio=Math.min(.75,resolvedQuoteData.ratio);resolvedQuoteData.validation.complete=false;}
 const adjustedCandidates=[{adjusted:overrides.history?.adjusted,revision:overrides.history?.adjustmentVersion},{adjusted:data.adjustedBars,revision:data.adjustmentVersion},ds.adjustedPrice?.value];
 const adjustedValue=adjustedCandidates.map(v=>adjustedWindow(bars,v,id,data.market)).filter(Boolean).sort((a:any,b:any)=>b.through.localeCompare(a.through)||b.adjusted.length-a.adjusted.length)[0]||null;
 const adjustedValidation=adjustedValue?.validation||validateDataset('adjustedPrice',null,context),adjustedBars=adjustedValue?.adjusted||null;
 const resolvedAdjustedData=quality('adjustedPrice',adjustedValue,!!adjustedBars?.length,adjustedValidation,adjustedBars?.at(-1)?.date||null);
 const instCandidates=[ds.institutional?.value?.days,ds.institutional?.value?.canonicalDays,data.institutionalHistory].filter(Array.isArray);
 const normalized=instCandidates.map(rows=>rows.filter(Boolean).map((r:any)=>({...r,date:r.date||r.tradeDate,
  foreign:numberOrNull(r.foreign),trust:numberOrNull(r.trust??r.investmentTrust),dealer:numberOrNull(r.dealer),
  total:numberOrNull(r.total??r.totalInstitutional)})).sort((a,b)=>String(a.date).localeCompare(String(b.date))));
 const days=(ds.institutional?.value?.generationId?normalized[0]:
  normalized.sort((a,b)=>String(b.at(-1)?.date||'').localeCompare(String(a.at(-1)?.date||''))||b.length-a.length)[0])||[];
 const savedFlow=ds.institutional?.value?.generationId?null:data.flowAnalysis||ds.institutional?.value?.flowAnalysis;
 const flow=savedFlow&&typeof savedFlow==='object'?{
  ...savedFlow,
  displayDate:typeof savedFlow.displayDate==='string'?savedFlow.displayDate:null,
  pct:numberOrNull(savedFlow.pct),net:numberOrNull(savedFlow.net),ratio:numberOrNull(savedFlow.ratio),rolling:numberOrNull(savedFlow.rolling),
  investors:list(savedFlow.investors).filter(Boolean),latestInvestors:list(savedFlow.latestInvestors).filter(Boolean),
  rollingInvestors:list(savedFlow.rollingInvestors).filter(Boolean),historyDates:list(savedFlow.historyDates).filter((date:unknown)=>typeof date==='string'),
  institutionalPeriods:list(savedFlow.institutionalPeriods).filter(Boolean).map((period:any)=>({...period,investors:list(period.investors).filter(Boolean)})),
 }:null;
 // Rendered legacy FlowPanel is a dated, share-unit source too. Never invent missing groups.
 if(!days.length&&validDate(flow?.displayDate)&&flow.displayDate<=latestCompletedDate()){
  const net=(label:string)=>numberOrNull(flow.investors?.find((r:any)=>r.label===label)?.net);
  const row={date:flow.displayDate,symbol:id,foreign:net('外資'),trust:net('投信'),dealer:net('自營商'),total:numberOrNull(flow.net)};
  if(row.total===null&&[row.foreign,row.trust,row.dealer].every(finite))row.total=row.foreign!+row.trust!+row.dealer!;
  if(validateDataset('institutional',{days:[row]},context).valid)days.push(row);
 }
 const institutionalValue={...ds.institutional?.value,days};
 const instPresent=days.some((r:any)=>[r.foreign,r.trust,r.dealer].some(finite))||flow?.investors?.some((r:any)=>finite(r.net))||flow?.institutionalPeriods?.some((p:any)=>p.investors?.some((r:any)=>finite(r.net)));
 const institutionalValidation=validateDataset('institutional',institutionalValue,context),instDate=days.at(-1)?.date||flow?.displayDate||ds.institutional?.dataDate||null;
 const resolvedInstitutionalData=quality('institutional',institutionalValue,!!instPresent,institutionalValidation,instDate);
 let revenue=revenueSeries([...list(ds.revenue?.value?.rows),...list(data.revenue),...list(data.revenueHistory)]).map((r:any)=>({...r,symbol:r.symbol||id}));
 // Keep exact official comparative amounts for the oldest displayed months too.
 if(ds.revenue?.value?.symbol===id&&ds.revenue.value.expectedMonths?.length===24)try{revenue=revenueWindow(ds.revenue.value.rows,id,ds.revenue.value.anchor).rows;}catch{}
 const revenueValue={...ds.revenue?.value,rows:revenue};
 const resolvedRevenueData=quality('revenue',revenueValue,revenue.length>0,validateDataset('revenue',revenueValue,context),revenue.at(-1)?.month||null);
 const legacy=data.per,valuation:any={};
 for(const [key,oldKey]of [['pe','PER'],['pb','PBR'],['yield','dividend_yield']]){const metric=[data.valuation?.[key],ds.valuation?.value?.[key]]
  .find(m=>m?.value!=null||m?.notApplicable);
  const n=numberOrNull(metric?metric.value:legacy?.[oldKey]);valuation[key]=n!==null&&n>=0&& (key==='yield'?n<=100:n>0)?{...metric,value:n,source:metric?.source||ds.valuation?.source||null,dataDate:metric?.dataDate||data.valuationDate||legacy?.date||null}:{...metric,value:null};}
 const epsMetric=verifiedEps(data.valuation)||verifiedEps(ds.valuation?.value);if(epsMetric){valuation.epsMetric=epsMetric;if(epsComparableToPe(valuation,epsMetric))valuation.eps=epsMetric.value;if(epsComparableToPe(valuation,epsMetric)&&epsMetric.value<=0)valuation.pe={...valuation.pe,value:null,notApplicable:true};}
 // Legacy scalar EPS has no reporting period and cannot become TTM evidence.
 const resolvedPer={...data.per};delete resolvedPer.EPS;if(valuation.eps!==undefined)resolvedPer.EPS=valuation.eps;else delete valuation.pe.eps;
 const resolvedValuationData=quality('valuation',valuation,Object.values(valuation).some((v:any)=>finite(v.value)),validateDataset('valuation',valuation,context),Object.values(valuation).map((v:any)=>v.dataDate).filter(Boolean).sort().at(-1)||null);
 const news=overrides.news||data.newsSnapshot||ds.news?.value||{news:list(data.news)},resolvedNewsData=quality('news',news,list(news.news).length>0||news.sources?.some((s:any)=>s.status==='ready'),validateDataset('news',news,context),news.news?.[0]?.publishedAt?.slice(0,10)||null);
 const etf=data.etfDecisionFlow,etfPresent=etf?.symbol===id&&etf?.validation?.valid===true&&Array.isArray(etf.funds)&&etf.funds.some((f:any)=>f.comparable===true&&finite(f.sharesDelta)&&finite(f.weightDelta)&&validDate(f.currentDate)&&validDate(f.previousDate)&&f.previousDate<f.currentDate&&f.currentDate<=latestCompletedDate());
 const resolvedEtfData={value:etf||null,present:!!etfPresent,status:etfPresent?(etf.validation.complete&&!etf.stale&&etf.funds.every((f:any)=>['verified-no-share-action','adjusted'].includes(f.adjustmentStatus))?'complete':'partial'):'missing',ratio:etfPresent?Math.min(etf.stale?.5:1,etf.funds.every((f:any)=>['verified-no-share-action','adjusted'].includes(f.adjustmentStatus))?1:.5,etf.validation.ratio??.5):0,dataDate:etf?.currentDate||null};
 const resolvedTechnicalData=bars.length?analyze(bars,id):null;
 const resolvedDatasets={rawPrice:resolvedQuoteData,history,adjustedPrice:resolvedAdjustedData,institutional:resolvedInstitutionalData,revenue:resolvedRevenueData,valuation:resolvedValuationData,news:resolvedNewsData};
 for(const [key,resolved]of Object.entries(resolvedDatasets)){if(key==='history')continue;ds[key]={...ds[key],value:key==='rawPrice'?bars:resolved.value,validation:key==='rawPrice'?{...rawValidation,valid:history.validation.valid,publicationFailed:failed('rawPrice')}:resolved.validation,dataDate:resolved.dataDate};}
 return {...data,name:chineseStockName(id,data.name),priceCalendar:overrides.history?.priceCalendar||data.priceCalendar,...stockAnalysisData({...data,bars,quote,valuation,resolvedTechnicalData,datasets:ds}),per:resolvedPer,resolvedVersion:RESOLVED_VERSION,resolvedDatasets,resolvedQuoteData,resolvedAdjustedData,resolvedPriceSeries:history,resolvedInstitutionalData,resolvedRevenueData,resolvedValuationData,resolvedNewsData,resolvedEtfData,resolvedTechnicalData,resolvedSupportResistance:resolvedTechnicalData?{support:resolvedTechnicalData.support,resistance:resolvedTechnicalData.resistance}:null,datasets:ds,bars,historySourceDate,adjustedBars,adjustmentVersion:adjustedValue?.revision,quote,daily,dailyPrice:daily,priceHistory:bars,adjustedPriceHistory:adjustedBars,valuation,revenueHistory:revenue,revenue,newsSnapshot:news,institutionalHistory:days,flowAnalysis:withFlowQuote(days.length&&institutionalValidation.valid?analyzeFlow(bars,[],resolvedInstitutionalData.source||'',new Date(),days,institutionalValue.calendarDates,daily):flow,daily,resolvedQuoteData.validation.valid&&!resolvedQuoteData.validation.publicationFailed)};
}

/** The price card and institutional view use the same validated quote. */
export function withFlowQuote(flow:any,daily:any,valid:boolean){
 if(!flow)return flow;
 const movement=marketMovement(daily,valid);
 return {...flow,quoteDate:valid?daily?.date||null:null,pct:movement.percent,
  ratio:valid&&daily?.date===flow.displayDate&&daily.volume>0&&flow.net!=null?flow.net/daily.volume*100:null};
}
