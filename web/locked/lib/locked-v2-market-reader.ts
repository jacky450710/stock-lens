import {tdccSymbolFromUrl} from './tdcc-holdings';
import {isNewsScreen,publishedNewsResponse,publishedTdccResponse,publishedTdccSummaryResponse} from './nas-institutional-reader';
import {getGooayeMentions} from './gooaye-reader';
import {isStockSymbol} from './catalog';
import {readDirectR2} from './locked-r2-reader';
import {readerTransportHeaders} from './market-reader-transport';
import {analyticsReaderOptions} from './dashboard-reader-options';
import {incompleteMarketData} from './institutional-cache-policy';
import {revenueWindow} from './revenue-window';
import {degradedAnalysisValid,quoteOnlyAnalysisValid,completeR2StockAnalysis} from './stock-analysis-data';
import {marketReaderEnvironment} from './site-mode';
import catalog,{registerStockIdentity} from './stock-universe';
import hosting from '../.openai/hosting.json';
import {boundedText} from './premium-batch-writer';
import {assertDataset} from './dataset-validation';
import {assertReaderHistory} from './reader-history-validation';
import {taipeiDate,validateLiveQuote} from './live-market';
import {latestCompletedDate} from './data-integrity';
import {assertIntradayPublication} from './intraday-candles';
import {canReadStock,finishAnalysis} from './membership';
import {stockSecondaryDatasets,STOCK_ANALYSIS_CONTRACT,MARKET_READER_SOURCE_ID,MARKET_READER_CLIENT_ID,MARKET_READER_ORIGIN,MARKET_READER_PATH,MARKET_READER_VERSION,readerMac,macEqual,readerRequestText,MarketReaderError,readerError,symbolResource,type MarketResource} from './market-reader-protocol';
// Cold Source reads may verify two immutable daily publications (2s head +
// 4s pages each) and signed 2s history. One bounded 16s request; never retry.
export const SOURCE_READ_TIMEOUT_MS=16000;
export const OTC_DETAIL_READ_TIMEOUT_MS=24000;
const cache=new Map<string,{at:number;value:any}>(),pending=new Map<string,Promise<any>>(),cooldown=new Map<string,number>();
export function assertMarketReaderConfigured(){const vars=marketReaderEnvironment() as any;
 if(hosting.project_id!==MARKET_READER_CLIENT_ID||vars.LOCKED_V2_MARKET_READS_ENABLED!=='1')throw new MarketReaderError('MARKET_READER_DISABLED');
 if(vars.LOCKED_V2_READER_TRANSPORT==='r2-binding'){if(!vars.STOCK_LENS_R2||typeof vars.STOCK_LENS_R2.get!=='function')throw new MarketReaderError('LOCKED_R2_BINDING_MISSING');return;}
 if(vars.LOCKED_V2_MARKET_READER_URL!==MARKET_READER_ORIGIN+MARKET_READER_PATH)throw new MarketReaderError('MARKET_READER_ENDPOINT_MISSING');
 if(typeof vars.LOCKED_V2_READER_SECRET!=='string'||vars.LOCKED_V2_READER_SECRET.length<32)throw new MarketReaderError('MARKET_READER_CREDENTIAL_MISSING');
 readerTransportHeaders(MARKET_READER_ORIGIN,vars.LOCKED_V2_MARKET_READER_URL,vars.LOCKED_V2_READER_DISPATCH_TOKEN);
}
export async function readLockedMarket(resource:MarketResource,symbol='',options:Record<string,string>={}){
 assertMarketReaderConfigured();const vars=marketReaderEnvironment() as any,optionKey=JSON.stringify(Object.entries(options).sort()),key='reader-v76:'+resource+':'+symbol+':'+optionKey,hit=cache.get(key);
 if(options.refresh!=='1'&&hit&&!incompleteMarketData(hit.value)&&Date.now()-hit.at<10000)return hit.value;
 if(pending.has(key))return pending.get(key)!;
 if(options.refresh!=='1'&&(cooldown.get(key)||0)>Date.now()){if(resource==='intraday'&&hit)return hit.value;throw new MarketReaderError('MARKET_READER_COOLDOWN');}
 const crossBulk=resource==='dashboard'&&['ma-cross','ma-cross-market','hot-history','hot-history-market','hot-trends'].includes(options.screen);
 const bulk=['dashboard','market-summary'].includes(resource),minuteBulk=resource==='dashboard'&&options.screen==='minutes',dailyBulk=resource==='dashboard'&&['daily','financials'].includes(options.screen),marketBulk=resource==='market-summary'||resource==='dashboard'&&options.screen==='market',bulkKeys=[...pending.keys()].filter(k=>/^reader-v76:(dashboard|market-summary):/.test(k)),bulkCount=bulkKeys.length,minuteCount=bulkKeys.filter(k=>k.includes('[\"screen\",\"minutes\"]')).length,dailyCount=bulkKeys.filter(k=>k.includes('["screen","daily"]')||k.includes('["screen","financials"]')).length,marketCount=bulkKeys.filter(k=>k.startsWith('reader-v76:market-summary:')||k.includes('["screen","market"]')).length;
 const crossCount=bulkKeys.filter(k=>/\["screen","(?:(?:ma-cross|hot-history)(?:-market)?|hot-trends)"\]/.test(k)).length;
 if(crossBulk?crossCount>=2:marketBulk?marketCount>=2:minuteBulk?minuteCount>=12:dailyBulk?dailyCount>=3:bulk?bulkCount-minuteCount-dailyCount-marketCount-crossCount>=2:pending.size-bulkCount>=4)throw new MarketReaderError('MARKET_READER_BUSY');
 const task=(async()=>{try{
  const url=new URL(vars.LOCKED_V2_READER_TRANSPORT==='r2-binding'?'https://locked.local/api/locked-v2-market-reader':vars.LOCKED_V2_MARKET_READER_URL);url.searchParams.set('resource',resource);if(resource==='stock'||resource==='secondary')url.searchParams.set('contract',STOCK_ANALYSIS_CONTRACT);if(symbol)url.searchParams.set('symbol',symbol);if(['dashboard','market-summary'].includes(resource)){try{analyticsReaderOptions(resource,new URLSearchParams(options));}catch{throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);}}for(const [key,value]of Object.entries(options).sort()){if(['dashboard','market-summary'].includes(resource)){url.searchParams.set(key,value);continue;}if(!(key==='refresh'&&value==='1')&&!(vars.LOCKED_V2_READER_TRANSPORT==='r2-binding'&&(resource==='secondary'&&key==='dataset'&&stockSecondaryDatasets.some(d=>d===value)||resource==='history'&&['recordHistory','extend','adjusted'].includes(key)&&value==='1'))&&!(resource==='intraday'&&(key==='timeframe'&&['5','15','60'].includes(value)||(key==='published'||key==='resonance')&&value==='1'&&vars.LOCKED_V2_READER_TRANSPORT==='r2-binding'))&&!(resource==='revenue'&&(key==='anchor'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||key==='months'&&/^\d{4}-\d{2}(?:,\d{4}-\d{2}){0,3}$/.test(value)))&&!(resource==='institutional'&&(key==='before'&&(value===''||/^\d{4}-\d{2}-\d{2}$/.test(value))||key==='dates'&&/^\d{4}-\d{2}-\d{2}(?:,\d{4}-\d{2}-\d{2}){0,3}$/.test(value)))&&(!['kind','etf','period'].includes(key)||resource!=='etf'))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);url.searchParams.set(key,value);}
  if(vars.LOCKED_V2_READER_TRANSPORT==='r2-binding'){try{const value=await readDirectR2(resource,symbol,options);if(cache.size>=32)cache.delete(cache.keys().next().value!);if(!incompleteMarketData(value))cache.set(key,{at:Date.now(),value});return value;}catch(e){if(e instanceof MarketReaderError)throw e;const code=(e as any)?.code||(e as Error)?.message;throw new MarketReaderError(typeof code==='string'&&/^[A-Z][A-Z0-9_]{1,100}$/.test(code)?code:'LOCKED_R2_READ_FAILED',503);}}
  const time=String(Date.now()),nonce=crypto.randomUUID();let response:Response;
  try{response=await fetch(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(['stock','secondary'].includes(resource)&&catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?OTC_DETAIL_READ_TIMEOUT_MS:bulk?24000:SOURCE_READ_TIMEOUT_MS),headers:{...readerTransportHeaders(MARKET_READER_ORIGIN,vars.LOCKED_V2_MARKET_READER_URL,vars.LOCKED_V2_READER_DISPATCH_TOKEN),'X-Market-Reader-Client':MARKET_READER_CLIENT_ID,'X-Market-Reader-Time':time,'X-Market-Reader-Nonce':nonce,'X-Market-Reader-Signature':await readerMac(vars.LOCKED_V2_READER_SECRET,readerRequestText(time,nonce,url.pathname+url.search))}});}
  catch(e){throw new MarketReaderError((e as Error)?.name==='TimeoutError'||(e as Error)?.name==='AbortError'?'MARKET_READER_TIMEOUT':'MARKET_READER_NETWORK_ERROR');}
  if(resource==='dashboard'&&response.status===409)throw new MarketReaderError('DASHBOARD_GENERATION_CHANGED',409,409);
  if(!response.ok)throw new MarketReaderError(response.status===401||response.status===403?'MARKET_READER_AUTH_REJECTED':response.status===429?'MARKET_READER_RATE_LIMITED':'MARKET_READER_UPSTREAM_UNAVAILABLE',503,response.status);
  const text=await boundedText(response,6000000);
  if(!macEqual(response.headers.get('X-Market-Reader-Signature')||'',await readerMac(vars.LOCKED_V2_READER_SECRET,nonce+'\n'+text)))throw new MarketReaderError('MARKET_READER_RESPONSE_UNTRUSTED');
  let value:any;try{value=JSON.parse(text);}catch{throw new MarketReaderError('MARKET_READER_RESPONSE_INVALID');}
  if(value.protocol!==MARKET_READER_VERSION||value.sourceSiteId!==MARKET_READER_SOURCE_ID||value.clientSiteId!==MARKET_READER_CLIENT_ID||value.resource!==resource||value.symbol!==symbol||!value.data)throw new MarketReaderError('MARKET_READER_RESPONSE_INVALID');
  if(value.resource==='search'&&Array.isArray(value.data.stocks)){for(const s of value.data.stocks)if(/^[1-9]\d{3}$/.test(s.id)&&['上市','上櫃'].includes(s.market))registerStockIdentity({...s,identitySource:'signed Source catalogue'});}
  if(value.symbol&&value.data?.market==='上櫃'&&!catalog.stocks.some(s=>s.id===value.symbol))registerStockIdentity({id:value.symbol,name:value.data.name||value.symbol,fullName:value.data.name||value.symbol,market:'上櫃',identitySource:'authenticated signed Source stock'});
  if(cache.size>=32)cache.delete(cache.keys().next().value!);if(!incompleteMarketData(value))cache.set(key,{at:Date.now(),value});else cache.delete(key);return value;
 }catch(e){if(cooldown.size>=64)cooldown.clear();cooldown.set(key,Date.now()+(resource==='intraday'?5000:30000));throw e;}})().finally(()=>pending.delete(key));pending.set(key,task);return task;
}
export function marketResource(request:Request):MarketResource|null{
 const url=new URL(request.url),path=url.pathname;
 const resources:Record<string,MarketResource>={'/api/today-dashboard':'dashboard','/api/today-market-summary':'market-summary','/api/search':'search','/api/market-heatmap':'heatmap','/api/data-status':'status','/api/market-flow':url.searchParams.get('mode')==='history'?'flow-history':'flow-summary','/api/star-map':'star-map','/api/stock-summary':'summary','/api/stock':'stock','/api/intraday':'intraday','/api/quote':'quote','/api/stock-news':'news','/api/peer-pe':'peer-pe','/api/institutional-anomaly':url.searchParams.get('symbol')?'anomaly-stock':'anomalies','/api/etf-flow':'etf','/api/institutional':'institutional','/api/diagnostics':'diagnostics'};
 if(path==='/api/stock'&&request.method==='POST'&&url.searchParams.get('history')==='1'&&(marketReaderEnvironment() as any).LOCKED_V2_READER_TRANSPORT==='r2-binding')return 'history';
 if(path==='/api/stock'&&request.method==='GET')return url.searchParams.get('revenueHistory')==='1'?'revenue':url.searchParams.get('history')==='1'?'history':url.searchParams.get('secondary')==='1'?'secondary':null;
 return resources[path]||null;
}
export async function lockedMarketResponse(request:Request,member:any){try{
 const url=new URL(request.url);
 if(url.pathname==='/api/tdcc-summary'){
  if(!['GET','HEAD'].includes(request.method))throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
  if(marketReaderEnvironment().LOCKED_V2_READER_TRANSPORT!=='r2-binding')throw new MarketReaderError('MARKET_READER_RESOURCE_NOT_ENABLED');
  return publishedTdccSummaryResponse(request);
 }
 if(url.pathname==='/api/tdcc'){
  if(!['GET','HEAD'].includes(request.method))throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
  const symbol=tdccSymbolFromUrl(url);
  if(!symbol)throw new MarketReaderError('TDCC_SYMBOL_INVALID',400);
  if(marketReaderEnvironment().LOCKED_V2_READER_TRANSPORT!=='r2-binding')throw new MarketReaderError('MARKET_READER_RESOURCE_NOT_ENABLED');
  await canReadStock(request,symbol,latestCompletedDate());
  return publishedTdccResponse(request);
 }
 if(url.pathname==='/api/youtube-analysis'){
  if(request.method!=='GET')throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
  if(url.search)throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
  return publishedNewsResponse('youtube-analysis');
 }
 const resource=marketResource(request),symbol=url.searchParams.get('id')||url.searchParams.get('symbol')||'';
 if(!resource)throw new MarketReaderError('MARKET_READER_RESOURCE_NOT_ENABLED');
 if(url.pathname==='/api/institutional'&&url.searchParams.has('market')&&url.searchParams.get('market')!==(catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?'TPEx':'TWSE'))throw new MarketReaderError('MARKET_READER_MARKET_INVALID',400);
 if(request.method!=='GET'&&!(url.pathname==='/api/stock'&&request.method==='POST'))throw new MarketReaderError('MARKET_READER_METHOD_REJECTED',405);
 if((symbolResource(resource)||resource==='etf'&&symbol)&&!isStockSymbol(symbol))throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID',400);
 const options=resource==='etf'?Object.fromEntries(['kind','etf','period'].filter(k=>url.searchParams.has(k)).map(k=>[k,url.searchParams.get(k)!])):{};
 if(['dashboard','market-summary'].includes(resource)){try{Object.assign(options,analyticsReaderOptions(resource,url.searchParams));}catch{throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);}}
 if(resource==='revenue'&&(url.searchParams.has('anchor')||url.searchParams.has('months'))){const anchor=url.searchParams.get('anchor')||'',months=url.searchParams.get('months')||'';if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(anchor)||!/^\d{4}-\d{2}(?:,\d{4}-\d{2}){0,3}$/.test(months))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);Object.assign(options,{anchor,months});}
 if(resource==='intraday'&&url.searchParams.has('timeframe')){const timeframe=url.searchParams.get('timeframe')!;if(!['5','15','60'].includes(timeframe))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);Object.assign(options,{timeframe});}
 if(resource==='intraday'&&url.searchParams.get('resonance')==='1'&&(marketReaderEnvironment() as any).LOCKED_V2_READER_TRANSPORT==='r2-binding')Object.assign(options,{resonance:'1'});
 if(resource==='intraday'&&url.searchParams.get('published')==='1'&&(marketReaderEnvironment() as any).LOCKED_V2_READER_TRANSPORT==='r2-binding')Object.assign(options,{published:'1'});
 if(resource==='institutional'&&url.searchParams.has('before')){const before=url.searchParams.get('before')!;if(before!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(before))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);(options as Record<string,string>).before=before;}
 if(resource==='institutional'&&url.searchParams.has('dates')){const dates=url.searchParams.get('dates')!;if(url.searchParams.has('before')||!/^\d{4}-\d{2}-\d{2}(?:,\d{4}-\d{2}-\d{2}){0,3}$/.test(dates))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);(options as Record<string,string>).dates=dates;}
 if(url.searchParams.get('refresh')==='1')options.refresh='1';
 const direct=(marketReaderEnvironment() as any).LOCKED_V2_READER_TRANSPORT==='r2-binding';
 if(direct&&resource==='secondary'&&url.searchParams.has('dataset')){
  const dataset=url.searchParams.get('dataset')||'';
  if(!stockSecondaryDatasets.some(d=>d===dataset))throw new MarketReaderError('MARKET_READER_REQUEST_INVALID',400);
  Object.assign(options,{dataset});
 }
 if(direct&&resource==='history')for(const key of ['extend','adjusted'])if(url.searchParams.get(key)==='1')Object.assign(options,{[key]:'1'});
 if(direct&&resource==='history'&&request.method==='POST')Object.assign(options,{recordHistory:'1'});
 const screen=(options as Record<string,string>).screen;
 if(direct&&resource==='dashboard'&&screen==='gooaye'){
  assertMarketReaderConfigured();
  const {gooayeSymbol}=options as Record<string,string>;
  return Response.json(await getGooayeMentions(gooayeSymbol),{headers:{'Cache-Control':'private, no-store'}});
 }
 if(direct&&resource==='dashboard'&&isNewsScreen(screen)){
  assertMarketReaderConfigured();
  return publishedNewsResponse(screen);
 }
 const result=await readLockedMarket(resource,symbol,options),data=result.data;
 let receipt:{tradeDate:string;remaining:number|null}|undefined;
 if(symbolResource(resource)||resource==='etf'&&symbol){
  const date=result.effectiveDate,entitlementDate=result.entitlementDate,degraded=['stock','secondary'].includes(resource)&&degradedAnalysisValid(data,symbol,catalog.stocks.find(s=>s.id===symbol)!.market,date);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(entitlementDate)||entitlementDate>latestCompletedDate())throw new MarketReaderError('MARKET_READER_ENTITLEMENT_DATE_INVALID');
  if(['summary','stock','secondary','intraday','quote','history'].includes(resource)&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>(resource==='intraday'||resource==='quote'||resource==='summary'||degraded?taipeiDate():latestCompletedDate())))throw new MarketReaderError('MARKET_READER_DATE_INVALID');
  if(['stock','secondary','history','diagnostics'].includes(resource)&&!degraded&&date!==entitlementDate)throw new MarketReaderError('MARKET_READER_ENTITLEMENT_DATE_INVALID');
  const quoteOnly=['stock','secondary'].includes(resource)&&quoteOnlyAnalysisValid(data,symbol,catalog.stocks.find(s=>s.id===symbol)!.market,date);
  const market=catalog.stocks.find(s=>s.id===symbol)?.market;
  const publishedComplete=direct&&resource==='stock'&&!!market&&completeR2StockAnalysis(data,symbol,market,date);
  const partialResource=direct&&resource==='secondary'&&'dataset' in options;
  if(partialResource&&(data.id!==symbol||data.market!==market||data.secondaryDataset!==('dataset' in options&&options.dataset)))throw new MarketReaderError('MARKET_READER_STOCK_INVALID');
  if(['stock','secondary'].includes(resource)&&!quoteOnly&&!degraded&&!publishedComplete&&!partialResource){if(data.id!==symbol||data.market!==catalog.stocks.find(s=>s.id===symbol)?.market||data.datasets?.rawPrice?.validation?.valid===false||data.datasets?.rawPrice?.validation?.publicationFailed||!Array.isArray(data.bars)||data.bars.length<60||data.bars.at(-1).date!==date)throw new MarketReaderError('MARKET_READER_STOCK_INVALID');assertDataset('rawPrice',data.bars,{symbol,market:data.market});}
  if(['stock','secondary'].includes(resource)&&data.remoteMarket?.verified){
   let quote:any;try{quote=validateLiveQuote(data.latestOfficialQuote);}catch{throw new MarketReaderError('MARKET_READER_REMOTE_QUOTE_INVALID');}
   if(quote.id!==symbol||quote.market!==data.market||!quote.canonical||quote.quoteType!=='official-daily'||quote.tradeDate!==data.latestPriceDate||quote.tradeDate!==data.remoteMarket.date||quote.tradeDate>latestCompletedDate()||quote.tradeDate<date||data.technicalDataDate!==date||data.remoteMarket.protocol!=='stock-lens-market-reader-v1'||data.remoteMarket.completeness!=='partial'||!/^[a-f0-9]{64}$/.test(data.remoteMarket.rootHash||''))throw new MarketReaderError('MARKET_READER_REMOTE_QUOTE_INVALID');
   if(quote.tradeDate===date&&(['open','high','low','volume'].some(k=>data.bars.at(-1)[k]!==quote[k])||data.bars.at(-1).close!==quote.price))throw new MarketReaderError('MARKET_READER_REMOTE_QUOTE_INVALID');
  }
  if(resource==='revenue'){try{const verified=revenueWindow(data.rows,symbol,data.anchor);if(data.symbol!==symbol||data.anchor!==date||!['上市','上櫃'].includes(data.market)||data.market!==catalog.stocks.find(s=>s.id===symbol)?.market||data.unit!=='TWD'||JSON.stringify(data.expectedMonths)!==JSON.stringify(verified.expectedMonths)||data.complete!==verified.complete)throw Error('INVALID');}catch{throw new MarketReaderError('MARKET_READER_REVENUE_INVALID');}}
  if(resource==='history'){if(data.symbol!==symbol)throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID');try{assertReaderHistory(data,symbol);}catch(error){throw new MarketReaderError(error instanceof Error&&/^MARKET_READER_[A-Z_]+$/.test(error.message)?error.message:'MARKET_READER_HISTORY_INVALID');}}
  if(resource==='intraday'){
   assertIntradayPublication(data);
   const timeframe=url.searchParams.get('timeframe');
   const fine=data.intervalMinutes===5&&data.source==='yahoo-5m-aggregate'&&data.providerMetadata?.inputGranularity==='5m';
   if(timeframe==='5'?!fine:timeframe==='15'?data.intervalMinutes!==15:data.intervalMinutes===15||fine)
    throw new MarketReaderError('MARKET_READER_INTERVAL_INVALID');
   if(data.symbol!==symbol||data.market!==catalog.stocks.find(s=>s.id===symbol)?.market)throw new MarketReaderError('MARKET_READER_SYMBOL_INVALID');
  }
  if(resource==='summary'){if(data.id!==symbol||data.market!==catalog.stocks.find(s=>s.id===symbol)?.market||!Array.isArray(data.bars))throw new MarketReaderError('MARKET_READER_STOCK_INVALID');if(data.bars.length)assertDataset('rawPrice',data.bars,{symbol,market:data.market});if(data.quote){const quote=validateLiveQuote(data.quote);if(quote.id!==symbol||quote.market!==data.market||quote.tradeDate!==date)throw new MarketReaderError('MARKET_READER_QUOTE_INVALID');}else if(data.bars.at(-1)?.date!==date)throw new MarketReaderError('MARKET_READER_DATE_INVALID');}
  if(resource==='quote'&&(data.id!==symbol||!Number.isFinite(data.price)||data.price<=0||data.tradeDate!==date))throw new MarketReaderError('MARKET_READER_QUOTE_INVALID');
  await canReadStock(request,symbol,entitlementDate);
  // Only a complete successful primary analysis may consume a credit.
  if(url.pathname==='/api/stock'&&request.method==='POST'&&url.searchParams.get('detailRefresh')!=='1'){
   if(resource==='stock'&&!data.analysis&&!quoteOnly&&!degraded&&!publishedComplete)throw new MarketReaderError('MARKET_READER_ANALYSIS_INCOMPLETE');
   const completed=resource==='stock'&&(publishedComplete||!!data.analysis&&data.analysisChargeable!==false)
    ||direct&&resource==='history'&&result.historyRecordable===true;
   if(completed){
    const current=await finishAnalysis(member.id,symbol,date,request);
    if(current?.id!==member.id)throw new MarketReaderError('MEMBER_ANALYSIS_RECEIPT_INVALID');
    receipt={tradeDate:date,remaining:current.status==='trial'&&current.role!=='admin'&&Number.isInteger(current.remaining)?current.remaining:null};
   }
  }
 }

 return Response.json(receipt?{...data,analysisReceipt:receipt}:data,{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){if(e instanceof MarketReaderError)return readerError(e);const {failure}=await import('./membership');return failure(e);}}
