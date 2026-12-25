import {MA_CROSS_PAGE_SIZE,screenMaCross} from './screen-ma-cross';
import {isEtfSymbol} from './catalog';
import {summarizeHotHistory} from './hot-stock-ranking';
import {validDate,latestCompletedDate,priceIntegrity} from './data-integrity';
import {nasStockQuote} from './live-market';
import {MARKET_READER_ORIGIN} from './market-reader-protocol';
import {createNasObjectReader,nasR2Configured,nasHash} from './nas-institutional-reader';
import {marketReaderEnvironment} from './site-mode';
import {registerStockIdentity,stockIdentity} from './stock-universe';

type Market='TWSE'|'TPEx';
type FileInfo={path:string;sha256:string;bytes:number};
type Release={generationId:string;targetTradeDate:string;generatedAt:string;files:Record<string,FileInfo>;namespace:string};
const etfFile='etfs_latest.json';
const reader=()=>{
 const env=marketReaderEnvironment();
 return nasR2Configured(env)?createNasObjectReader({
  account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
  accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||''),
 },fetch,{timeoutMs:2500}):null;
};
const decode=(raw:Uint8Array)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
const isGeneration=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(value);
const validRelease=(doc:any)=>isGeneration(doc?.generationId)&&validDate(doc.targetTradeDate)&&
 doc.targetTradeDate<=latestCompletedDate()&&Number.isFinite(Date.parse(doc.generatedAt))&&doc.files?.[etfFile];
async function fetchRelease():Promise<Release|null>{
 const read=reader();if(!read)return null;
 const [catalog,legacy]=await Promise.allSettled(['nas-v036/latest.json','latest.json'].map(path=>read(path).then(decode)));
 const candidates:Release[]=[];
 if(legacy.status==='fulfilled'&&validRelease(legacy.value))candidates.push({...legacy.value,namespace:''});
 if(catalog.status==='fulfilled'&&catalog.value?.schemaVersion==='nas-cloud-sync-v1'&&catalog.value.namespace==='nas-v036'){
  for(const ref of (Array.isArray(catalog.value.releases)?catalog.value.releases:[]).slice(0,3)){
   if(!isGeneration(ref.generationId)||ref.path!==`nas-v036/manifests/${ref.generationId}.json`||!/^[a-f0-9]{64}$/.test(ref.sha256))continue;
   try{
    const bytes=await read(ref.path);if(await nasHash(bytes)!==ref.sha256)continue;
    const doc=decode(bytes);
    if(doc.quality?.dailyMarketPublishable===true&&validRelease(doc)&&doc.generationId===ref.generationId&&doc.targetTradeDate===ref.targetTradeDate){
     candidates.push({...doc,namespace:'nas-v036/'});break;
    }
   }catch{}
  }
 }
 return candidates.sort((a,b)=>b.targetTradeDate.localeCompare(a.targetTradeDate)||b.generationId.localeCompare(a.generationId))[0]||null;
}
let releaseCache:{at:number;value:Release|null}|undefined;
let pendingRelease:ReturnType<typeof fetchRelease>|undefined;
async function dailyRelease(refresh=false){
 if(!refresh&&releaseCache&&Date.now()-releaseCache.at<30_000)return releaseCache.value;
 pendingRelease??=fetchRelease().finally(()=>{pendingRelease=undefined;});
 const result=await pendingRelease, retained=releaseCache?.value;
 const latest=retained&&(!result||retained.targetTradeDate>result.targetTradeDate||
  retained.targetTradeDate===result.targetTradeDate&&retained.generationId>result.generationId)?retained:result;
 releaseCache={at:Date.now(),value:latest};
 return latest;
}
const documents=new Map<string,{bytes:number;task:Promise<any>}>();
const dailyCacheLimit=3_000_000;
let dailyCacheBytes=0;
function removeDocument(key:string){
 const entry=documents.get(key);if(!entry)return;
 dailyCacheBytes-=entry.bytes;
 documents.delete(key);
}
async function readDocument(release:Release,name:string){
 const file=release.files[name];if(!file)return null;
 const relative=`generations/${release.generationId}/${name}`,path=release.namespace+relative;
 if(![relative,path].includes(file.path)||!Number.isSafeInteger(file.bytes)||file.bytes<1||!/^[a-f0-9]{64}$/.test(file.sha256))return null;
 const key=path+':'+file.sha256;
 let task=documents.get(key)?.task;
 if(!task){
  task=(async()=>{
   const read=reader();if(!read)return null;
   const raw=await read(path);
   if(raw.length!==file.bytes||await nasHash(raw)!==file.sha256)return null;
   const doc=decode(raw);
   return doc.generationId===release.generationId&&doc.targetTradeDate===release.targetTradeDate?doc:null;
  })().catch(()=>null).then(doc=>{if(!doc&&documents.get(key)?.task===task)removeDocument(key);return doc;});
  if(file.bytes<=dailyCacheLimit){
   while(documents.size&&(documents.size>=30||dailyCacheBytes+file.bytes>dailyCacheLimit))removeDocument(documents.keys().next().value!);
   documents.set(key,{bytes:file.bytes,task});
   dailyCacheBytes+=file.bytes;
  }
 }
 return task;
}
const label=(market:Market)=>market==='TPEx'?'上櫃':'上市';
async function etfs(release:Release){
 const doc=await readDocument(release,etfFile);
 return doc?.documentType==='etf-daily-summary'&&Array.isArray(doc.stocks)&&doc.count===doc.stocks.length?doc.stocks:[];
}
export async function registerNasEtfs(refresh=false){
 const release=await dailyRelease(refresh);if(!release)return;
 for(const row of await etfs(release)){
  if(!isEtfSymbol(row?.symbol)||!['TWSE','TPEx'].includes(row.market)||typeof row.name!=='string')continue;
  const market=label(row.market);
  if(stockIdentity(row.symbol))continue;
  try{registerStockIdentity({id:row.symbol,name:row.name,fullName:row.name,market,identitySource:'NAS R2 ETF closing publication'});}catch{}
 }
}
const crossShardName = /^daily\/(TWSE|TPEx)\/([1-9]\d)\.json$/;

