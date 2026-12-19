import {revenueSeries} from './revenue-series';
import {latestBenchmarkFromCloses} from './market-strength';
import {marketIndexReading} from './today-market-summary';
import {activeTaifexMonth} from './premarket-report';
import {normalizeDailyScreenRecords,type ScreenMetric} from './smart-stock-screen';
import {repairMarketSnapshotChanges} from './market-change-readthrough';
import {withDailyChange} from './daily-change';
import {marketReaderEnvironment} from './site-mode';
import {nasR2Configured,createNasObjectReader,nasHash,selectNasRows,readNasCommit,readNasCommitFile} from './nas-institutional-reader';
import {nasStockQuote} from './live-market';
import {validDate,latestCompletedDate} from './data-integrity';
type Row=Record<string,unknown>;
const num=(v:unknown)=>typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number.isFinite(Number(v))?Number(v):null:null;
export function normalizeNasMarketSnapshot(value:unknown,hash:string,changesNormalized=false){
 const root=value as {generationId:string;targetTradeDate:string;generatedAt:string;count:number;stocks:Row[]};
 if(!root||!Array.isArray(root.stocks)||root.stocks.length!==root.count||root.count<1||root.count>5000||!root.generationId||!validDate(root.targetTradeDate)||root.targetTradeDate>latestCompletedDate()||!Number.isFinite(Date.parse(root.generatedAt))||!/^[a-f0-9]{64}$/.test(hash))throw Error('NAS_MARKET_SCHEMA_INVALID');
 const seen=new Set<string>(),stocks=root.stocks.map(r=>{if(!changesNormalized)r=withDailyChange(r);const symbol=String(r.symbol||''),market=r.market==='TWSE'?'TWSE':r.market==='TPEx'?'TPEx':null,date=String(r.date||r.tradeDate||root.targetTradeDate),close=num(r.close),volume=num(r.shares??r.volume),turnover=num(r.turnover??r.turnoverValue),change=num(r.changePercent);if(!market||!/^\d{4,6}$/.test(symbol)||seen.has(market+':'+symbol)||!validDate(date)||date>root.targetTradeDate||close!==null&&close<=0||volume!==null&&(!Number.isSafeInteger(volume)||volume<0)||turnover!==null&&turnover<0)throw Error('NAS_MARKET_ROW_INVALID');seen.add(market+':'+symbol);return {...r,symbol,name:String(r.name||symbol),market,tradeDate:date,dataDate:date,close,open:num(r.open),high:num(r.high),low:num(r.low),volume,turnoverValue:turnover,changePercent:change,turnoverEstimated:r.turnoverEstimated===true,changeUnavailable:change===null,referenceStatus:change===null?'unavailable':'provided',status:'valid',source:'NAS R2 / '+market,hasTrade:volume===null?undefined:volume>0,nasMarketProof:{verified:true,protocol:'nas-market-v1',generationId:root.generationId,rootHash:hash}};});
 const coverage=Object.fromEntries((['TWSE','TPEx'] as const).map(m=>{const rows=stocks.filter(r=>r.market===m),dates=[...new Set(rows.map(r=>r.tradeDate))].sort();return [m,{date:dates.at(-1)||null,dates,count:rows.length,recordCount:rows.length,rejectedCount:0,completeness:'partial',source:'NAS R2 / '+m}];}));
 return {changeAudit:(root as any).changeAudit,stocks,count:stocks.length,source:'NAS R2 / market_latest.json',generationId:root.generationId,dataDate:root.targetTradeDate,date:root.targetTradeDate,fetchedAt:root.generatedAt,marketDates:{TWSE:coverage.TWSE.date,TPEx:coverage.TPEx.date},marketCoverage:coverage,mixedDates:new Set(stocks.map(r=>r.tradeDate)).size>1,containsEstimatedTurnover:stocks.some(r=>r.turnoverEstimated===true),nasMarket:{verified:true,path:'market_latest.json',generationId:root.generationId,sha256:hash},unavailableCount:0};
}
type MarketSnapshot=ReturnType<typeof normalizeNasMarketSnapshot>;
let cached:{data:MarketSnapshot;at:number}|undefined;
let pendingMarketSnapshot:Promise<MarketSnapshot>|undefined;
export async function readNasMarketSnapshot(refresh=false){
 const env=marketReaderEnvironment();
 if(!nasR2Configured(env))throw Error('R2_CREDENTIALS_MISSING');
 if(!refresh&&cached&&Date.now()-cached.at<60000)return cached.data;
 pendingMarketSnapshot??=(async()=>{
  const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
   accessKey:String(env.R2_ACCESS_KEY_ID),secretKey:String(env.R2_SECRET_ACCESS_KEY)},fetch,{timeoutMs:3000});
  const manifest=await readNasCommit(read);
  const name='market_latest.json';
  const value=manifest?await readNasCommitFile(read,manifest,name):null;
  const legacy=manifest?null:await read(name);
  const raw=manifest?value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(legacy!));
  const hash=manifest?.files[name].sha256??await nasHash(legacy!);
  const data=normalizeNasMarketSnapshot(await repairMarketSnapshotChanges(raw,3200),hash,true);
  cached={data,at:Date.now()};
  return data;
 })().finally(()=>{pendingMarketSnapshot=undefined;});
 try{return await pendingMarketSnapshot;}
 catch(error){if(cached)return {...cached.data,upstreamUnavailable:true};throw error;}
}

