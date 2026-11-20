import {latestCompletedDate,priceIntegrity,validDate} from './data-integrity';
import {assertDataset,validateDataset} from './dataset-validation';
import {validateLiveQuote} from './live-market';
import {verifiedEps} from './fundamental-normalization';
/** Normalize legacy optional reference metadata without weakening OHLCV/identity gates.
 * Unknown changes are cleared, never zero-filled; the persisted input stays unchanged. */
export function trustedAnalysisHistory(input:any[],symbol:string,market:string){
 if(!Array.isArray(input)||!input.length)throw Error('ANALYSIS_HISTORY_MISSING');
 const known=new Map(input.map(r=>[r.date,r]));
 const bars=input.map(row=>{
  if(row.symbol&&row.symbol!==symbol||row.market&&row.market!==market||!validDate(row.date))throw Error('ANALYSIS_HISTORY_IDENTITY_INVALID');
  const previous=known.get(row.previousTradeDate),dated=validDate(row.previousTradeDate)&&row.previousTradeDate<row.date&&typeof row.previousClose==='number'&&row.previousClose>0&&(!previous||Math.abs(previous.close-row.previousClose)<1e-6);
  return priceIntegrity({...row,symbol,market,previousClose:dated?row.previousClose:null,previousTradeDate:dated?row.previousTradeDate:null,change:null,changePct:null,changePercent:null},{symbol,market,tradeDate:row.date});
 });
 assertDataset('rawPrice',bars,{symbol,market});return bars;
}
export function stockAnalysisData(data:any){
 const bars=Array.isArray(data?.bars)?data.bars:[],ds=data?.datasets||{},id=String(data?.id||'');
 let quote:any=null;for(const candidate of [data?.quote,data?.latestOfficialQuote])if(candidate?.id===id)try{const value=validateLiveQuote(candidate);if(!quote||value.tradeDate>quote.tradeDate)quote=value;}catch{}
 const historicalLastBarDate=bars.at(-1)?.date||null,analysis=data?.resolvedTechnicalData||data?.analysis;
 const indicatorLastDate=analysis?.priceDate||analysis?.indicatorInputDate||(analysis?ds.technical?.dataDate||historicalLastBarDate:null);
 const latestQuoteDate=quote?.tradeDate||historicalLastBarDate,latestQuoteSource=quote?.source||data?.source||ds.rawPrice?.source||null;
 const historyValid=validateDataset('rawPrice',bars,{symbol:id,market:data?.market}).valid;
 const missingDatasets:{dataset:string;reason:string}[]=[];
 const missing=(dataset:string,reason:string)=>missingDatasets.push({dataset,reason});
 if(!historyValid)missing('rawPrice','ANALYSIS_HISTORY_INVALID');
 if(bars.length<60)missing('history','INSUFFICIENT_HISTORY_FOR_MA60');
 if(latestQuoteDate&&historicalLastBarDate&&latestQuoteDate>historicalLastBarDate)missing('history','HISTORY_BEHIND_QUOTE');
 for(const kind of ['institutional','valuation','revenue'] as const){const value=ds[kind]?.value;const valid=validateDataset(kind,value,{symbol:id,market:data?.market}).valid&&ds[kind]?.validation?.valid!==false&&!ds[kind]?.validation?.publicationFailed;if(!valid)missing(kind,ds[kind]?.errorReason||'DATASET_MISSING_OR_INVALID');}
 const eps=verifiedEps(data?.valuation)||verifiedEps(ds.valuation?.value),financialReportPeriod=eps?.period||null;
 if(!financialReportPeriod)missing('financial','VERIFIED_FINANCIAL_REPORT_MISSING');
 if(data?.historyReadError)missing('history',data.historyReadError);
 if(data?.remoteReadError)missing('latestQuote',data.remoteReadError);
 if(data?.nativeReadError)missing('latestQuote',data.nativeReadError);
 if(data?.onlineSource?.errorCode)missing('latestQuote',data.onlineSource.errorCode);
 const core=historyValid&&bars.length>=60&&!!analysis&&indicatorLastDate===historicalLastBarDate;
 // Non-core gaps remain independently visible. A stale/failed core read never consumes a credit.
 const analysisChargeable=core&&!data?.rawPriceStale&&!quote?.fallbackUsed&&!data?.onlineSource?.errorCode&&!data?.historyReadError&&!data?.remoteReadError&&!data?.nativeReadError&&(!latestQuoteDate||latestQuoteDate<=historicalLastBarDate);
 return {latestQuoteDate,latestQuoteSource,historicalLastBarDate,indicatorLastDate,institutionalLastDate:missingDatasets.some(d=>d.dataset==='institutional')?null:data?.institutionalDataDate||ds.institutional?.dataDate||null,financialReportPeriod,analysisStatus:!historyValid||!bars.length?'unavailable':missingDatasets.length||!core?'partial':'ready',missingDatasets,analysisChargeable};
}
export function withStockAnalysisData(data:any){return {...data,...stockAnalysisData(data)};}

