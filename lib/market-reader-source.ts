import {nativeMarketDate,nativeQuoteAfter,nativeHistory,nativeInstitutionalView} from './native-published-reader';
import {officialHistoryReadthrough} from './official-history-readthrough';
import {trustedAnalysisHistory,withStockAnalysisData} from './stock-analysis-data';
import {readRemoteInstitutional,institutionalFlowView} from './remote-institutional-reader';
import {marketReaderEnvironment} from './site-mode';
import {claimReaderNonce} from './market-reader-replay';
import hosting from '../.openai/hosting.json';
import catalog from './data/stocks.json';
import {readSnapshot} from './server-snapshot';
import {readFullHeatmap} from './heatmap-snapshot-reader';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {detailSnapshot} from './v2-data';
import {stockDataDiagnostics} from './stock-data-diagnostics';
import {decisionEngine} from './decision-engine';
import {decisionOverview} from './decision-scoring';
import {latestCompletedDate} from './data-integrity';
import {readStockNews} from './stock-news-cache';
import {readPeerPe} from './peer-pe-store';
import {readAnomalySummary} from './institutional-anomaly-snapshot';
import {readInstitutionalStock} from './institutional-reader';
import {readEtf} from './etf-holdings';
import {updateStatus} from './premium-data-update';
import {assertDataset} from './dataset-validation';
import {remoteMarketEnabled,remoteMarketPublication,remotePublicationSummary,RemoteMarketError} from './remote-market-reader';
import {attachRemoteStock,remoteDailyQuote,remoteHeatmapView} from './remote-market-view';
import {publishedIntraday} from './published-intraday-reader';
import {latestPublishedMarket,extendPublishedStockHistory} from './latest-published-market';
// @ts-expect-error Hosting supplies Workers bindings; baseline has no module declaration.
import {env as readerEnv} from 'cloudflare:workers';
import {readDatedReferences,datedReadsEnabled} from './dated-market-reader';
import {assertReaderHistory} from './reader-history-validation';
import {referencedPublication,extendPinnedHistory,verifiedHistoryDate} from './dated-market-enrichment';
async function datedPublication(){
 if(!remoteMarketEnabled())return null;
 // Dynamic mode has no dependency on the historical 10/20 pin or 10/19 HTTP fixture.
 // The legacy pair remains available only when the operator explicitly selects pinned mode.
 if((readerEnv as any).MARKET_REMOTE_LATEST_ENABLED==='1'){
  const publication=await latestPublishedMarket((readerEnv as any).MARKET_REMOTE_READER_KEY,null);
  return {publication,base:publication,refs:null,dynamic:true};
 }
 const original=await remoteMarketPublication();if(!original)return null;
 const refs=await readDatedReferences(original),base=await referencedPublication(original,refs);
 return {publication:base,base,refs,dynamic:false};
}
async function publishedStockSnapshot(symbol:string){
 const stored=await readSnapshot<any>('stock:'+symbol,true);if(stored)return stored;
 const detail=await readSnapshot<any>('v2:detail:'+symbol,true),data=detail?.data;
 const raw=data?.datasets?.rawPrice?.value,bars=Array.isArray(raw)?raw:raw?.bars||data?.bars;
 if(!detail||data?.id&&data.id!==symbol||!Array.isArray(bars)||!bars.length||data?.datasets?.rawPrice?.validation?.valid===false||data?.datasets?.rawPrice?.validation?.publicationFailed)return null;
 const stock=catalog.stocks.find(s=>s.id===symbol);if(!stock)return null;
 return {...detail,data:{...data,id:symbol,name:stock.name,market:stock.market,bars,source:data?.datasets?.rawPrice?.source||data.source,historyFallback:'published-detail-raw-price'}};
}
import {STOCK_ANALYSIS_CONTRACT,MARKET_READER_SOURCE_ID,MARKET_READER_CLIENT_ID,MARKET_READER_PATH,MARKET_READER_VERSION,resourceValid,symbolResource,readerMac,macEqual,readerRequestText,MarketReaderError,readerError,type MarketResource} from './market-reader-protocol';
/** SELECT-only published data plus optional pinned official dated reference GET; no writes or background tasks. */
export async function publishedMarketResource(resource:MarketResource,symbol:string,options:URLSearchParams=new URLSearchParams()){
 const nativeLatest=await nativeMarketDate('TWSE'),retainedFloor=(readerEnv as any).MARKET_REMOTE_TWSE_DATE;
 const nativeAuthoritative=!!nativeLatest&&(!/^\d{4}-\d{2}-\d{2}$/.test(String(retainedFloor||''))||nativeLatest>=retainedFloor);
 // Legacy rollout data is a temporary fallback only; native publication wins without remote I/O.
 const useRemote=remoteMarketEnabled()&&!nativeAuthoritative;
 const key=resource==='heatmap'?`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`
 :resource.startsWith('flow-')?`market-flow:${resource==='flow-summary'?'summary':'history'}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1:leaders-v2`
 :resource==='star-map'?'star-map:complete:v2':resource==='intraday'?'intraday60:'+symbol
 :resource==='quote'?'live-quote:'+symbol:'stock:'+symbol;
 if(resource==='search')return {data:{stocks:catalog.stocks,partial:false,source:'source-controlled stock catalog'},effectiveDate:null,snapshotUpdatedAt:null};
 if(resource==='status'){
  const data=await updateStatus();let remoteMarket:any={enabled:useRemote,status:'disabled'};
  if(useRemote)try{const context=await datedPublication();remoteMarket={enabled:true,status:'verified',...remotePublicationSummary(context!.publication)};}catch(e){remoteMarket={enabled:true,status:'unavailable',errorCode:e instanceof RemoteMarketError?e.code:'REMOTE_UNAVAILABLE',autoRetry:false};}
  return {data:{...data,remoteMarket},effectiveDate:null,snapshotUpdatedAt:null};
 }
 if(resource==='quote'&&useRemote&&catalog.stocks.find(s=>s.id===symbol)?.market==='上市'){
  const context=await datedPublication(),p=context!.publication,existing=await readSnapshot<any>(key);
  if(existing&&existing.data?.tradeDate>p!.date&&existing.data.id===symbol&&Number.isFinite(existing.data.price)&&existing.data.price>0)return {data:existing.data,effectiveDate:existing.data.tradeDate,snapshotUpdatedAt:existing.updatedAt};
  let data:any=remoteDailyQuote(p!,symbol);try{data=await nativeQuoteAfter(symbol,p!.date)||data;}catch{data={...data,nativeReadError:'NATIVE_PUBLICATION_UNAVAILABLE'};}return {data,effectiveDate:data.tradeDate,snapshotUpdatedAt:data.fetchedAt};
 }
 if(resource==='quote'&&!useRemote){
  const retained=await readSnapshot<any>(key),native=await nativeQuoteAfter(symbol,retained?.data?.tradeDate||'1900-01-01');
  if(native)return {data:native,effectiveDate:native.tradeDate,snapshotUpdatedAt:native.fetchedAt};
 }
 if(resource==='summary'){
  const stock=catalog.stocks.find(s=>s.id===symbol),saved=await publishedStockSnapshot(symbol);
  let bars:any[]=[];if(saved?.data?.id===symbol)try{bars=trustedAnalysisHistory(saved.data.bars,symbol,stock!.market).slice(-2);}catch{}
  let quote:any=null,errorCode:string|null=null;
  if(useRemote&&stock?.market==='上市')try{const context=await datedPublication();quote=await nativeQuoteAfter(symbol,context!.publication.date)||remoteDailyQuote(context!.publication,symbol);}catch(e){errorCode=e instanceof RemoteMarketError?e.code:'REMOTE_UNAVAILABLE';}
  if(!quote)try{quote=await nativeQuoteAfter(symbol,bars.at(-1)?.date||'1900-01-01');}catch{errorCode='NATIVE_PUBLICATION_UNAVAILABLE';}
  if(!bars.length&&!quote)throw new MarketReaderError('MARKET_READER_CORE_INPUT_MISSING');
  const data=withStockAnalysisData({id:symbol,name:stock?.name,market:stock?.market,source:saved?.data?.source,bars,quote,latestOfficialQuote:quote,priceDataDate:bars.at(-1)?.date||null,latestPriceDate:quote?.tradeDate||null,remoteReadError:errorCode,summaryOnly:true});
  return {data,effectiveDate:quote?.tradeDate||bars.at(-1)?.date,snapshotUpdatedAt:saved?.updatedAt||null};
 }
 if(resource==='news'){const data=await readStockNews(symbol);return {data:{...data,needsRefresh:false},effectiveDate:data.news?.[0]?.publishedAt?.slice(0,10)||null,snapshotUpdatedAt:data.snapshotUpdatedAt};}
 if(resource==='peer-pe'){const data=await readPeerPe(symbol);return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:null};}
 if(resource==='anomalies'){const {rows,...data}=await readAnomalySummary();return {data,effectiveDate:data.tradeDate,snapshotUpdatedAt:null};}
 if(resource==='institutional'){const record=await readInstitutionalStock(symbol),day=record.days.at(-1),market=catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?'TPEx':'TWSE',lots=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n/1000:null;const data=day?{date:day.date,foreignNet:lots(day.foreign),trustNet:lots(day.trust),dealerSelfNet:null,dealerHedgeNet:null,dealerNet:lots(day.dealer),institutionalTotal:lots(day.total),source:record.source,status:day.date<latestCompletedDate()?'stale':'ok'}:null;return {data:{symbol,market,data,status:data?.status||'unavailable'},effectiveDate:day?.date||null,snapshotUpdatedAt:null};}
 if(resource==='anomaly-stock'){const data=await readInstitutionalStock(symbol);return {data,effectiveDate:data.tradeDate,snapshotUpdatedAt:null};}
 if(resource==='etf'){
  const kind=options.get('kind')||'passive',selected=options.get('etf')||undefined,period=options.get('period')||undefined;
  if(!['active','passive'].includes(kind)||selected&&!/^00\d{2,4}[A-Z]?$/.test(selected)||period&&!/^\d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2}$/.test(period))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
  const data=await readEtf(kind as 'active'|'passive',selected,symbol||undefined,period,false,{readOnly:true});if(!data)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');return {data,effectiveDate:null,snapshotUpdatedAt:null};
 }
 const saved=['stock','secondary','history','diagnostics'].includes(resource)?await publishedStockSnapshot(symbol):await readSnapshot<any>(key,true);
 if(resource==='intraday'){const data=await publishedIntraday(symbol,catalog.stocks.find(s=>s.id===symbol)!.market,saved?.data);return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:saved?.updatedAt||Date.parse(data.fetchedAt)};}
 if(resource==='heatmap'){
  let data:any;
  if(useRemote){
   const localDate=await nativeMarketDate('TWSE'),floor=(readerEnv as any).MARKET_REMOTE_TWSE_DATE;
   if(localDate&&typeof floor==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(floor)&&localDate>floor&&(readerEnv as any).MARKET_REMOTE_LATEST_ENABLED!=='1'){
    try{const native=await readFullHeatmap(saved);if(native?.marketDates?.TWSE===localDate)return {data:native,effectiveDate:localDate,snapshotUpdatedAt:native.fetchedAt};}catch{/* Retain the verified publication on failed native candidate. */}
   }
  }
  if(useRemote){
   // Do not rebuild old TWSE history immediately before replacing its response
   // with a fully verified immutable TWSE publication. TPEx retains exactly the
   // original SELECT-only validation path. Read both inputs concurrently.
   const [remote,retained]=await Promise.all([
    datedPublication().then(value=>({value,error:null}),error=>({value:null,error})),
    readFullHeatmap(saved,{markets:['TPEx']}),
   ]);
   if(remote.error){
    data=await readFullHeatmap(saved);
    if(!data?.stocks?.length)throw remote.error;
    data={...data,remoteMarket:{enabled:true,status:'unavailable',errorCode:remote.error instanceof RemoteMarketError?remote.error.code:'REMOTE_UNAVAILABLE',autoRetry:false},upstreamUnavailable:true};
   }else data=remoteHeatmapView(retained,remote.value!.publication);
  }else data=await readFullHeatmap(saved);
  if(!data?.stocks?.length)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');return {data,effectiveDate:data.dataDate,snapshotUpdatedAt:data.fetchedAt};
 }
 if(resource==='flow-summary'||resource==='flow-history'){
  let data=await nativeInstitutionalView(saved?.data);
  if(useRemote&&(readerEnv as any).MARKET_REMOTE_LATEST_ENABLED==='1'){
   // Independent markets and pricing share one concurrent read wave. A TPEx error
   // cannot block or discard the verified TWSE publication.
   const [pricing,...datasets]=await Promise.allSettled([
    datedPublication(),
    readRemoteInstitutional((readerEnv as any).MARKET_REMOTE_READER_KEY,'TWSE:institutional'),
    readRemoteInstitutional((readerEnv as any).MARKET_REMOTE_READER_KEY,'TPEx:institutional'),
   ]);
   const prices=pricing.status==='fulfilled'?pricing.value?.publication||null:null;
   for(let index=0;index<datasets.length;index++){
    const result=datasets[index],dataset=index===0?'TWSE:institutional':'TPEx:institutional';
    if(result.status==='fulfilled')data=institutionalFlowView(data,result.value as any,prices);
    else if(data)data={...data,remoteInstitutionalErrors:{...data.remoteInstitutionalErrors,[dataset]:result.reason instanceof RemoteMarketError?result.reason.code:'REMOTE_INSTITUTIONAL_UNAVAILABLE'}};
   }
  }
  if(!data?.rows?.length)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');
  return {data,effectiveDate:data.institutionalDate||saved?.dataDate||null,snapshotUpdatedAt:saved?.updatedAt||null};
 }
 let resolved=saved;
 if(!resolved&&['stock','secondary','history','diagnostics'].includes(resource)&&catalog.stocks.find(s=>s.id===symbol)?.market==='上市'){
  const context=useRemote?await datedPublication():null,quote=context?await nativeQuoteAfter(symbol,context.publication.date)||remoteDailyQuote(context.publication,symbol):await nativeQuoteAfter(symbol,'1900-01-01');
  if(!quote)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');
  try{
   const bars=await officialHistoryReadthrough(symbol,quote.tradeDate),last=bars.at(-1)!;
   if((['open','high','low','volume'] as const).some(k=>last[k]!==quote[k])||last.close!==quote.price)throw Error('OFFICIAL_HISTORY_QUOTE_CONFLICT');
   const stock=catalog.stocks.find(s=>s.id===symbol)!;
   resolved={data:{id:symbol,name:stock.name,market:stock.market,source:'TWSE 官方月成交行情',bars,latestOfficialQuote:quote,latestPriceDate:quote.tradeDate,historyFallback:'official-monthly-read-through',historyReadThrough:{verified:true,to:quote.tradeDate,persistence:'response-only'}},dataDate:quote.tradeDate,updatedAt:Date.now(),generation:'response-only'};
  }catch(e){const code=e instanceof Error&&/^OFFICIAL_HISTORY_[A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_HISTORY_UNAVAILABLE';throw new MarketReaderError(code);}
 }
 if(!resolved)throw new MarketReaderError('MARKET_READER_SNAPSHOT_MISSING');
 const data=resolved.data;
 if(['stock','secondary','history','diagnostics'].includes(resource)){
  if(data.id!==symbol||data.market!==catalog.stocks.find(s=>s.id===symbol)?.market)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  let trusted:any;try{const bars=trustedAnalysisHistory(data.bars,symbol,data.market);trusted={...data,bars,analysis:undefined};}catch{throw new MarketReaderError('MARKET_READER_HISTORY_INVALID');}
  // Overlap independent read-only I/O with existing detail reads. Capture both
  // outcomes so an early failure cannot create an unhandled rejection.
  const remotePending=useRemote&&data.market==='上市'&&['stock','secondary','history','diagnostics'].includes(resource)?datedPublication().then(value=>({value,error:null}),error=>({value:null,error})):null;
  let detail=await detailSnapshot(trusted);
  if(detail.datasets?.rawPrice?.validation?.valid===false||detail.datasets?.rawPrice?.validation?.publicationFailed)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  if(remotePending){
   const remote=await remotePending;
   if(remote.error){detail={...detail,remoteReadError:remote.error instanceof RemoteMarketError?remote.error.code:'REMOTE_UNAVAILABLE'};}
   else{const context=remote.value!;
    try{
     if(!context.dynamic&&datedReadsEnabled()&&!context.refs)throw new RemoteMarketError('DATED_REFERENCE_UNAVAILABLE');
     if(!context.dynamic)detail=await extendPinnedHistory(detail,context.base,context.refs);
     if(context.dynamic||context.publication.date>context.base.date)detail=await extendPublishedStockHistory(detail,context.publication,(readerEnv as any).MARKET_REMOTE_READER_KEY);
    }catch(e){detail={...detail,historyReadError:e instanceof RemoteMarketError?e.code:e instanceof Error&&/^DATED_[A-Z_]+$/.test(e.message)?e.message:'HISTORY_READ_UNAVAILABLE'};}
    // An independently verified quote survives a missing reference/history publication.
    try{detail=attachRemoteStock(detail,context.publication);}catch(e){detail={...detail,remoteReadError:e instanceof RemoteMarketError?e.code:'REMOTE_SYMBOL_NOT_PUBLISHED'};}
    if(detail.bars.at(-1).date<context.publication.date)detail={...detail,historyReadError:detail.historyReadError||'HISTORY_BEHIND_QUOTE'};
   }
  }
  try{const native=await nativeQuoteAfter(symbol,detail.latestOfficialQuote?.tradeDate||detail.bars.at(-1).date);if(native){
    try{detail=await nativeHistory(detail,native);}catch(e){detail={...detail,historyReadError:e instanceof Error&&/^NATIVE_[A-Z_]+$/.test(e.message)?e.message:'NATIVE_HISTORY_UNAVAILABLE'};}
    detail={...detail,remoteMarket:undefined,latestOfficialQuote:native,latestPriceDate:native.tradeDate};
   }}catch{detail={...detail,nativeReadError:'NATIVE_PUBLICATION_UNAVAILABLE'};}
  detail=withStockAnalysisData({...detail,analysis:detail.analysis||detail.datasets?.technical?.value||null});

  if(resource==='diagnostics'){
   const intraday=await readSnapshot<any>('intraday60:'+symbol),ds=detail.datasets,ready=(key:string)=>!!ds[key]?.value;
   const data={symbol,dataFlow:stockDataDiagnostics(detail,intraday?.data),decisionOverview:decisionOverview(detail),decisionState:decisionEngine(detail),rawPriceReady:ready('rawPrice'),adjustedPriceReady:!!detail.adjustedBars,valuationReady:ready('valuation'),revenueReady:ready('revenue'),companyProfileReady:ready('companyProfile'),institutionalReady:ready('institutional'),institutionalHistoryDays:detail.institutionalHistoryDays||0,newsReady:!!detail.news?.length,newsCount:detail.news?.length||0,latestRawDate:ds.rawPrice?.dataDate||null,storedRawDate:resolved.data.bars.at(-1).date,historyReadThrough:detail.historyReadThrough||null,latestAdjustedDate:detail.adjustedBars?.at(-1)?.date||null,valuationDate:ds.valuation?.dataDate||null,revenueMonth:ds.revenue?.dataDate||null,cacheStatus:'snapshot',sources:Object.fromEntries(Object.entries(ds).map(([k,v]:any)=>[k,v.source])),lastError:Object.fromEntries(Object.entries(ds).filter(([,v]:any)=>v.errorReason).map(([k,v]:any)=>[k,v.errorReason])),datasets:Object.fromEntries(Object.entries(ds).map(([k,v]:any)=>[k,{status:v.status,source:v.source,dataDate:v.dataDate,stale:v.stale,errorReason:v.errorReason,validation:v.validation}]))};
   return {data,effectiveDate:data.latestRawDate,snapshotUpdatedAt:resolved.updatedAt};
  }
  if(resource==='history'){
   const latest=detail.bars.at(-1).date,adjustedDate=detail.adjustedBars?.at(-1)?.date||null;
   const history={symbol,raw:detail.bars,adjusted:detail.adjustedBars,adjustmentStatus:detail.adjustedBars?'VALIDATED':'BUILDING',adjustmentVersion:detail.adjustmentVersion,latestDataDate:latest,adjustedLatestDataDate:adjustedDate,adjustmentCompleteness:adjustedDate&&adjustedDate===latest?'complete':'partial',storedHistoryDate:data.bars.at(-1).date};
   assertReaderHistory(history,symbol);return {data:history,effectiveDate:latest,snapshotUpdatedAt:resolved.updatedAt};
  }

  // Only a verified two-session day pair may extend raw history in memory.
  // Stored snapshots, adjusted prices and intraday bars are never overwritten.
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
 if(url.pathname!==MARKET_READER_PATH||[...url.searchParams.keys()].some(k=>!['resource','symbol','kind','etf','period','contract'].includes(k)))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const resource=url.searchParams.get('resource'),symbol=url.searchParams.get('symbol')||'';
 if(!resourceValid(resource)||(symbolResource(resource)||resource==='etf'&&symbol)&&!catalog.stocks.some(s=>s.id===symbol)||!symbolResource(resource)&&resource!=='etf'&&symbol)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(resource!=='etf'&&['kind','etf','period'].some(k=>url.searchParams.has(k)))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 if(new Set(url.searchParams.keys()).size!==[...url.searchParams.keys()].length)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const claim=claimReaderNonce(client,nonce,Number(time));
 if(claim!=='accepted')throw new MarketReaderError(claim==='replay'?'MARKET_READER_REPLAY_REJECTED':'MARKET_READER_RATE_LIMITED',claim==='replay'?403:429);
 if(url.searchParams.has('contract')&&(resource!=='stock'&&resource!=='secondary'||url.searchParams.get('contract')!==STOCK_ANALYSIS_CONTRACT))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
 const result=await publishedMarketResource(resource,symbol,url.searchParams);
 // Old Locked clients would charge any non-null analysis. Only upgraded clients
 // signing the explicit capability can receive a retained, non-chargeable analysis.
 if(resource==='stock'&&result.data.analysisChargeable===false&&url.searchParams.get('contract')!==STOCK_ANALYSIS_CONTRACT)throw new MarketReaderError('MARKET_READER_ANALYSIS_INCOMPLETE');
 let entitlementDate:string|null=null;
 if(symbol){
  if(['summary','quote','stock','secondary','history','diagnostics'].includes(resource))entitlementDate=result.effectiveDate;
  else{
   const base=(await readSnapshot<any>('stock:'+symbol))?.data;entitlementDate=base?.bars?.at(-1)?.date||null;
   if((datedReadsEnabled()||(readerEnv as any).MARKET_REMOTE_LATEST_ENABLED==='1')&&base?.market==='上市'){const context=await datedPublication();if(!context)throw new RemoteMarketError('REMOTE_UNAVAILABLE');if(context.dynamic){const verified=await extendPublishedStockHistory(base,context.publication,(readerEnv as any).MARKET_REMOTE_READER_KEY);entitlementDate=verified.bars.at(-1).date;}else{if(!context.refs)throw new RemoteMarketError('DATED_REFERENCE_UNAVAILABLE');entitlementDate=await verifiedHistoryDate(base,context.base,context.refs);}}
  }
 }
 const text=JSON.stringify({protocol:MARKET_READER_VERSION,sourceSiteId:MARKET_READER_SOURCE_ID,clientSiteId:MARKET_READER_CLIENT_ID,resource,symbol,entitlementDate,...result});
 if(new TextEncoder().encode(text).byteLength>6000000)throw new MarketReaderError('MARKET_READER_RESPONSE_TOO_LARGE');
 return new Response(text,{headers:{'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','X-Market-Reader-Signature':await readerMac(secret,nonce+'\n'+text)}});
 }catch(error){return readerError(error instanceof RemoteMarketError?new MarketReaderError(error.code,503,error.httpStatus):error);}}
