import {isEtfSymbol} from './catalog';
import {validDate,latestCompletedDate,priceIntegrity} from './data-integrity';
import {nasStockQuote} from './live-market';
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