// Technical summaries bypass quote-change/provider repairs: this path reads only the existing R2 object.
let technicalCache:{at:number;value:any}|undefined,technicalPending:Promise<any>|undefined;
export async function readNasDailyTechnicals(refresh=false):Promise<any>{
 if(!refresh&&technicalCache&&Date.now()-technicalCache.at<60000)return technicalCache.value;
 if(technicalPending)return technicalPending;
 technicalPending=(async()=>{const env=marketReaderEnvironment();if(!nasR2Configured(env))throw Error('R2_CREDENTIALS_MISSING');try{
 const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')});
 const root=JSON.parse(new TextDecoder().decode(await read('market_latest.json'))),daily=root.dailyTechnicals;
 if(!root.generationId||!validDate(root.targetTradeDate)||root.targetTradeDate>latestCompletedDate())throw Error('R2_DAILY_TECHNICAL_ROOT_INVALID');
 const key=`${root.generationId}:${root.generatedAt}:nas-daily-technical-v1`;
 if(!daily)return {kind:'daily',r2Available:false,generationId:root.generationId,key,asOf:root.targetTradeDate,records:[],errors:[]};
 if(daily.version!=='nas-daily-technical-v1'||daily.generationId!==root.generationId||daily.targetTradeDate!==root.targetTradeDate||daily.priceMode!=='raw'||daily.volumeUnit!=='shares'||!daily.records||typeof daily.records!=='object')throw Error('R2_DAILY_TECHNICAL_SCHEMA_INVALID');
 const records=Object.values(normalizeDailyScreenRecords(daily.records));
 const index=root.taiex??root.marketIndex, officialIndex=marketIndexReading(index,root.targetTradeDate);
 const indexHistory=index?.history??root.taiexHistory;
 const indexDate=index?.date??index?.tradeDate,indexClose=num(index?.close);
 const benchmark=latestBenchmarkFromCloses(Array.isArray(indexHistory)?indexHistory:[],root.targetTradeDate,
  officialIndex??(indexDate===root.targetTradeDate&&indexClose!==null?{date:indexDate,close:indexClose}:null));
 const quotes=new Map<string,any>((Array.isArray(root.stocks)?root.stocks:[]).map((r:any)=>[r.market+':'+r.symbol,r]));
 for(const metric of records){
  const quote=quotes.get(metric.market+':'+metric.symbol);
  if(quote&&(quote.date??quote.tradeDate??root.targetTradeDate)===metric.date)metric.changePercent=num(quote.changePercent);
 }
 const value={kind:'daily',benchmark,officialIndex,r2Available:records.length>0,key,generationId:root.generationId,generatedAt:root.generatedAt,asOf:root.targetTradeDate,records,minHistoryDays:daily.minHistoryDays,maxHistoryDays:daily.maxHistoryDays,errors:[]};technicalCache={at:Date.now(),value};return value;
 }catch(error){if(technicalCache)return {...technicalCache.value,stale:true};throw error;}})().finally(()=>{technicalPending=undefined;});return technicalPending;
}