export function maCrossShardRecords(doc: any, market: Market, prefix: string, targetDate: string) {
 if(doc?.documentType!=='daily-price-shard'||doc.market!==market||doc.prefix!==prefix||doc.unit!=='shares'||
    !doc.stocks||typeof doc.stocks!=='object'||Array.isArray(doc.stocks))return null;
 return Object.entries(doc.stocks).flatMap(([symbol,value])=>{
  if(!/^[1-9][0-9]{3}$/.test(symbol)||!symbol.startsWith(prefix))return [];
  const rows=(value as {bars?:unknown})?.bars;
  if(!Array.isArray(rows))return [];
  const closes=new Map<string,{date:string;close:number}>();
  for(const row of rows){
   if(!Array.isArray(row)||row.length!==7)continue;
   const [date,,,,close,shares,vendor]=row;
   if(typeof date==='string'&&validDate(date)&&date<=targetDate&&typeof close==='number'&&
      Number.isFinite(close)&&close>0&&Number.isSafeInteger(shares)&&shares>0&&(vendor===0||vendor===1)){
    closes.set(date,{date,close});
   }
  }
  const cross=screenMaCross([...closes.values()]);
  return [{symbol,market,date:cross?.date,maCross:cross,storedBars:rows.length,validBars:closes.size}];
 });
}

type DailyScreen='ma-cross'|'hot-history';
function hotHistoryShard(doc:Parameters<typeof maCrossShardRecords>[0],market:Market,prefix:string,date:string){
 if(doc?.documentType!=='daily-price-shard'||doc.market!==market||doc.prefix!==prefix||doc.unit!=='shares'||
    !doc.stocks||typeof doc.stocks!=='object'||Array.isArray(doc.stocks))return null;
 return Object.entries(doc.stocks).flatMap(([symbol,stock])=>{
  if(!/^[1-9][0-9]{3}$/.test(symbol)||!symbol.startsWith(prefix))return [];
  const row=summarizeHotHistory((stock as {bars?:unknown})?.bars,symbol,market,date);
  return row?[row]:[];
 });
}