export function quoteOnlyAnalysisValid(data:any,symbol:string,market:string,date:string){try{const quote=validateLiveQuote(data.quote||data.latestOfficialQuote);return data.id===symbol&&data.market===market&&data.summaryOnly===true&&data.analysisStatus==='unavailable'&&data.analysisChargeable===false&&data.analysis===null&&Array.isArray(data.bars)&&data.bars.length===0&&quote.id===symbol&&quote.market===market&&quote.tradeDate===date&&(quote.canonical===true||quote.provider==='mis-personal'&&quote.quoteType==='official-live'&&quote.canonical===false);}catch{return false;}}

export function degradedAnalysisValid(data:Record<string,unknown>,symbol:string,market:string,date:string){
 if(market!=='上櫃'||data?.degradedRead!==true||data.id!==symbol||data.market!==market||data.analysisChargeable!==false||!Array.isArray(data.bars)||data.bars.length>=60||!validDate(date))return false;
 if(data.bars.length)return validateDataset('rawPrice',data.bars,{symbol,market}).valid&&data.bars.at(-1).date===date;
 if(data.analysis!==null||data.summaryOnly!==true||!Array.isArray(data.datasetFailures)||!data.datasetFailures.some((r:unknown)=>!!r&&typeof r==='object'&&'dataset' in r&&r.dataset==='rawPrice'))return false;
 if(!data.quote)return date===latestCompletedDate();
 try{const q=validateLiveQuote(data.quote);return q.id===symbol&&q.market===market&&q.tradeDate===date;}catch{return false;}
}

/** A current quote and a same-session, validated published moving averages can
 * complete the analysis without downloading or synthesizing historical bars. */
export function completeR2StockAnalysis(data:any,symbol:string,market:string,date:string){
 const metric=data?.dailyTechnical;
 if(data?.id!==symbol||data.market!==market||metric?.symbol!==symbol||metric.market!==(market==='上櫃'?'TPEx':'TWSE')||
  metric.r2Technical!==true||!Number.isInteger(metric.availablePriceDays)||metric.availablePriceDays<20||
  metric.date!==date||!validDate(date)||date>latestCompletedDate()||
  (metric.ma5Days??metric.availablePriceDays)<5||(metric.ma10Days??metric.availablePriceDays)<10||(metric.ma20Days??metric.availablePriceDays)<20||
  !['ma5','ma10','ma20','close'].every(key=>Number.isFinite(metric[key]))||
  ![metric.ma5,metric.ma10,metric.ma20,metric.close].every(n=>n>0))return false;
 try{
  const quote=validateLiveQuote(data.latestOfficialQuote||data.quote);
  return quote.id===symbol&&quote.market===market&&quote.tradeDate===date&&quote.provider==='nas-r2'&&
   quote.canonical===true&&!quote.stale&&Math.abs(quote.price-metric.close)<.005;
 }catch{return false;}
}