let premarketCache:{at:number;report:any}|undefined;
export async function readNasPremarket(refresh=false):Promise<any>{
 const wrap=(report:any)=>{
  const night=report?.night;
  const expired=night&&!activeTaifexMonth(night.contractMonth,night.date,new Date());
  const current=expired?{...report,night:null,status:'PARTIAL',nightStatus:'TAIFEX_LATEST_NIGHT_PENDING'}:report;
  return {kind:'premarket',r2Available:!!current,asOf:current?.tradeDate||null,report:current};
 };
 if(!refresh&&premarketCache&&Date.now()-premarketCache.at<60000)return wrap(premarketCache.report);
 try{const env=marketReaderEnvironment();if(!nasR2Configured(env))return wrap(null);const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')},fetch,{timeoutMs:2500});
 const report=JSON.parse(new TextDecoder().decode(await read('premarket_latest.json')));if(report.documentType!=='premarket-summary'||!validDate(report.tradeDate)||!Number.isFinite(Date.parse(report.generatedAt))||!Array.isArray(report.markets)||!Array.isArray(report.notes))throw Error('PREMARKET_SCHEMA_INVALID');premarketCache={at:Date.now(),report};return wrap(report);
 }catch{return wrap(premarketCache?.report||null);}
}

// Read the quote publication independently of the three-root institutional cohort.
let todayMarketCache:{at:number;value:Awaited<ReturnType<typeof fetchNasTodayMarket>>}|undefined;
let todayMarketPending:ReturnType<typeof fetchNasTodayMarket>|undefined;

async function fetchNasTodayMarket() {
 const env=marketReaderEnvironment();
 if(!nasR2Configured(env))throw Error('R2_CREDENTIALS_MISSING');
 const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
  accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')},fetch,{timeoutMs:2500});
 const parse=(bytes:Uint8Array)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 const decode=async(bytes:Uint8Array,path:string,hash?:string)=>{
  const raw=parse(bytes),checksum=hash||await nasHash(bytes);
  const result=normalizeNasMarketSnapshot(raw,checksum);
  return {...result,nasMarket:{...result.nasMarket,path},index:marketIndexReading(raw.taiex??raw.marketIndex,result.marketDates.TWSE||result.dataDate)};
 };
 const [root,pointer]=await Promise.allSettled([
  read('market_latest.json').then(bytes=>decode(bytes,'market_latest.json')),
  read('latest.json').then(parse),
 ]);
 let value=root.status==='fulfilled'?root.value:null;
 if(pointer.status==='fulfilled'){
  const manifest=pointer.value,gen=manifest?.generationId,date=manifest?.targetTradeDate;
  const descriptor=manifest?.files?.['market_latest.json'];
  const newer=!value||date>value.dataDate||date===value.dataDate&&gen>value.generationId;
  if(newer&&typeof gen==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(gen)&&validDate(date)&&descriptor){
   try{
    const path=`generations/${gen}/market_latest.json`,qualified='nas-v036/'+path;
    if(![path,qualified].includes(descriptor.path)||!/^[a-f0-9]{64}$/.test(descriptor.sha256)||!Number.isSafeInteger(descriptor.bytes)||descriptor.bytes<1)throw Error('R2_MARKET_POINTER_INVALID');
    const bytes=await read(descriptor.path);
    if(bytes.length!==descriptor.bytes||await nasHash(bytes)!==descriptor.sha256)throw Error('R2_HASH_MISMATCH');
    const candidate=await decode(bytes,descriptor.path,descriptor.sha256);
    if(candidate.generationId!==gen||candidate.dataDate!==date)throw Error('R2_MARKET_POINTER_MISMATCH');
    value=candidate;
   }catch(e){if(!value)throw e;}
  }
 }
 if(!value)throw (root.status==='rejected'?root.reason:Error('R2_MARKET_UNAVAILABLE'));
 return value;
}