/** Approved daily release shards, a bounded prefix page per request. No individual-stock reads. */
async function dailyScreenPage<T>(screen:DailyScreen,project:(doc:any,market:Market,prefix:string,date:string)=>T[]|null,
 cursor?:string,generation='',refresh=false){
 const release=await dailyRelease(refresh);
 if(!release)throw Error('R2_DAILY_RELEASE_UNAVAILABLE');
 if(generation&&release.generationId!==generation)throw Error('DASHBOARD_GENERATION_CHANGED');
 const paths=Object.keys(release.files).filter(name=>crossShardName.test(name)).sort();
 const offset=Number(cursor??0),batch=paths.slice(offset,offset+MA_CROSS_PAGE_SIZE);
 const pages=await Promise.all(batch.map(async name=>{
  const [,market,prefix]=crossShardName.exec(name)!;
  const rows=project(await readDocument(release,name),market as Market,prefix,release.targetTradeDate);
  return {path:release.namespace+'generations/'+release.generationId+'/'+name,rows};
 }));
 if(pages.some(p=>p.rows===null))throw Error('R2_DAILY_CROSS_SHARD_UNAVAILABLE');
 return {kind:screen,asOf:release.targetTradeDate,generationId:release.generationId,totalShards:paths.length,
  cursor:offset,nextCursor:offset+batch.length<paths.length?offset+batch.length:null,
  sources:pages.filter(p=>p.rows!==null).map(p=>p.path),
  failed:pages.filter(p=>p.rows===null).map(p=>p.path),records:pages.flatMap(p=>p.rows??[])};
}

export const readNasMaCrossPage=(cursor?:string,generation='',refresh=false)=>
 dailyScreenPage('ma-cross',maCrossShardRecords,cursor,generation,refresh);
export const readNasHotHistoryPage=(cursor?:string,generation='',refresh=false)=>
 dailyScreenPage('hot-history',hotHistoryShard,cursor,generation,refresh);
const maxMaCrossShards=180;

/** Keep the 50-subrequest budget and per-invocation CPU bounded. The public
 * Source page route verifies checksums and projects six shards at a time. */
async function dailyScreenMarket<T>(screen:DailyScreen,
 project:(doc:any,market:Market,prefix:string,date:string)=>T[]|null,refresh:boolean){
 const first=await dailyScreenPage(screen,project,undefined,'',refresh);
 type DailyScreenPage=typeof first;
 const {asOf,generationId,totalShards}=first;
 if(totalShards<1||totalShards>maxMaCrossShards)throw Error('R2_DAILY_CROSS_SHARD_UNAVAILABLE');
 const expectedSourceCount=(offset:number)=>Math.min(MA_CROSS_PAGE_SIZE,totalShards-offset);
 const pages:DailyScreenPage[]=[first];
 let cursor=MA_CROSS_PAGE_SIZE;
 const controller=new AbortController();
 const deadline=AbortSignal.timeout(25000);
 try{
  await Promise.all(Array.from({length:3},async()=>{
   while(cursor<totalShards&&!controller.signal.aborted){
    const offset=cursor;
    cursor+=MA_CROSS_PAGE_SIZE;
    const url=new URL('/api/today-dashboard',MARKET_READER_ORIGIN);
    url.search=new URLSearchParams({screen,cursor:String(offset),generation:generationId}).toString();
    // workerd supports manual redirect handling. A 3xx response fails response.ok.
    const response=await fetch(url,{redirect:'manual',
     signal:AbortSignal.any([controller.signal,deadline,AbortSignal.timeout(11000)])})
     .catch(()=>{throw Error('R2_DAILY_CROSS_PAGE_FETCH_FAILED');});
    if(!response.ok){
     void response.body?.cancel().catch(()=>{});
     throw Error(response.status===409?'DASHBOARD_GENERATION_CHANGED':'R2_DAILY_CROSS_SHARD_UNAVAILABLE');
    }
    const page:DailyScreenPage=await response.json();
    if(page?.kind!==screen||page.asOf!==asOf||page.generationId!==generationId||
       page.totalShards!==totalShards||page.cursor!==offset||
       page.nextCursor!==(offset+MA_CROSS_PAGE_SIZE<totalShards?offset+MA_CROSS_PAGE_SIZE:null)||
       !Array.isArray(page.failed)||page.failed.length||!Array.isArray(page.sources)||
       page.sources.length!==expectedSourceCount(offset)||!Array.isArray(page.records)){
     throw Error('R2_DAILY_CROSS_PAGE_INVALID');
    }
    pages[offset/MA_CROSS_PAGE_SIZE]=page;
   }
  }));
 }finally{controller.abort();}
 const sources=pages.flatMap(page=>page.sources);
 const records=pages.flatMap(page=>page.records);
 if(sources.length!==totalShards||new Set(sources).size!==totalShards||!records.length){
  throw Error('R2_DAILY_CROSS_PAGE_INVALID');
 }
 return {kind:screen+'-market',asOf,generationId,totalShards,sources,records};
}

