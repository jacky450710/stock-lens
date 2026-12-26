import {readStockGrowthValuation} from './stock-growth-valuation-source';
import {isEtfSymbol} from './catalog';
import {readNasDailyPublication,registerNasEtfs} from './nas-daily-prices';
import {readNasFinancialStock} from './nas-financial-reports';
import {stockFinancialReport} from './official-financial-reports';
import {retainedOfficialValuation} from './official-market-fundamentals';
import {officialCompanyProfile} from './official-market-fundamentals';
import {readStockEtfEvidence} from './decision-etf';
import {smartScreenRead} from './smart-screen-source';
import {analyticsReaderOptions} from './dashboard-reader-options';
import {getGooayeMentions} from './gooaye-reader';
import {dashboardBatch,dashboardGeneration,dashboardRoots} from './nas-dashboard-source';
import {readCachedTodayMarketSummary} from './screen-market-source';
import {readNasMarketSnapshot,readNasStockPublication} from './nas-market-snapshot';
import {nasReadDiagnostic} from './nas-read-context';
import {isNewsScreen,publishedNewsResponse,nasInstitutionalReadiness,nasInstitutional} from './nas-institutional-reader';
import {institutionalHistoryAnchor} from './institutional-history-anchor';
import {alignYahooFactors} from './yahoo-adjusted-history';
import {adjustedWindow,inspectAdjustedWindow} from './adjusted-window';
import {personalOtcResource} from './personal-otc-stock';
import {refreshPersonalStockUniverse,ensurePersonalStockIdentity} from './personal-stock-universe';
import {analyzeFlow} from './flow-analysis';
import {mergeEstimatedOtcHeatmap} from './estimated-otc-heatmap';
import {personalOtcQuote,personalYahooHistory,personalMisUniverse,personalYahooListedHistory,pagesYahooDailyHistory} from './personal-otc-market';
import {personalFinmindAllowed,personalFinmindQuote,personalFinmindHistory} from './personal-finmind';
import {publicUpdateAvailability} from './source-update-health';
import {nativePublicationVersions} from './native-publication';
import {analyze} from './analysis';
import {resolveTpexStockQuote,tpexReadFailure} from './tpex-stock-quote';
import {officialGapBasis} from './official-gap-basis';
import {officialRevenuePage} from './official-revenue-page';
import {tpexOfficialHistory} from './tpex-quote-history';
import {tpexHeatmapQuote,referenceTpexQuote,tpexMonthlyQuote} from './tpex-shared-quote';
import {officialInstitutionalPage} from './official-institutional-page';
import {isListedEtfPriceSymbol,listedEtfClosingQuote,listedEtfRecentHistory} from './official-price-history';
import {etfPriceObservation} from './etf-price-observation';
import {officialEtfRead} from './official-etf-read';
import {enrichOfficialAnalysis,onlineInstitutionalHistory,officialAnalysisStatus,pagesStockValuation} from './official-analysis-datasets';
import {officialOnline,onlineQuote,onlineHeatmap,onlineFlow,onlineHistory,onlineStockResult} from './official-online-market';
import {nativeMarketDate,nativeQuoteAfter,nativeHistory,nativeInstitutionalView,nativeInstitutionalStock} from './native-published-reader';
import {officialHistoryReadthrough} from './official-history-readthrough';
import {trustedAnalysisHistory,withStockAnalysisData,completeR2StockAnalysis} from './stock-analysis-data';
import {marketReaderEnvironment} from './site-mode';
import {claimReaderNonce} from './market-reader-replay';
import hosting from '../.openai/hosting.json';
import catalog from './stock-universe';
import {readSnapshot} from './server-snapshot';
import {readFullHeatmap} from './heatmap-snapshot-reader';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {detailSnapshot} from './v2-data';
import {stockDataDiagnostics} from './stock-data-diagnostics';
import {decisionEngine} from './decision-engine';
import {decisionOverview} from './decision-scoring';
import {latestCompletedDate,validDate} from './data-integrity';
import {pagesStockNews,readStockNews} from './stock-news-cache';
import {readPeerPe} from './peer-pe-store';
import {readAnomalySummary} from './institutional-anomaly-snapshot';
import {readInstitutionalStock} from './institutional-reader';
import {readEtf} from './etf-holdings';
import {assertDataset} from './dataset-validation';
import {RemoteMarketError} from './remote-market-reader';
import {publishedIntraday} from './published-intraday-reader';
import {env as readerEnv} from 'cloudflare:workers';
import {assertReaderHistory} from './reader-history-validation';
async function publishedStockSnapshot(symbol:string){
 const stored=await readSnapshot<any>('stock:'+symbol,true);if(stored)return stored;
 const detail=await readSnapshot<any>('v2:detail:'+symbol,true),data=detail?.data;
 const raw=data?.datasets?.rawPrice?.value,bars=Array.isArray(raw)?raw:raw?.bars||data?.bars;
 if(!detail||data?.id&&data.id!==symbol||!Array.isArray(bars)||!bars.length||data?.datasets?.rawPrice?.validation?.valid===false||data?.datasets?.rawPrice?.validation?.publicationFailed)return null;
 const stock=catalog.stocks.find(s=>s.id===symbol);if(!stock)return null;
 return {...detail,data:{...data,id:symbol,name:stock.name,market:stock.market,bars,source:data?.datasets?.rawPrice?.source||data.source,historyFallback:'published-detail-raw-price'}};
}
import {stockSecondaryDatasets,STOCK_ANALYSIS_CONTRACT,MARKET_READER_SOURCE_ID,MARKET_READER_CLIENT_ID,MARKET_READER_PATH,MARKET_READER_VERSION,resourceValid,symbolResource,readerMac,macEqual,readerRequestText,MarketReaderError,readerError,type MarketResource} from './market-reader-protocol';
/** SELECT-only published data plus optional pinned official dated reference GET; no writes or background tasks. */
async function onlineStoredStatus(){
 const db=(readerEnv as any).DB,states=[];
 for(const dataset of ['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx']){const prefix=(dataset.startsWith('price:')?'official-price-day:':'institutional-history:market:')+dataset.split(':')[1]+':';const row=db?((await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? ORDER BY data_date DESC LIMIT 3').bind(prefix,prefix+'\uffff').all()).results||[])[0]:null;states.push({dataset,status:'retained',effectiveTradeDate:row?.data_date||null,lastSuccessAt:row?.updated_at||null,source:dataset.split(':')[1],completeness:'partial'});}
 return {timezone:'Asia/Taipei',states,latestEffectiveTradeDate:states.filter(s=>s.dataset.startsWith('price:')).map(s=>s.effectiveTradeDate).filter(Boolean).sort().at(-1)||null};
}
async function retainedTpexQuote(symbol:string){
 const stock=catalog.stocks.find(s=>s.id===symbol);if(stock?.market!=='上櫃')return null;
 const heatmap=await readFullHeatmap(null,{markets:['TPEx']}),row=heatmap?.stocks?.find((r:any)=>r.symbol===symbol);if(!row)return null;
 let quote=tpexHeatmapQuote(row,symbol);try{quote=await referenceTpexQuote(quote);}catch{}return quote;
}
const secondaryReady=new Map<string,{at:number;detail:Record<string,unknown>}>();
const tpexQuoteTasks=new Map<string,{until:number;task:Promise<any>}>();
async function stockQuoteRead(symbol:string,fresh=false){
 const stock=catalog.stocks.find(s=>s.id===symbol)!;
 if(stock.market!=='上櫃'){const live=await officialOnline('price','TWSE',fresh),head=(await nativePublicationVersions('price:TWSE'))[0];if(head&&(!live.publication||head.tradeDate>=live.publication.date)){const quote=await nativeQuoteAfter(symbol,'1900-01-01');if(quote)return {quote,online:{...live.online,mode:'verified-published',tradeDate:quote.tradeDate,persisted:true,publication:quote.publication}};}return onlineStockResult(live,symbol);}
 const key=symbol,hit=tpexQuoteTasks.get(key);if(hit&&hit.until>Date.now())return hit.task.then(value=>{const online={...value.online,mode:'quote-memory-cache',networkSucceeded:false};return {...value,online,quote:{...value.quote,onlineSource:online}};});
 const entry={until:Date.now()+30000,task:null as any};let alternativeFailure:ReturnType<typeof tpexReadFailure>|null=null;
 entry.task=resolveTpexStockQuote(symbol,{
  online:async()=>{const value=onlineStockResult(await officialOnline('price','TPEx',fresh),symbol);if(!value.quote&&personalFinmindAllowed()&&/^(?:OFFICIAL_REDIRECT_ERROR_PAGE|OFFICIAL_RESPONSE_HTML|OFFICIAL_(?:ONLINE_|PUBLIC_)?HTTP_(?:403|500|502|503|504)|OFFICIAL_(?:ONLINE|PUBLIC)_(?:TIMEOUT|BODY_TIMEOUT|NETWORK_OR_PARSE_ERROR))$/.test(value.online?.errorCode||''))try{const quote=await personalFinmindQuote(symbol);return {quote,online:quote.onlineSource};}catch(e){alternativeFailure=tpexReadFailure(e,'personal-finmind');try{const quote=await personalOtcQuote(symbol);return {quote,online:quote.onlineSource};}catch(vendor){alternativeFailure=tpexReadFailure(vendor,'personal-otc');}console.warn(JSON.stringify({event:'personal_finmind_quote_failed',symbol,...alternativeFailure,persisted:false}));}return value;},
  monthly:()=>tpexMonthlyQuote(symbol,stock.name),native:()=>nativeQuoteAfter(symbol,'1900-01-01'),retained:()=>retainedTpexQuote(symbol),
 }).catch(async e=>{if(alternativeFailure){e.attempts=[...(e.attempts||[]),alternativeFailure];e.datasetFailures=e.attempts;}entry.until=Date.now()+15000;throw e;});
 if(tpexQuoteTasks.size>=32)tpexQuoteTasks.delete(tpexQuoteTasks.keys().next().value!);tpexQuoteTasks.set(key,entry);return entry.task;
}
async function safeStockQuoteRead(symbol:string,fresh=false){try{return await stockQuoteRead(symbol,fresh);}catch(e){if(catalog.stocks.find(s=>s.id===symbol)?.market!=='上櫃')return {quote:null,online:{errorCode:'TWSE_SOURCE_UNAVAILABLE',httpStatus:null,networkSucceeded:false,mode:'unavailable'},attempts:[]};const failure=tpexReadFailure(e,'quote:TPEx');return {quote:null,online:{errorCode:failure.errorCode,httpStatus:failure.httpStatus,networkSucceeded:false,mode:'unavailable'},attempts:(e as any).attempts||[]};}}
async function safePublishedStock(symbol:string){try{const saved=await publishedStockSnapshot(symbol);if(saved&&catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'){if(saved.data?.id!==symbol||saved.data?.market!=='上櫃')throw Error('TPEX_RETAINED_STOCK_IDENTITY_INVALID');trustedAnalysisHistory(saved.data.bars,symbol,'上櫃');}return saved;}catch(e){console.warn(JSON.stringify({event:'stock_retained_cache_unavailable',symbol,...tpexReadFailure(e,'read-only-cache'),persisted:false}));return null;}}
// Both API shapes share one publication. T86 corrections are already part
// of the NAS audit. Do not re-fetch a live day or splice retained D1 rows.
async function currentInstitutional(symbol:string,market:'上市'|'上櫃'){
 const value=await nasInstitutional(symbol,market);
 if(!value)throw new MarketReaderError('STOCK_INSTITUTIONAL_NOT_PUBLISHED',503);
 return value;
}
async function institutionalResource(symbol:string,market:'上市'|'上櫃',options:URLSearchParams){
 const before=options.get('before'),dates=options.get('dates')?.split(',');
 const invalid=()=>new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(before&&!validDate(before)||dates&&(before!==null||dates.length>4||new Set(dates).size!==dates.length||
    dates.some(d=>!validDate(d))))throw invalid();
 const value=await currentInstitutional(symbol,market);
 const {asOf,days,calendarDates:calendar,generationId,marginEstimate,marginGeneration,marginTargetDate,marginAvailability}=value;
 const status=value.complete?'ok':'partial';
 const common={symbol,market:market==='上市'?'TWSE':'TPEx',generationId,marginEstimate,marginGeneration,marginTargetDate,marginAvailability,status};
 if(before!==null||dates){
  if(before&&(before<calendar[0]||before>asOf)||dates?.some(d=>!calendar.includes(d)))throw invalid();
  const pageDates=(dates||calendar.filter(d=>!before||d<=before).slice(-4)).sort().reverse();
  const nextBefore=calendar[calendar.indexOf(pageDates.at(-1)!)-1]??null;
  const coverage=value.windows.map(({period,expectedDates,dates,missingDates,complete})=>
   ({period,expectedDates,actualDates:dates,missingDates,complete}));
  const history={symbol,market,through:asOf,generationId,coverage,days:days.filter(d=>pageDates.includes(d.date)),
   retainedDays:days,calendarDates:calendar,calendarVerified:true,calendarBasis:value.calendarBasis,
   calendarSources:[value.source],pageDates,nextBefore,errors:[],sourceChecks:[],unit:'shares',persisted:false,publicationComplete:true};
  return {data:{...common,history},effectiveDate:asOf,snapshotUpdatedAt:null};
 }
 const day=days.find(row=>row.date===asOf);
 const data=day?{date:day.date,foreignNet:day.foreign/1000,trustNet:day.trust/1000,dealerNet:day.dealer/1000,
  institutionalTotal:day.total/1000,source:value.source,status}:null;
 return {data:{...common,data,history:value,r2:value.r2Diagnostic},effectiveDate:asOf,snapshotUpdatedAt:null};
}
async function pagesStockSecondary(symbol:string,market:'上市'|'上櫃',requested:string,refresh=false){
 if(!stockSecondaryDatasets.some(key=>key===requested))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const date=latestCompletedDate();
 const dataset=(value:any,source:string,dataDate:string|null)=>({value,source,dataDate,status:'ready',validation:{valid:true}});
 let fields:Record<string,unknown>;
 if(requested==='valuation'){
  const valuation=await pagesStockValuation(symbol,market),dataDate=[valuation.pe?.dataDate,valuation.pb?.dataDate,valuation.yield?.dataDate].filter(Boolean).sort().at(-1)||null;
  if(!assertValuationAvailable(valuation))throw new MarketReaderError('STOCK_VALUATION_UNAVAILABLE');
  fields={valuation,valuationDate:dataDate,datasets:{valuation:dataset(valuation,valuation.pe?.source||valuation.pb?.source||valuation.yield?.source,dataDate)}};
 }else if(requested==='company'){
  const profile=await officialCompanyProfile(symbol,market);
  fields={company:profile,industry:profile.industry,datasets:{companyProfile:dataset(profile,profile.source,profile.dataDate)}};
 }else if(requested==='institutional'){
  const {marginEstimate,marginAvailability,marginGeneration,marginTargetDate,...institutional}=await currentInstitutional(symbol,market);
  const last=institutional.days.at(-1)?.date??null;
  fields={marginEstimate,marginAvailability,marginGeneration,marginTargetDate,
   institutionalHistory:institutional.days,institutionalDataDate:last,institutionalCalendar:institutional.calendarDates,
   institutionalGeneration:institutional.generationId,officialInstitutionalReconciledDate:null,
   datasets:{institutional:dataset(institutional,institutional.source,last)}};
 }else if(requested==='growth-valuation'){
  fields={growthValuation:await readStockGrowthValuation(symbol,market,date,refresh)};
 }else if(requested==='financials'){
  const code=market==='上櫃'?'TPEx':'TWSE';
  const published=await readNasFinancialStock(symbol,code,refresh,60).catch(()=>null);
  const financialReport=published?.financialReport??await stockFinancialReport(symbol,code).catch(()=>null);
  fields={...published,financialReport};
 }else{
  fields=await readStockEtfEvidence(symbol,market,date);
 }
 return {data:{id:symbol,market,secondaryDataset:requested,...fields},effectiveDate:date,snapshotUpdatedAt:null};
}
function assertValuationAvailable(value:any){
 return ['pe','pb','yield'].some(k=>Number.isFinite(value?.[k]?.value))||!!value?.epsMetric;
}
function initialPublishedQuoteMatches(quote:any,last:any,date:string){
 return quote?.provider==='nas-r2'&&quote.canonical===true&&!quote.stale&&quote.tradeDate===date&&last?.close>0&&Math.abs(last.close-quote.price)<.005;
}
/** Pages individual-stock routes. Read one published quote and one stock's
 * retained history. Explicit refresh can use a single market-specific vendor. */
export async function pagesStockResource(resource:MarketResource,symbol:string,options:URLSearchParams){
 if(resource==='institutional'&&isEtfSymbol(symbol)&&!options.has('before')&&!options.has('dates')){
  if(!catalog.stocks.some(s=>s.id===symbol))await registerNasEtfs();
  const market=catalog.stocks.find(s=>s.id===symbol)?.market;
  if(market==='上市'||market==='上櫃'){
   const daily=await readNasDailyPublication(symbol,market==='上市'?'TWSE':'TPEx',options.get('refresh')==='1');
   const last=daily?.institutional.at(-1);
   if(last){
    const source=last.source,history={days:daily!.institutional,asOf:last.date,source,unit:'shares',generationId:daily!.generationId};
    const data={date:last.date,foreignNet:last.foreign/1000,trustNet:last.trust/1000,dealerNet:last.dealer/1000,
     institutionalTotal:last.total/1000,source,status:'partial'};
    return {data:{symbol,market,data,history,status:'partial'},effectiveDate:last.date,snapshotUpdatedAt:null};
   }
  }
 }
 if(resource==='news'){
  const data=await pagesStockNews(symbol);
  return {data,effectiveDate:data.news[0]?.date?.slice(0,10)||null,snapshotUpdatedAt:data.snapshotUpdatedAt};
 }
 if(!['stock','summary','quote','history','secondary'].includes(resource))return publishedMarketResource(resource,symbol,options);
 if(isEtfSymbol(symbol)&&!catalog.stocks.some(s=>s.id===symbol))await registerNasEtfs();
 const stock=catalog.stocks.find(s=>s.id===symbol);
 if(!stock||stock.market!=='上市'&&stock.market!=='上櫃')throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);
 const market=stock.market,force=options.get('refresh')==='1',listedEtf=isListedEtfPriceSymbol(symbol,market),targetDate=latestCompletedDate();
 if(resource==='secondary'&&options.has('dataset'))return pagesStockSecondary(symbol,market,options.get('dataset')||'',force);
 const isEtf=isEtfSymbol(symbol),readsBars=['stock','secondary','history'].includes(resource);
 const daily=await readNasDailyPublication(symbol,market==='上市'?'TWSE':'TPEx',force,readsBars).catch(()=>null);
 const extend=resource==='history'&&options.get('extend')==='1';
 const adjustedRequested=resource==='history'&&options.get('adjusted')==='1';
 const dailyBars=daily?.bars||[];
 const [saved,publication]=await Promise.all([
  dailyBars.length||resource==='quote'||resource==='summary'?null:safePublishedStock(symbol),
  daily?.quote||resource==='history'&&options.get('recordHistory')!=='1'?null:readNasStockPublication(symbol,market,force,resource==='stock'||resource==='summary').catch(()=>null),
 ]);
 const dailyTechnical=daily?.dailyTechnical||publication?.dailyTechnical||null;
 const publishedDaily=daily?.generationId?{dailyGeneration:daily.generationId,dailyTradeDate:daily.targetTradeDate}:{};
 const etfInstitutional=isEtf&&daily?.institutional.length?{
  institutionalHistory:daily.institutional,institutionalDataDate:daily.institutional.at(-1)?.date,
  institutionalSource:'NAS R2 / '+market,
 }:{};
 const publishedQuote=daily?.quote||publication?.quote;
 const revenueHistory=publication?.revenueHistory;
 const publishedRevenue=revenueHistory?.length?{revenueHistory}:{};
 const valuationSeed=resource==='stock'||resource==='summary'?retainedOfficialValuation(symbol,market):null;
 let quote=publishedQuote,base=saved?.data,updatedAt=Date.parse(quote?.fetchedAt||'')||saved?.updatedAt||null;
 let bars:any[]=[],adjusted:any=null,revision:any=null;
 let adjustmentReason:string|null=null;
 let recentOfficialRange:{from:string;through:string;count:number}|null=null;
 function history(raw:any[],candidate:any,version:any){
  bars=trustedAnalysisHistory(raw,symbol,market);
  const window=adjustedWindow(bars,{adjusted:candidate,revision:version},symbol,market);
  adjusted=window?.adjusted||null;
  revision=window?.revision||null;
 }
 if(base?.id===symbol&&base.market===market&&base.bars?.length)try{history(base.bars,base.adjustedBars,base.adjustmentVersion);}catch{base=null;bars=[];}
 if(dailyBars.length){
  const first=dailyBars[0].date;
  const vendor=extend||adjustedRequested?await pagesYahooDailyHistory(symbol,market,force).catch(()=>null):null;
  const older=extend&&vendor?vendor.bars.filter(row=>row.date<first).map(row=>({...row,volumeBasis:'yahoo'})):[];
  const raw=[...older,...dailyBars];
  const aligned=vendor?.adjusted?alignYahooFactors(raw,vendor,symbol,market):null;
  try{history(raw,aligned,vendor?.adjustmentVersion);}catch{}
  if(adjustedRequested&&!adjusted)adjustmentReason=!vendor?'PROVIDER_UNAVAILABLE':
   !vendor.adjusted?vendor.adjustmentTrace.reason:'ADJUSTED_RAW_MISMATCH';
 }else if(!daily?.quote&&listedEtf){
  const readsHistory=resource==='stock'||resource==='secondary'||resource==='history';
  const needsEtfBars=readsHistory&&(force||bars.length<60||bars.at(-1).date<targetDate);
  const needsEtfQuote=resource!=='history'&&(!quote||quote.tradeDate<targetDate);
  const [official,vendor]=await Promise.all([
   needsEtfQuote?listedEtfClosingQuote(symbol,stock.name,targetDate).catch(()=>null):null,
   needsEtfBars||needsEtfQuote?pagesYahooDailyHistory(symbol,market,force).catch(()=>null):null,
  ]);
  if(official&&(!quote||official.tradeDate>=quote.tradeDate))quote=official;
  if(vendor){
   const vendorDate=vendor.bars.at(-1)?.date;
   if(needsEtfBars&&vendorDate&&vendor.bars.length>=bars.length&&vendorDate>=(bars.at(-1)?.date||'')){
    try{history(vendor.bars,vendor.adjusted,vendor.adjustmentVersion);updatedAt=Date.parse(vendor.quote.fetchedAt)||updatedAt;}catch{}
   }
   // A quote and the history can originate from different providers. Do not splice their volume
   // series, relabel a vendor quote as exchange data, or sell a retained chart as current.
   if(resource!=='history'&&(!quote||vendor.quote.tradeDate>quote.tradeDate))
    quote={...vendor.quote,source:'Yahoo Finance 日線（備援，可能延遲）',fallbackUsed:true,stale:vendor.quote.tradeDate<targetDate};
  }
  if(needsEtfBars&&bars.at(-1)?.date!==targetDate&&(resource==='history'||official?.tradeDate===targetDate)){
   const officialBars=await listedEtfRecentHistory(symbol,targetDate).catch(()=>null);
   const last=officialBars?.at(-1);
   if(last&&(!official||last.close===official.price&&last.volume===official.volume)){
    try{history(officialBars!,adjusted,revision);updatedAt=Date.now();
     recentOfficialRange={from:bars[0].date,through:bars.at(-1).date,count:bars.length};
    }catch{}
   }
  }
 }else if(resource==='history'&&(extend||adjustedRequested||force||!bars.length||bars.at(-1).date<targetDate)||
            force&&resource!=='history'&&(!quote||quote.tradeDate<targetDate)&&!daily?.quote){
  try{
   const detail=await pagesYahooDailyHistory(symbol,market,force);
   const vendorDate=detail.bars.at(-1)?.date;
   if((resource==='history'||resource==='stock'||resource==='secondary')&&vendorDate&&vendorDate>=(bars.at(-1)?.date||''))history(detail.bars,detail.adjusted,detail.adjustmentVersion);
   if(!quote||detail.quote.tradeDate>quote.tradeDate)quote=detail.quote;
   updatedAt=Date.now();
  }catch{
   if((force&&!adjustedRequested)||!bars.length||resource!=='history')throw new MarketReaderError(resource==='history'?'STOCK_DAILY_HISTORY_UNAVAILABLE':market==='上市'?'TWSE_STOCK_REFRESH_UNAVAILABLE':'TPEX_STOCK_REFRESH_UNAVAILABLE');
  }
 }
 if(resource==='history'){
  const latest=bars.at(-1)?.date;
  if(!latest)throw new MarketReaderError('MARKET_READER_HISTORY_NOT_PUBLISHED');
  const data={...publishedDaily,extensionRequested:extend,latestOfficialQuote:daily?.quote||null,symbol,market,raw:bars,adjusted,adjustmentVersion:revision,latestDataDate:latest,adjustedLatestDataDate:adjusted?.at(-1)?.date||null,
   ...(adjustmentReason?{adjustmentReason}:{}),adjustmentStatus:adjusted?'VALIDATED':'DATA_UNAVAILABLE',adjustmentCompleteness:adjusted?.length===bars.length?'complete':'partial',priceCalendar:base?.priceCalendar,gapBasis:base?.gapBasis,...(recentOfficialRange?{recentOfficialRange}:{})};
  assertReaderHistory(data,symbol);
  const historyRecordable=options.get('recordHistory')==='1'&&bars.length>=60&&initialPublishedQuoteMatches(publishedQuote,bars.at(-1),latest);
  return {data,effectiveDate:latest,snapshotUpdatedAt:updatedAt,historyRecordable};
 }
 if(resource==='quote'){
  if(!quote)throw new MarketReaderError('R2_STOCK_QUOTE_UNAVAILABLE');
  return {data:quote,effectiveDate:quote.tradeDate,snapshotUpdatedAt:Date.parse(quote.fetchedAt||'')||updatedAt};
 }
 const completedPublication=resource==='stock'&&quote&&completeR2StockAnalysis({id:symbol,market,quote,dailyTechnical},symbol,market,quote.tradeDate);
 if(completedPublication){
  const analysis=bars.length?analyze(bars,symbol):null;
  const data=withStockAnalysisData({...base,...publishedRevenue,...publishedDaily,...etfInstitutional,valuation:base?.valuation||valuationSeed,id:symbol,name:stock.name,market,bars:analysis?bars:[],adjustedBars:adjusted,adjustmentVersion:revision,
   quote,latestOfficialQuote:quote,dailyTechnical,analysis,summaryOnly:!analysis,priceDataDate:quote.tradeDate,source:quote.source});
  return {data:{...data,analysisStatus:'partial',analysisChargeable:true},effectiveDate:quote.tradeDate,snapshotUpdatedAt:Date.parse(quote.fetchedAt||'')||updatedAt};
 }
 if(bars.length>=60&&(resource==='stock'||resource==='secondary')){
  const date=bars.at(-1).date;
  const data=withStockAnalysisData({...base,...publishedRevenue,...publishedDaily,...etfInstitutional,valuation:base?.valuation||valuationSeed,id:symbol,name:stock.name,market,bars,adjustedBars:adjusted,adjustmentVersion:revision,
   analysis:analyze(bars,symbol),dailyTechnical,quote,latestOfficialQuote:quote,summaryOnly:false,secondaryPending:false,needsRevalidation:false,
   ...(listedEtf?{rawPriceStale:date<targetDate,source:bars.at(-1).source,priceDataDate:date,recentOfficialRange}:{})});
  return {data,effectiveDate:date,snapshotUpdatedAt:updatedAt};
 }
 if(!quote)throw new MarketReaderError('R2_STOCK_QUOTE_UNAVAILABLE');
 const data=withStockAnalysisData({id:symbol,name:quote.name||stock.name,market,bars:[],quote,latestOfficialQuote:quote,...publishedRevenue,...publishedDaily,...etfInstitutional,valuation:valuationSeed,
  summaryOnly:true,analysis:null,dailyTechnical,source:quote.source,priceDataDate:quote.tradeDate});
 return {data,effectiveDate:quote.tradeDate,snapshotUpdatedAt:Date.parse(quote.fetchedAt||'')||updatedAt};
}
// Keep one last successful, public, two-market view per isolate. Never retain
// an empty response, member data or a mixture of live and fallback markets.
let lastFlow:any=null;
function flowDate(view:any):string|null{
 const date=view?.institutionalDate??view?.dataDate??view?.date;
 if(!validDate(date)||date>latestCompletedDate()||!Array.isArray(view?.rows)||!view.rows.length)return null;
 return view.rows.every((r:any)=>r?.id!=null)?date:null;
}
async function retainedFlow(key:string,markets:('TWSE'|'TPEx')[]){
 let saved=markets.length===2?lastFlow:null;
 // Locked Pages has no market snapshot DB. Never touch its member binding.
 const env=marketReaderEnvironment();
 if(env.STOCK_LENS_MODE!=='unlocked'||!env.DB)return saved;
 const alternate=key.includes(':summary:')?key.replace(':summary:',':history:'):key.replace(':history:',':summary:');
 for(const path of [key,alternate]){
  const stored=await readSnapshot<any>(path,true).catch(()=>null);
  if(!stored?.data)continue;
  const candidate={...stored.data,dataDate:stored.data.dataDate??stored.data.date??stored.dataDate};
  const date=flowDate(candidate);
  if(date&&date>(flowDate(saved)??''))saved=candidate;
 }
 const native=await nativeInstitutionalView(saved,markets).catch(()=>null);
 return (flowDate(native)??'')>=(flowDate(saved)??'')?native:saved;
}
async function marketFlowResource(key:string,fresh:boolean){
 const live=await onlineFlow(null,fresh,markets=>retainedFlow(key,markets));
 const date=flowDate(live);
 const sources=live.onlineSources;
 if(!date){
  const data={empty:true,status:'unavailable',stale:false,updatePending:true,unavailableReason:'暫無可用法人快照',
   source:'TWSE / TPEx',date:null,dataDate:null,institutionalDate:null,twseInstitutionalDate:null,tpexDate:null,
   fetchedAt:null,rows:[],count:0,twseCount:0,tpexCount:0,replay:[],sectorFrames:[],anomalies:[],
   historyDates:[],historyDays:0,historyComplete:false,completeness:'unavailable',onlineSources:sources};
  return {data,effectiveDate:null,snapshotUpdatedAt:null};
 }
 const stale=sources.some((s:any)=>!s.tradeDate||s.errorCode||s.mode==='stale-cache'||s.mode==='unavailable');
 const fetchedAt=live.fetchedAt??sources.map((s:any)=>s.lastSuccessAt).filter(Boolean).sort().at(-1)??null;
 const data={...live,empty:false,status:stale?'stale':'ready',stale,updatePending:stale,
  date:live.date??date,dataDate:date,institutionalDate:date,fetchedAt};
 if(!stale&&date>=(flowDate(lastFlow)??''))lastFlow=data;
 return {data,effectiveDate:date,snapshotUpdatedAt:fetchedAt};
}
export async function publishedMarketResource(resource:MarketResource,symbol:string,options:URLSearchParams=new URLSearchParams()){
 if(resource==='dashboard'&&options.get('screen')==='gooaye'){
  const {gooayeSymbol}=analyticsReaderOptions(resource,options);
  const data=await getGooayeMentions(gooayeSymbol);
  return {data,effectiveDate:null,snapshotUpdatedAt:null};
 }
 if(resource==='dashboard'){const parsed=analyticsReaderOptions(resource,options);if(isNewsScreen(parsed.screen)){
  const response=await publishedNewsResponse(parsed.screen);
  if(!response.ok)throw new MarketReaderError('NEWS_NOT_AVAILABLE',response.status);
  const data=await response.json();
  return {data,effectiveDate:data.targetTradeDate,snapshotUpdatedAt:Date.parse(data.generatedAt)};
 }if(parsed.screen){const data=await smartScreenRead(parsed.screen,parsed.dates??parsed.date,parsed.months,parsed.window==='5'?5:parsed.window==='60'?60:21,parsed.refresh==='1',parsed.cursor,parsed.generation,parsed.financialMarket,parsed.symbols);return {data,effectiveDate:data.asOf,snapshotUpdatedAt:null};}if(parsed.roots==='1'){const data=await dashboardRoots(parsed.refresh==='1');return {data,effectiveDate:data.snapshot.date,snapshotUpdatedAt:null};}if(parsed.meta==='1'){const data=await dashboardGeneration();return {data,effectiveDate:data.tradeDate,snapshotUpdatedAt:null};}const data=await dashboardBatch(Number(parsed.cursor||0),parsed.generation||'',parsed.refresh==='1',parsed.lean==='1').catch(error=>{if(error instanceof Error&&error.message==='DASHBOARD_GENERATION_CHANGED')throw new MarketReaderError('DASHBOARD_GENERATION_CHANGED',409);throw error;});return {data,effectiveDate:data.analytics?.tradeDate||data.snapshot?.date||null,snapshotUpdatedAt:null};}
 if(resource==='market-summary'){const parsed=analyticsReaderOptions(resource,options),data=await readCachedTodayMarketSummary(parsed.date||latestCompletedDate(),parsed.refresh==='1');return {data,effectiveDate:data.index?.date||null,snapshotUpdatedAt:null};}
 if(resource==='heatmap')try{const data=await readNasMarketSnapshot(options.get('refresh')==='1');return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:Date.parse(data.fetchedAt)};}catch{}
 if(options.has('timeframe')&&(resource!=='intraday'||!['5','15','60'].includes(options.get('timeframe')!)))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(resource==='intraday'&&options.get('timeframe')==='5'){
  const stock=catalog.stocks.find(item=>item.id===symbol);
  if(!stock)throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);
  const data=await publishedIntraday(symbol,stock.market,null,5,options.get('refresh')==='1',options.get('published')==='1');
  return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:Date.parse(data.fetchedAt)};
 }
 const fresh=options.get('refresh')==='1';let quoteAttempt:any=null;
 if(resource==='institutional'&&/^[1-9]\d{3}$/.test(symbol)){
  const market=catalog.stocks.find(s=>s.id===symbol)?.market;
  if(market!=='上市'&&market!=='上櫃')throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);
  return institutionalResource(symbol,market,options);
 }
 if(personalFinmindAllowed()&&catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'&&['stock','secondary','summary','quote','history','institutional'].includes(resource))return personalOtcResource(resource,symbol,options).catch((e:unknown)=>{const code=e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'OTC_DATA_UNAVAILABLE',error=new MarketReaderError(code,503),failures=(e as {failures?:{source:string;code:string}[]})?.failures;error.datasetFailures=failures?.map(f=>({dataset:'rawPrice:'+f.source,errorCode:f.code,httpStatus:Number(f.code.match(/HTTP_(\d{3})/)?.[1])||null}));throw error;});
 const key=resource==='heatmap'?`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`
 :resource.startsWith('flow-')?`market-flow:${resource==='flow-summary'?'summary':'history'}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1:leaders-v2`
 :resource==='star-map'?'star-map:complete:v2':resource==='intraday'?(options.get('timeframe')==='15'?'intraday15:':'intraday60:')+symbol
 :resource==='quote'?'live-quote:'+symbol:'stock:'+symbol;
 if(resource==='revenue'){const stock=catalog.stocks.find(s=>s.id===symbol);if(!stock)throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);const anchor=options.get('anchor')||undefined,months=options.has('months')?options.get('months')!.split(','):undefined;if(options.has('months')&&!anchor)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);const data=await officialRevenuePage(symbol,stock.market,anchor,months);return {data,effectiveDate:data.anchor,snapshotUpdatedAt:null};}
 if(resource==='search'){await Promise.all([refreshPersonalStockUniverse(),registerNasEtfs()]);return {data:{stocks:catalog.stocks,partial:false,source:'source-controlled catalogue / FinMind stock identities'},effectiveDate:null,snapshotUpdatedAt:null};}
 if(resource==='status'){
  const [statusData,officialAnalysis,nasR2,...online]=await Promise.all([onlineStoredStatus(),officialAnalysisStatus(),nasInstitutionalReadiness(),...(['TWSE','TPEx'] as const).flatMap(market=>[officialOnline('price',market,fresh),officialOnline('institutional',market,fresh)])]);
  const publicationChecks=await Promise.all((['price:TWSE','institutional:TWSE'] as const).map(async dataset=>{try{return {dataset,versions:await nativePublicationVersions(dataset),errorCode:null};}catch{return {dataset,versions:[],errorCode:'NATIVE_PUBLICATION_UNAVAILABLE'};}}));const publishedDatasets=publicationChecks.flatMap(p=>p.versions);const data:any={...statusData,officialAnalysis,nasR2,publishedDatasets,publishedErrors:publicationChecks.filter(p=>p.errorCode).map(({dataset,errorCode})=>({dataset,errorCode})),nativePersistence:{protocol:'source-native-update-v1',enabled:(marketReaderEnvironment() as any).SOURCE_UPDATER_ENABLED==='1',requiresOwner:true,continuesAfterClose:false},publishedDates:{marketPriceDay:publishedDatasets.find(p=>p.dataset==='price:TWSE')?.tradeDate||null,institutionalDay:publishedDatasets.find(p=>p.dataset==='institutional:TWSE')?.tradeDate||null,stockHistory:null},historicalPersistence:'published-days-only'};data.officialOnline=online.map((r:any)=>r.online);data.updateAvailability=publicUpdateAvailability(publishedDatasets,data.officialOnline,(marketReaderEnvironment() as any).SOURCE_UPDATER_ENABLED==='1');data.latestOnlineTradeDate=online.flatMap((r:any)=>r.publication?.date?[r.publication.date]:[]).sort().at(-1)||null;
  return {data:{...data,remoteMarket:{enabled:false,status:'disabled'}},effectiveDate:null,snapshotUpdatedAt:null};
 }
 if(resource==='quote'&&catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'){
  const live=await safeStockQuoteRead(symbol,fresh);if(live.quote)return {data:live.quote,effectiveDate:live.quote.tradeDate,snapshotUpdatedAt:live.quote.fetchedAt};
  throw Object.assign(new MarketReaderError(live.online.errorCode||'TPEX_QUOTE_NOT_PUBLISHED',503,live.online.httpStatus||null),{datasetFailures:live.attempts});
 }
 if(resource==='quote'){
  const identity=catalog.stocks.find(s=>s.id===symbol);
  if(identity&&isListedEtfPriceSymbol(symbol,identity.market)){
   const quote=await listedEtfClosingQuote(symbol,identity.name).catch(()=>null);
   if(quote)return {data:quote,effectiveDate:quote.tradeDate,snapshotUpdatedAt:Date.parse(quote.fetchedAt)};
  }
  if((await nativePublicationVersions('price:TWSE')).length){const current=await stockQuoteRead(symbol,fresh);if(current.quote)return {data:current.quote,effectiveDate:current.quote.tradeDate,snapshotUpdatedAt:current.quote.fetchedAt};}
  const live=await officialOnline('price','TWSE',fresh);quoteAttempt=onlineStockResult(live,symbol).online;
  if(live.publication&&live.publication.date>=(await nativeMarketDate('TWSE')||'')){const q=onlineStockResult(live,symbol).quote;if(q)return {data:q,effectiveDate:q.tradeDate,snapshotUpdatedAt:q.fetchedAt};}
  const retained=await readSnapshot<any>(key),native=await nativeQuoteAfter(symbol,retained?.data?.tradeDate||'1900-01-01');
  if(native)return {data:{...native,onlineSource:{...quoteAttempt,mode:'historical-cache',networkSucceeded:false}},effectiveDate:native.tradeDate,snapshotUpdatedAt:native.fetchedAt};
 }
 if(resource==='summary'){
  const stock=catalog.stocks.find(s=>s.id===symbol),saved=await safePublishedStock(symbol);
  let bars:any[]=[];if(saved?.data?.id===symbol)try{bars=trustedAnalysisHistory(saved.data.bars,symbol,stock!.market).slice(-2);}catch{}
  let quote:any=null,errorCode:string|null=null;
  const online=await safeStockQuoteRead(symbol,fresh);if(online.quote)quote=online.quote;else errorCode=online.online.errorCode;

  if(!quote&&stock?.market!=='上櫃')try{quote=await nativeQuoteAfter(symbol,bars.at(-1)?.date||'1900-01-01');}catch{if(!errorCode)errorCode='NATIVE_PUBLICATION_UNAVAILABLE';}
  if(!bars.length&&!quote)throw new MarketReaderError(errorCode||online.online.errorCode||'MARKET_READER_CORE_INPUT_MISSING',503,online.online.httpStatus||null);
  const data=withStockAnalysisData({id:symbol,name:stock?.name,market:stock?.market,source:saved?.data?.source,bars,quote,latestOfficialQuote:quote,priceDataDate:bars.at(-1)?.date||null,latestPriceDate:quote?.tradeDate||null,remoteReadError:errorCode,onlineSource:online.online,summaryOnly:true});
  return {data,effectiveDate:quote?.tradeDate||bars.at(-1)?.date,snapshotUpdatedAt:saved?.updatedAt||null};
 }
 if(resource==='news'){const data=await readStockNews(symbol);return {data:{...data,needsRefresh:false},effectiveDate:data.news?.[0]?.publishedAt?.slice(0,10)||null,snapshotUpdatedAt:data.snapshotUpdatedAt};}
 if(resource==='peer-pe'){const data=await readPeerPe(symbol);return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:null};}
 if(resource==='anomalies'){const {rows,...data}=await readAnomalySummary();return {data,effectiveDate:data.tradeDate,snapshotUpdatedAt:null};}
 if(resource==='institutional'){
  if(options.has('before')||options.has('dates')){if(options.has('before')&&options.has('dates'))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);const stock=catalog.stocks.find(s=>s.id===symbol)!;const page=await officialInstitutionalPage(symbol,stock.market,latestCompletedDate(),options.get('before')||undefined,options.has('dates')?options.get('dates')!.split(','):undefined);return {data:{symbol,market:stock.market==='上市'?'TWSE':'TPEx',history:page,status:page.errors.length?'partial':'ok'},effectiveDate:page.through,snapshotUpdatedAt:null};}
  const market=catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?'TPEx':'TWSE',live=await officialOnline('institutional',market,fresh),row=live.publication?.rows.find((r:any)=>r.id===symbol);
  const stored=market==='TWSE'?await nativeInstitutionalStock(symbol):null;if(stored&&(!row||stored.publication.tradeDate>=row.date)){const r=stored.row,history=await readInstitutionalStock(symbol);return {data:{symbol,market,data:{date:r.date,foreignNet:r.foreign/1000,trustNet:r.trust/1000,dealerNet:r.dealer/1000,institutionalTotal:r.total/1000,source:r.source,status:'ok'},history,publication:stored.publication,status:'ok',onlineSource:{...live.online,mode:'verified-published',persisted:true}},effectiveDate:r.date,snapshotUpdatedAt:stored.publication.publishedAt};}
  if(row){const history=await onlineInstitutionalHistory(symbol,market==='TWSE'?'上市':'上櫃',row.date);const data={date:row.date,foreignNet:row.foreign/1000,trustNet:row.trust/1000,dealerNet:row.dealer/1000,institutionalTotal:row.total/1000,source:row.source,status:'ok'};return {data:{symbol,market,data,history,status:'ok',onlineSource:live.online},effectiveDate:row.date,snapshotUpdatedAt:live.publication!.fetchedAt};}
  const record=await readInstitutionalStock(symbol),day=record.days.at(-1),lots=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n/1000:null;const data=day?{date:day.date,foreignNet:lots(day.foreign),trustNet:lots(day.trust),dealerSelfNet:null,dealerHedgeNet:null,dealerNet:lots(day.dealer),institutionalTotal:lots(day.total),source:record.source,status:'stale'}:null;return {data:{symbol,market,data,status:data?.status||'unavailable',onlineSource:live.online},effectiveDate:day?.date||null,snapshotUpdatedAt:null};
 }
 if(resource==='anomaly-stock'){const data=await readInstitutionalStock(symbol);return {data,effectiveDate:data.tradeDate,snapshotUpdatedAt:null};}
 if(resource==='etf'){
  const kind=options.get('kind')||'passive',selected=options.get('etf')||undefined,period=options.get('period')||undefined;
  if(!['active','passive'].includes(kind)||selected&&!/^00\d{2,4}[A-Z]?$/.test(selected)||period&&!/^\d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2}$/.test(period))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
  const [retained,officialHoldings,priceObservation]=await Promise.all([readEtf(kind as 'active'|'passive',selected,symbol||undefined,period,false,{readOnly:true}).catch(()=>null),officialEtfRead(kind,selected,fresh).catch(()=>({status:'unavailable',errorCode:'ETF_HOLDINGS_SOURCE_UNAVAILABLE'})),options.has('view')?etfPriceObservation():Promise.resolve(null)]);const data={...retained,kind,officialHoldings,priceObservation};if(!data)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');return {data,effectiveDate:null,snapshotUpdatedAt:null};
 }
 if(resource==='heatmap'){
  const otcTask=personalFinmindAllowed()?personalMisUniverse().catch(()=>null):Promise.resolve(null);
  const markets=await Promise.all([officialOnline('price','TWSE',fresh),personalFinmindAllowed()?Promise.resolve({publication:null,online:{dataset:'price:TPEx',market:'TPEx',mode:'provider-watchlist',source:'TWSE MIS OTC',errorCode:null,networkSucceeded:false,persisted:false}}):officialOnline('price','TPEx',fresh)]);
  const supplemental=await otcTask;

  const missing=(['TWSE','TPEx'] as const).filter((_,i)=>!markets[i].publication);
  const base=missing.length?await readFullHeatmap(null,{markets:missing}).catch(()=>null):null;let data=onlineHeatmap(base,markets);
  if(markets[1].online.mode==='personal-observed-subset')console.info(JSON.stringify({event:'personal_finmind_heatmap_ready',tradeDate:data.marketDates.TPEx,records:data.marketCoverage.TPEx.count,completeness:'partial',samples:data.stocks.filter((r:{market:string})=>r.market==='上櫃').map((r:{symbol:string;close:number;previousClose:number|null;changePercent:number|null})=>({symbol:r.symbol,close:r.close,previousClose:r.previousClose,changePercent:r.changePercent})),persisted:false}));
  if(supplemental?.quoteCount){data=await mergeEstimatedOtcHeatmap(data,supplemental.quotes);data.otcWatchlist={requested:supplemental.requested,available:supplemental.quoteCount,errors:supplemental.errors};data.onlineSources=(data.onlineSources||[]).map((r:Record<string,unknown>)=>r.market==='TPEx'||r.market==='上櫃'?{...r,officialSourceStatus:{errorCode:r.errorCode,httpStatus:r.httpStatus},source:supplemental.source,tradeDate:data.marketDates.TPEx,mode:supplemental.scanSucceeded?'verified-provider-watchlist':'retained-provider-book',networkSucceeded:supplemental.scanSucceeded,errorCode:supplemental.scanSucceeded?null:supplemental.errors[0]||null,completeness:'partial'}:r);}
  if(supplemental)data.otcScan={targetTradeDate:supplemental.targetTradeDate,universeCount:supplemental.universeCount,currentQuoteCount:supplemental.freshCount,missingCount:Math.max(0,supplemental.universeCount-supplemental.freshCount),requested:supplemental.requested,nextRetryAt:supplemental.nextRetryAt,cacheKind:'temporary-edge-book; not D1'};
  const otc=data.stocks.filter((r:Record<string,unknown>)=>r.market==='上櫃'||r.market==='TPEx');if(personalFinmindAllowed()&&otc.length<100){data={...data,stocks:data.stocks.filter((r:Record<string,unknown>)=>r.market!=='上櫃'&&r.market!=='TPEx'),otcCoverageInsufficient:{observed:otc.length,minimum:100,errorCode:'OTC_BROAD_COVERAGE_INSUFFICIENT'},marketCoverage:{...data.marketCoverage,TPEx:{count:0,recordCount:0,observedCount:otc.length,completeness:'unavailable',errorCode:'OTC_BROAD_COVERAGE_INSUFFICIENT'}},marketDates:{...data.marketDates,TPEx:null}};data.count=data.stocks.length;data.marketTurnover=data.stocks.reduce((n:number,r:Record<string,unknown>)=>n+Number(r.turnoverValue),0);data.actualMarketTurnover=data.marketTurnover;data.estimatedMarketTurnover=0;data.estimatedCount=0;data.containsEstimatedTurnover=false;data.containsIndicativeReferences=false;data.dataDate=Object.values(data.marketDates).filter(v=>typeof v==='string').sort().at(-1)||null;console.warn(JSON.stringify({event:'otc_broad_publication_rejected',observed:otc.length,minimum:100,persisted:false}));}
  // Both clients derive treemap tiles from stocks. Do not duplicate the full universe in signed JSON.
  delete data.tiles;
  console.info(JSON.stringify({event:'otc_heatmap_publication',records:data.marketCoverage.TPEx?.count||0,observed:data.otcCoverageInsufficient?.observed??null,minimum:100,dates:data.marketCoverage.TPEx?.dates||[],retainedCount:data.marketCoverage.TPEx?.retainedCount||0,errorCode:data.otcCoverageInsufficient?.errorCode||null,persisted:false}));
  if(!data.stocks?.length)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:data.fetchedAt};
 }
 if(resource==='flow-summary'||resource==='flow-history')return marketFlowResource(key,fresh);
 if(resource==='intraday'){const saved=await readSnapshot<any>(key,true).catch(()=>null);const data=await publishedIntraday(symbol,catalog.stocks.find(s=>s.id===symbol)!.market,saved?.data,options.get('timeframe')==='15'?15:60,fresh,options.get('published')==='1',options.get('resonance')==='1');return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:saved?.updatedAt||Date.parse(data.fetchedAt)};}
 const saved=['stock','secondary','history','diagnostics'].includes(resource)?await safePublishedStock(symbol):await readSnapshot<any>(key,true);

 let resolved=saved;
 if(!resolved&&['stock','secondary','history','diagnostics'].includes(resource)&&['上市','上櫃'].includes(catalog.stocks.find(s=>s.id===symbol)?.market||'')){
  const market=catalog.stocks.find(s=>s.id===symbol)!.market,live=await safeStockQuoteRead(symbol,fresh);let quote=live.quote;if(!quote&&market==='上市')try{quote=await nativeQuoteAfter(symbol,'1900-01-01');}catch{}
  if(!quote)throw Object.assign(new MarketReaderError(live.online.errorCode||'MARKET_READER_SNAPSHOT_MISSING',503,live.online.httpStatus||null),{datasetFailures:live.attempts});
  try{
   const bars=await (market==='上櫃'?quote.provider==='finmind-personal'?personalFinmindHistory(symbol,quote.tradeDate):quote.provider==='yahoo-personal'||quote.provider==='mis-personal'?(await personalYahooHistory(symbol)).bars:tpexOfficialHistory(symbol,quote.tradeDate):officialHistoryReadthrough(symbol,quote.tradeDate)),last=bars.at(-1)!;
   if(quote.provider!=='mis-personal'&&((['open','high','low','volume'] as const).some(k=>last[k]!==quote[k])||last.close!==quote.price))throw Error('OFFICIAL_HISTORY_QUOTE_CONFLICT');
   const stock=catalog.stocks.find(s=>s.id===symbol)!;
   resolved={data:{id:symbol,name:stock.name,market:stock.market,source:['finmind-personal','yahoo-personal','mis-personal'].includes(quote.provider)?quote.source:market==='上櫃'?'TPEx 官方月成交行情':'TWSE 官方月成交行情',bars,latestOfficialQuote:quote,latestPriceDate:quote.tradeDate,historyFallback:quote.provider==='finmind-personal'?'personal-finmind-history':['yahoo-personal','mis-personal'].includes(quote.provider)?'personal-yahoo-history':'official-monthly-read-through',historyReadThrough:{verified:true,to:quote.tradeDate,persistence:'response-only'}},dataDate:quote.tradeDate,updatedAt:Date.now(),generation:'response-only'};
  }catch(e){const code=e instanceof Error&&/^(?:OFFICIAL_HISTORY|TPEX_HISTORY|OFFICIAL_PUBLIC)_[A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_HISTORY_UNAVAILABLE';console.warn(JSON.stringify({event:'stock_history_unavailable',symbol,market,dataset:'rawPrice',errorCode:code,httpStatus:Number(code.match(/HTTP_(\d{3})/)?.[1])||null,quoteDate:quote.tradeDate,persisted:false}));if(resource==='stock'||resource==='secondary'){const data=withStockAnalysisData({id:symbol,name:catalog.stocks.find(s=>s.id===symbol)!.name,market,bars:[],quote,latestOfficialQuote:quote,summaryOnly:true,analysis:null,flowAnalysis:{...analyzeFlow([],[],'法人資料待讀取'),quoteDate:quote.tradeDate},historyReadError:code,datasetFailures:[{dataset:'rawPrice',errorCode:code,httpStatus:Number(code.match(/HTTP_(\d{3})/)?.[1])||null}],source:quote.source});const enriched=resource==='secondary'&&market==='上櫃'?await enrichOfficialAnalysis({...data,latestPriceDate:quote.tradeDate}).then(withStockAnalysisData).catch(()=>data):data;return {data:enriched,effectiveDate:quote.tradeDate,snapshotUpdatedAt:null};}throw new MarketReaderError(code);}
 }
 if(!resolved)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');
 const data=resource==='quote'?{...resolved.data,onlineSource:{...quoteAttempt,mode:'historical-cache',networkSucceeded:false}}:resolved.data;
 if(['stock','secondary','history','diagnostics'].includes(resource)){
  if(data.id!==symbol||data.market!==catalog.stocks.find(s=>s.id===symbol)?.market)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  let trusted:any;try{const bars=trustedAnalysisHistory(data.bars,symbol,data.market);trusted={...data,bars,analysis:undefined};}catch{throw new MarketReaderError('MARKET_READER_HISTORY_INVALID');}
  // Overlap independent read-only I/O with existing detail reads. Capture both
  // outcomes so an early failure cannot create an unhandled rejection.
  let detail:any;try{detail=await detailSnapshot(trusted);}catch(e){if(data.market!=='上櫃')throw e;const analysis=analyze(trusted.bars,symbol);detail={...trusted,analysis,datasets:{rawPrice:{value:trusted.bars,dataDate:trusted.bars.at(-1)?.date,validation:{valid:true},source:trusted.source},technical:{value:analysis,dataDate:trusted.bars.at(-1)?.date,validation:{valid:true}}},optionalDatasetErrors:[{dataset:'retained-secondary',errorCode:'TPEX_OPTIONAL_CACHE_UNAVAILABLE'}],analysisChargeable:false};}
  if(detail.datasets?.rawPrice?.validation?.valid===false||detail.datasets?.rawPrice?.validation?.publicationFailed)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  try{const native=await nativeQuoteAfter(symbol,detail.latestOfficialQuote?.tradeDate||detail.bars.at(-1).date);if(native){
    try{detail=await nativeHistory(detail,native);}catch(e){detail={...detail,historyReadError:e instanceof Error&&/^NATIVE_[A-Z_]+$/.test(e.message)?e.message:'NATIVE_HISTORY_UNAVAILABLE'};}
    detail={...detail,remoteMarket:undefined,latestOfficialQuote:native,latestPriceDate:native.tradeDate};
   }}catch{detail={...detail,nativeReadError:'NATIVE_PUBLICATION_UNAVAILABLE'};}
  const live=await safeStockQuoteRead(symbol,fresh),latest=live.quote;
  if(latest&&latest.tradeDate>=(detail.latestOfficialQuote?.tradeDate||detail.bars.at(-1).date)){
   if(data.market==='上櫃'&&['yahoo-personal','mis-personal'].includes(latest.provider)&&detail.bars[0]?.provider!=='yahoo-personal')try{detail=await onlineHistory(detail,latest);}catch{}
   const last=detail.bars.at(-1);if(data.market==='上櫃'&&latest.provider!=='mis-personal'&&last?.date===latest.tradeDate&&(['open','high','low','volume'].some(k=>last[k]!==latest[k])||last.close!==latest.price)){
    const errorCode='TPEX_HISTORY_QUOTE_CONFLICT';console.warn(JSON.stringify({event:'tpex_stock_history_conflict',symbol,date:latest.tradeDate,errorCode,persisted:false}));
    if(resource==='stock'||resource==='secondary'){const quoteOnly=withStockAnalysisData({id:symbol,name:data.name,market:data.market,bars:[],analysis:null,quote:latest,latestOfficialQuote:latest,summaryOnly:true,historyReadError:errorCode,source:latest.source,datasetFailures:[{dataset:'rawPrice:TPEx',errorCode,httpStatus:200}]});return {data:quoteOnly,effectiveDate:latest.tradeDate,snapshotUpdatedAt:null};}
    throw Object.assign(new MarketReaderError(errorCode),{datasetFailures:[{dataset:'rawPrice:TPEx',errorCode,httpStatus:200}]});
   }

   if(detail.bars.at(-1).date<latest.tradeDate)try{detail=await onlineHistory(detail,latest);}catch(e){detail={...detail,historyReadError:e instanceof Error&&/^OFFICIAL_ONLINE_[A-Z_]+$/.test(e.message)?e.message:'OFFICIAL_ONLINE_HISTORY_UNAVAILABLE'};}
   detail={...detail,quote:latest,latestOfficialQuote:latest,latestPriceDate:latest.tradeDate,remoteMarket:undefined,onlineSource:live.online};
  }else detail={...detail,onlineSource:live.online};
  if(data.market==='上櫃'&&!detail.flowAnalysis)detail.flowAnalysis=analyzeFlow(detail.bars,[],'法人資料待讀取');
  const personalCore=data.market==='上櫃'&&['finmind-personal','yahoo-personal','mis-personal'].includes(detail.latestOfficialQuote?.provider);
  if(personalCore&&resource==='stock')try{const inst=await onlineInstitutionalHistory(symbol,data.market,institutionalHistoryAnchor(detail)!,detail.institutionalHistory||[],detail.institutionalCalendar||[],true);if(inst.days.length){detail={...detail,institutionalHistory:inst.days,institutionalHistoryDays:inst.days.length,institutionalCalendar:inst.calendarDates,institutionalDataDate:inst.days.at(-1)!.date,flowAnalysis:analyzeFlow(detail.bars,[],'FinMind（Owner 個人研究）',new Date(),inst.days,inst.calendarDates),datasets:{...detail.datasets,institutional:{value:inst,dataDate:inst.days.at(-1)!.date,source:'FinMind（Owner 個人研究）',validation:assertDataset('institutional',inst,{symbol,market:data.market})}}};}}catch(e){detail.optionalDatasetErrors=[...(detail.optionalDatasetErrors||[]),{dataset:'institutional',errorCode:e instanceof Error&&/^[A-Z_0-9]+$/.test(e.message)?e.message:'PERSONAL_INSTITUTIONAL_UNAVAILABLE'}];}
  const secondaryKey=symbol+':'+JSON.stringify(detail.bars.at(-1));
  if(personalCore&&resource==='stock'){const warm=secondaryReady.get(secondaryKey);if(warm&&Date.now()-warm.at<180000){const core=detail;detail={...core,...warm.detail,bars:core.bars,analysis:core.analysis,quote:core.quote,latestOfficialQuote:core.latestOfficialQuote,latestPriceDate:core.latestPriceDate,onlineSource:core.onlineSource,secondaryPending:false,datasets:{...core.datasets,...warm.detail.datasets as Record<string,unknown>,rawPrice:core.datasets.rawPrice,technical:core.datasets.technical}};}else detail.secondaryPending=true;}
  if(['stock','secondary','history'].includes(resource)&&!personalCore)detail=await officialGapBasis(detail);
  if(['stock','secondary','diagnostics'].includes(resource)&&!(personalCore&&resource==='stock'))detail=await enrichOfficialAnalysis(detail);
  if(resource==='secondary')detail.secondaryPending=false;
  if(personalCore&&resource==='secondary'&&!detail.officialEnrichment?.errors?.length){if(secondaryReady.size>=16)secondaryReady.delete(secondaryReady.keys().next().value!);secondaryReady.set(secondaryKey,{at:Date.now(),detail});}
  detail=withStockAnalysisData({...detail,analysis:detail.analysis||detail.datasets?.technical?.value||null});if(detail.secondaryPending)detail.analysisChargeable=false;

  if(resource==='diagnostics'){
   const intraday=await readSnapshot<any>((options.get('timeframe')==='15'?'intraday15:':'intraday60:')+symbol),ds=detail.datasets,ready=(key:string)=>!!ds[key]?.value;
   const data={symbol,dataFlow:stockDataDiagnostics(detail,intraday?.data),decisionOverview:decisionOverview(detail),decisionState:decisionEngine(detail),rawPriceReady:ready('rawPrice'),adjustedPriceReady:!!detail.adjustedBars,valuationReady:ready('valuation'),revenueReady:ready('revenue'),companyProfileReady:ready('companyProfile'),institutionalReady:ready('institutional'),institutionalHistoryDays:detail.institutionalHistoryDays||0,newsReady:!!detail.news?.length,newsCount:detail.news?.length||0,latestRawDate:ds.rawPrice?.dataDate||null,storedRawDate:resolved.data.bars.at(-1).date,historyReadThrough:detail.historyReadThrough||null,latestAdjustedDate:detail.adjustedBars?.at(-1)?.date||null,valuationDate:ds.valuation?.dataDate||null,revenueMonth:ds.revenue?.dataDate||null,cacheStatus:'snapshot',sources:Object.fromEntries(Object.entries(ds).map(([k,v]:any)=>[k,v.source])),lastError:Object.fromEntries(Object.entries(ds).filter(([,v]:any)=>v.errorReason).map(([k,v]:any)=>[k,v.errorReason])),datasets:Object.fromEntries(Object.entries(ds).map(([k,v]:any)=>[k,{status:v.status,source:v.source,dataDate:v.dataDate,stale:v.stale,errorReason:v.errorReason,validation:v.validation}]))};
   return {data,effectiveDate:data.latestRawDate,snapshotUpdatedAt:resolved.updatedAt};
  }
  if(resource==='history'){
   if(personalFinmindAllowed()&&detail.market==='上市'&&!detail.adjustedBars?.length)try{const vendor=await personalYahooListedHistory(symbol);const checked=inspectAdjustedWindow(detail.bars,{adjusted:vendor.adjusted,revision:vendor.adjustmentVersion},symbol,detail.market);detail={...detail,adjustedBars:checked.window?.adjusted||null,adjustmentVersion:checked.window?.revision||null,adjustmentTrace:{...checked.trace,provider:vendor.adjustmentTrace,reason:vendor.adjusted?checked.trace.reason:vendor.adjustmentTrace.reason}};}catch(e){detail.adjustmentTrace={reason:e instanceof Error?e.message:'YAHOO_ADJUSTMENT_UNAVAILABLE'};}
   const latest=detail.bars.at(-1).date,adjustedDate=detail.adjustedBars?.at(-1)?.date||null;
   const history={symbol,priceCalendar:detail.priceCalendar,gapBasis:detail.gapBasis,raw:detail.bars,adjusted:detail.adjustedBars,adjustmentStatus:detail.adjustedBars?.length?'VALIDATED':'DATA_UNAVAILABLE',adjustmentTrace:detail.adjustmentTrace,adjustmentVersion:detail.adjustmentVersion,latestDataDate:latest,adjustedLatestDataDate:adjustedDate,adjustmentCompleteness:detail.adjustedBars?.length===detail.bars.length&&adjustedDate===latest?'complete':'partial',storedHistoryDate:data.bars.at(-1).date};
   assertReaderHistory(history,symbol);return {data:history,effectiveDate:latest,snapshotUpdatedAt:resolved.updatedAt};
  }

  // Only a verified two-session day pair may extend raw history in memory.
  // Stored snapshots, adjusted prices and intraday bars are never overwritten.
  console.info(JSON.stringify({event:'stock_main_ready',symbol,bars:detail.bars.length,from:detail.bars[0]?.date,through:detail.bars.at(-1)?.date,institutionalDays:detail.institutionalHistory?.length||0,secondaryPending:detail.secondaryPending===true,persisted:false}));
  return {data:{...detail,needsRevalidation:false,needsInstitutionalRefresh:false,needsRevenueRefresh:false,needsNewsRefresh:false,cacheStatus:detail.historyReadThrough?.verified?'verified-read-through':'source-published',readOnlySource:true},effectiveDate:detail.bars.at(-1).date,snapshotUpdatedAt:resolved.updatedAt};
 }
 if(resource==='quote'&&(data.id!==symbol||!Number.isFinite(data.price)||data.price<=0))throw new MarketReaderError('MARKET_READER_QUOTE_INVALID');
 return {data,effectiveDate:resolved.dataDate,snapshotUpdatedAt:resolved.updatedAt};
}
export async function marketReaderResponse(request:Request){try{
 const vars=marketReaderEnvironment() as any,url=new URL(request.url);
 if(request.method!=='GET')throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
 if(hosting.project_id!==MARKET_READER_SOURCE_ID||vars.MARKET_READER_V2_ENABLED!=='1'||vars.PREMIUM_DATA_UPSTREAM)throw new MarketReaderError('MARKET_READER_DISABLED',503);
 const secret=vars.MARKET_READER_V2_SECRET;
 if(typeof secret!=='string'||secret.length<32)throw new MarketReaderError('MARKET_READER_CONFIGURATION_MISSING');
 const client=request.headers.get('X-Market-Reader-Client'),time=request.headers.get('X-Market-Reader-Time')||'',nonce=request.headers.get('X-Market-Reader-Nonce')||'';
 const signature=request.headers.get('X-Market-Reader-Signature')||'';
 if(client!==MARKET_READER_CLIENT_ID||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>30000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||!macEqual(signature,await readerMac(secret,readerRequestText(time,nonce,url.pathname+url.search))))throw new MarketReaderError('MARKET_READER_UNAUTHORIZED',403);
 if(url.pathname!==MARKET_READER_PATH||[...url.searchParams.keys()].some(k=>!['resource','symbol','kind','etf','period','contract','refresh','before','dates','anchor','months','timeframe','cursor','generation','date','meta','screen','symbols','window','roots','lean','gooayeSymbol'].includes(k)))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(url.searchParams.has('gooayeSymbol')&&(url.searchParams.get('resource')!=='dashboard'||url.searchParams.get('screen')!=='gooaye'))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const resource=url.searchParams.get('resource'),symbol=url.searchParams.get('symbol')||'';
 if(/^[1-9]\d{3}$/.test(symbol)&&!catalog.stocks.some(s=>s.id===symbol))await ensurePersonalStockIdentity(symbol);
 if(!resourceValid(resource)||(symbolResource(resource)||resource==='etf'&&symbol)&&!catalog.stocks.some(s=>s.id===symbol)||!symbolResource(resource)&&resource!=='etf'&&symbol)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(url.searchParams.has('before')&&(resource!=='institutional'||url.searchParams.get('before')!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('before')||'')))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(resource!=='dashboard'&&url.searchParams.has('dates')&&(resource!=='institutional'||!/^\d{4}-\d{2}-\d{2}(?:,\d{4}-\d{2}-\d{2}){0,3}$/.test(url.searchParams.get('dates')||'')||url.searchParams.has('before')))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(resource!=='dashboard'&&['anchor','months'].some(k=>url.searchParams.has(k))&&(resource!=='revenue'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('anchor')||'')||!/^\d{4}-\d{2}(?:,\d{4}-\d{2}){0,3}$/.test(url.searchParams.get('months')||'')))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(resource!=='etf'&&['kind','etf','period'].some(k=>url.searchParams.has(k)))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(new Set(url.searchParams.keys()).size!==[...url.searchParams.keys()].length)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 try{analyticsReaderOptions(String(resource),url.searchParams);}catch{throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);}
 const claim=claimReaderNonce(client,nonce,Number(time));
 if(claim!=='accepted')throw new MarketReaderError(claim==='replay'?'MARKET_READER_REPLAY_REJECTED':'MARKET_READER_RATE_LIMITED',claim==='replay'?403:429);
 if(url.searchParams.has('contract')&&(resource!=='stock'&&resource!=='secondary'||url.searchParams.get('contract')!==STOCK_ANALYSIS_CONTRACT))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const listedEtf=['stock','secondary','summary','quote','history'].includes(resource)&&isListedEtfPriceSymbol(symbol,catalog.stocks.find(s=>s.id===symbol)?.market||'');
 const result=listedEtf?await pagesStockResource(resource,symbol,url.searchParams):await publishedMarketResource(resource,symbol,url.searchParams);
 const diagnostic=nasReadDiagnostic(symbol);if(diagnostic&&result.data&&typeof result.data==='object')result.data={...result.data,providerStatus:{...result.data.providerStatus,institutional:{...result.data.providerStatus?.institutional,r2:diagnostic}}};
 // Old Locked clients would charge any non-null analysis. Only upgraded clients
 // signing the explicit capability can receive a retained, non-chargeable analysis.
 if(resource==='stock'&&result.data.analysisChargeable===false&&url.searchParams.get('contract')!==STOCK_ANALYSIS_CONTRACT)throw new MarketReaderError('MARKET_READER_ANALYSIS_INCOMPLETE');
 let entitlementDate:string|null=null;
 if(symbol){
  if(resource==='revenue')entitlementDate=latestCompletedDate();
  else if(resource==='institutional'||resource==='intraday'||resource==='quote'||resource==='summary'||result.data?.degradedRead===true)entitlementDate=result.effectiveDate&&result.effectiveDate>latestCompletedDate()?latestCompletedDate():result.effectiveDate;
  else if(['summary','quote','stock','secondary','history','diagnostics'].includes(resource))entitlementDate=result.effectiveDate;
  else{
   const base=(await readSnapshot<any>('stock:'+symbol))?.data;entitlementDate=base?.bars?.at(-1)?.date||null;
  }
 }
 const text=JSON.stringify({protocol:MARKET_READER_VERSION,sourceSiteId:MARKET_READER_SOURCE_ID,clientSiteId:MARKET_READER_CLIENT_ID,resource,symbol,entitlementDate,...result});
 if(new TextEncoder().encode(text).byteLength>6000000)throw new MarketReaderError('MARKET_READER_RESPONSE_TOO_LARGE');
 return new Response(text,{headers:{'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','X-Market-Reader-Signature':await readerMac(secret,nonce+'\n'+text)}});
 }catch(error){return readerError(error instanceof RemoteMarketError?new MarketReaderError(error.code,503,error.httpStatus):error);}}