export async function readNasTodayMarket(refresh=false) {
 if(!refresh&&todayMarketCache&&Date.now()-todayMarketCache.at<60000)return todayMarketCache.value;
 todayMarketPending??=fetchNasTodayMarket().finally(()=>{todayMarketPending=undefined;});
 try{
  const value=await todayMarketPending,old=todayMarketCache?.value;
  const newest=old&&(old.dataDate>value.dataDate||old.dataDate===value.dataDate&&old.generationId>value.generationId)?old:value;
  todayMarketCache={at:Date.now(),value:newest};
  return newest;
 }catch(error){
  if(todayMarketCache)return todayMarketCache.value;
  throw error;
 }
}

/** Quote and technical summary are selected together, without parsing the full market. */
export async function readNasStockPublication(symbol:string,market:'上市'|'上櫃',refresh=false,technical=false){
 const code=market==='上櫃'?'TPEx':'TWSE';
 if(!refresh&&!technical){
  const warm=todayMarketCache&&Date.now()-todayMarketCache.at<60_000?todayMarketCache.value:null;
  const row=warm?.stocks.find(r=>r.symbol===symbol&&r.market===code);
  const quote=row&&nasStockQuote({...row,date:row.tradeDate,shares:row.volume,pct:row.changePercent},warm?.fetchedAt);
  if(quote)return {quote,dailyTechnical:null,revenueHistory:[]};
 }
 const env=marketReaderEnvironment();
 if(!nasR2Configured(env))return null;
 const identity=new RegExp('"symbol"\\s*:\\s*(?:"'+symbol+'(?:\\.TWO?)?"|'+symbol+'(?=\\s*[,}]))','i');
 const keyIdentity=new RegExp('^"(?:'+code+':)?'+symbol+'(?:\\.TWO?)?"$','i');
 let uploaded:string|null=null;
 const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
  accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')},fetch,{
  timeoutMs:2500,onResponse:(_,response)=>{uploaded=response.headers.get('Last-Modified');},
  selectBody:body=>selectNasRows(body,{
   stocks:(raw)=>{if(identity.test(raw)){const row=JSON.parse(raw);if(String(row.symbol)===symbol&&row.market===code)return row;}},
   ...(technical?{records:(raw:string,key:string)=>{
    if(!identity.test(raw)&&!keyIdentity.test(key))return;
    const row=JSON.parse(raw),keyName=key?JSON.parse(key):code+':'+symbol;
    return normalizeDailyScreenRecords({[keyName]:row})[code+':'+symbol];
   }}:{})
  }),
 });
 const selected=JSON.parse(new TextDecoder().decode(await read('market_latest.json')));
 const row=withDailyChange(selected.stocks),metric=selected.records as ScreenMetric|undefined;
 const quote=row?nasStockQuote({...row,symbol,market:code,date:row.date||row.tradeDate,close:num(row.close),open:num(row.open),high:num(row.high),low:num(row.low),shares:num(row.shares??row.volume),pct:row.changePercent},uploaded):null;
 const dailyTechnical=metric?.date&&validDate(metric.date)&&metric.date<=latestCompletedDate()?metric:null;
 const company=row?.fundamentals,embedded=row?.datasets?.revenue?.value??company?.revenueHistory??row?.revenueHistory??company?.revenue??row?.revenue;
 const items=Array.isArray(embedded)?embedded:Array.isArray(embedded?.rows)?embedded.rows:embedded&&typeof embedded==='object'?[embedded]:[];
 const revenueHistory=revenueSeries(items.flatMap((r:any)=>{
  if(!r||r.symbol!=null&&String(r.symbol)!==symbol||r.market!=null&&r.market!==market&&r.market!==code||
   r.verified!==true&&embedded?.verified!==true||r.unit&&r.unit!=='TWD')return [];
  const source=r.source||embedded?.source,fetchedAt=r.fetchedAt||embedded?.fetchedAt||uploaded;
  return source&&Number.isFinite(Date.parse(fetchedAt||''))?[{...r,symbol,market,source,fetchedAt,verified:true}]:[];
 })).filter(r=>Number.isSafeInteger(r.revenue)).slice(-24);
 return {quote,dailyTechnical,revenueHistory};
}