export const readNasMaCrossMarket=(refresh=false)=>dailyScreenMarket('ma-cross',maCrossShardRecords,refresh);
export const readNasHotHistoryMarket=(refresh=false)=>dailyScreenMarket('hot-history',hotHistoryShard,refresh);

export async function readNasHotHistoryStock(symbol:string,market:Market,date:string){
 const release=await dailyRelease();
 if(!release||release.targetTradeDate<date)return null;
 const prefix=symbol.slice(0,2),shard=await readDocument(release,`daily/${market}/${prefix}.json`);
 if(shard?.documentType!=='daily-price-shard'||shard.market!==market||shard.prefix!==prefix||shard.unit!=='shares')return null;
 return summarizeHotHistory(shard.stocks?.[symbol]?.bars,symbol,market,date);
}

function numeric(value:unknown){
 const number=typeof value==='string'&&value.trim()?Number(value):value;
 return typeof number==='number'&&Number.isFinite(number)?number:null;
}
export async function readNasDailyPublication(symbol:string,market:Market,refresh=false,includeBars=true){
 const release=await dailyRelease(refresh);if(!release)return null;
 const prefix=symbol.slice(0,2),etf=isEtfSymbol(symbol),source='NAS R2 / '+market;
 const [shard,summary]=await Promise.all([
  includeBars||!etf?readDocument(release,`daily/${market}/${prefix}.json`):null,
  etf?etfs(release):[],
 ]);
 const stock=shard?.documentType==='daily-price-shard'&&shard.market===market&&shard.prefix===prefix&&shard.unit==='shares'?
  shard.stocks?.[symbol]:null;
 const row=etf?summary.find((r:any)=>r.symbol===symbol&&r.market===market):stock?.quote;
 if(!stock&&!row)return null;
 const quote=row&&validDate(row.date)&&row.date<=release.targetTradeDate?nasStockQuote({
  ...row,symbol,market,open:numeric(row.open),high:numeric(row.high),low:numeric(row.low),close:numeric(row.close),
  shares:numeric(row.shares??(shard?.unit==='shares'?row.volume:null)),previousClose:numeric(row.previousClose),change:numeric(row.change),pct:numeric(row.changePercent),
 },release.generatedAt):null;
 const bars=(includeBars&&Array.isArray(stock?.bars)?stock.bars:[]).flatMap((tuple:any)=>{
  if(!Array.isArray(tuple)||tuple.length!==7)return [];
  const [date,open,high,low,close,volume,vendor]=tuple;
  if(!validDate(date)||date>release.targetTradeDate||!Number.isSafeInteger(volume)||volume<=0||![0,1].includes(vendor))return [];
  try{return [priceIntegrity({symbol,market:label(market),date,open,high,low,close,volume,
   provider:'nas-r2',source:vendor?'NAS R2 / Yahoo 日 K 回補':source,volumeBasis:vendor?'yahoo':'official',
  },{symbol,market:label(market)})];}catch{return [];}
 });
 const institutional=(Array.isArray(stock?.institutional)?stock.institutional:row?.institutional?[
  ['date','foreign','trust','dealer','total'].map(key=>row.institutional[key])]:[]).flatMap((tuple:any)=>{
  if(!Array.isArray(tuple)||tuple.length!==5)return [];
  const [date,foreign,trust,dealer,total]=tuple;
  return validDate(date)&&date<=release.targetTradeDate&&[foreign,trust,dealer,total].every(Number.isSafeInteger)&&foreign+trust+dealer===total?
   [{symbol,date,foreign,trust,dealer,total,source,unit:'shares'}]:[];
 });
 const technical=etf?row?.technical:stock?.technical;
 return {generationId:release.generationId,targetTradeDate:release.targetTradeDate,quote,bars,institutional,
  dailyTechnical:technical?.date===(quote?.tradeDate||bars.at(-1)?.date)&&technical?.symbol===symbol&&technical?.market===market?technical:null};
}

export async function readMarketChips(refresh=false){
 const name='market_chips_latest.json',release=await dailyRelease(refresh);
 let doc=release&&await readDocument(release,name);
 if(!doc){const read=reader();doc=read&&await read(name).then(decode).catch(()=>null);}
 const report=doc?.documentType==='market-chips'&&validDate(doc.targetTradeDate)&&doc.values?doc:null;
 return {asOf:report?.targetTradeDate??null,report};
}

/** Select the last official stock close of each quarter from verified R2 shards. */
export async function readNasQuarterClosingPrices(symbol:string,market:Market,through:string,latestPeriod:number,known:readonly {date:string;close:number}[]){
 const quarters=Array.from({length:12},(_,i)=>{
  const period=latestPeriod-i,year=Math.floor(period/4),number=period%4+1,month=number*3;
  const end=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
  const publishedThrough=new Date(Date.UTC(year,month,10)).toISOString().slice(0,10);
  return {month:end.slice(0,7),end,publishedThrough};
 }).filter(q=>q.end<through);
 const closes=new Map<string,{date:string;close:number}>();
 function collect(quarter:typeof quarters[number],rows:readonly {date:string;close:number}[]){
  const cutoff=Date.parse(quarter.end)-10*86400_000;
  for(const row of rows){
   if(row.date.slice(0,7)!==quarter.month||Date.parse(row.date)<cutoff||!Number.isFinite(row.close)||row.close<=0)continue;
   if(row.date>(closes.get(quarter.month)?.date||''))closes.set(quarter.month,row);
  }
 }
 for(const quarter of quarters)collect(quarter,known);
 const read=reader(),missing=quarters.filter(q=>!closes.has(q.month));
 if(!read||!missing.length)return [...closes].map(([month,row])=>({month,close:row.close}));
 const catalog=await read('nas-v036/latest.json').then(decode).catch(()=>null);
 if(catalog?.schemaVersion!=='nas-cloud-sync-v1'||catalog.namespace!=='nas-v036'||!Array.isArray(catalog.releases))
  return [...closes].map(([month,row])=>({month,close:row.close}));
 const refs=catalog.releases.filter((ref:any)=>isGeneration(ref?.generationId)&&validDate(ref?.targetTradeDate)&&
  ref.path===`nas-v036/manifests/${ref.generationId}.json`&&/^[a-f0-9]{64}$/.test(ref.sha256))
  .sort((a:any,b:any)=>a.targetTradeDate.localeCompare(b.targetTradeDate)||b.generationId.localeCompare(a.generationId));
 const path=`daily/${market}/${symbol.slice(0,2)}.json`;
 for(let index=0;index<missing.length;index+=2)await Promise.all(missing.slice(index,index+2).map(async quarter=>{
  const ref=refs.find((row:any)=>row.targetTradeDate>=quarter.end&&row.targetTradeDate<=quarter.publishedThrough&&row.targetTradeDate<=through);
  if(!ref)return;
  try{
   const bytes=await read(ref.path);if(await nasHash(bytes)!==ref.sha256)return;
   const doc=decode(bytes);
   if(doc.generationId!==ref.generationId||doc.targetTradeDate!==ref.targetTradeDate||doc.quality?.dailyMarketPublishable!==true)return;
   const shard=await readDocument({...doc,namespace:'nas-v036/'},path);
   if(shard?.documentType!=='daily-price-shard'||shard.market!==market||shard.prefix!==symbol.slice(0,2)||shard.unit!=='shares')return;
   const rows=shard.stocks?.[symbol]?.bars;
   if(!Array.isArray(rows))return;
   collect(quarter,rows.flatMap((row:unknown)=>Array.isArray(row)&&row.length===7&&row[6]===0&&validDate(row[0])&&
    typeof row[4]==='number'&&Number.isFinite(row[4])&&row[4]>0?[{date:row[0],close:row[4]}]:[]));
  }catch{}
 }));
 return [...closes].map(([month,row])=>({month,close:row.close}));
}
