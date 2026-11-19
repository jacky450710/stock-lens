import {marketIndexReading} from './today-market-summary';
import {activeTaifexMonth} from './premarket-report';
import {normalizeDailyScreenRecords} from './smart-stock-screen';
import {repairMarketSnapshotChanges} from './market-change-readthrough';
import {withDailyChange} from './daily-change';
import {marketReaderEnvironment} from './site-mode';
import {nasR2Configured,createNasObjectReader,nasHash} from './nas-institutional-reader';
import {nasStockQuote} from './live-market';
import {validDate,latestCompletedDate} from './data-integrity';
type Row=Record<string,unknown>;
const num=(v:unknown)=>typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number.isFinite(Number(v))?Number(v):null:null;
export function normalizeNasMarketSnapshot(value:unknown,hash:string){
 const root=value as {generationId:string;targetTradeDate:string;generatedAt:string;count:number;stocks:Row[]};
 if(!root||!Array.isArray(root.stocks)||root.stocks.length!==root.count||root.count<1||root.count>5000||!root.generationId||!validDate(root.targetTradeDate)||root.targetTradeDate>latestCompletedDate()||!Number.isFinite(Date.parse(root.generatedAt))||!/^[a-f0-9]{64}$/.test(hash))throw Error('NAS_MARKET_SCHEMA_INVALID');
 const seen=new Set<string>(),stocks=root.stocks.map(r=>{r=withDailyChange(r);const symbol=String(r.symbol||''),market=r.market==='TWSE'?'TWSE':r.market==='TPEx'?'TPEx':null,date=String(r.date||r.tradeDate||root.targetTradeDate),close=num(r.close),volume=num(r.shares??r.volume),turnover=num(r.turnover??r.turnoverValue),change=num(r.changePercent);if(!market||!/^\d{4,6}$/.test(symbol)||seen.has(market+':'+symbol)||!validDate(date)||date>root.targetTradeDate||close!==null&&close<=0||volume!==null&&(!Number.isSafeInteger(volume)||volume<0)||turnover!==null&&turnover<0)throw Error('NAS_MARKET_ROW_INVALID');seen.add(market+':'+symbol);return {...r,symbol,name:String(r.name||symbol),market,tradeDate:date,dataDate:date,close,open:num(r.open),high:num(r.high),low:num(r.low),volume,turnoverValue:turnover,changePercent:change,turnoverEstimated:r.turnoverEstimated===true,changeUnavailable:change===null,referenceStatus:change===null?'unavailable':'provided',status:'valid',source:'NAS R2 / '+market,hasTrade:volume===null?undefined:volume>0,nasMarketProof:{verified:true,protocol:'nas-market-v1',generationId:root.generationId,rootHash:hash}};});
 const coverage=Object.fromEntries((['TWSE','TPEx'] as const).map(m=>{const rows=stocks.filter(r=>r.market===m),dates=[...new Set(rows.map(r=>r.tradeDate))].sort();return [m,{date:dates.at(-1)||null,dates,count:rows.length,recordCount:rows.length,rejectedCount:0,completeness:'partial',source:'NAS R2 / '+m}];}));
 return {changeAudit:(root as any).changeAudit,stocks,count:stocks.length,source:'NAS R2 / market_latest.json',generationId:root.generationId,dataDate:root.targetTradeDate,date:root.targetTradeDate,fetchedAt:root.generatedAt,marketDates:{TWSE:coverage.TWSE.date,TPEx:coverage.TPEx.date},marketCoverage:coverage,mixedDates:new Set(stocks.map(r=>r.tradeDate)).size>1,containsEstimatedTurnover:stocks.some(r=>r.turnoverEstimated===true),nasMarket:{verified:true,path:'market_latest.json',generationId:root.generationId,sha256:hash},unavailableCount:0};
}
let cached:{data:ReturnType<typeof normalizeNasMarketSnapshot>;at:number}|undefined;
export async function readNasMarketSnapshot(refresh=false){const env=marketReaderEnvironment();if(!nasR2Configured(env))throw Error('R2_CREDENTIALS_MISSING');if(!refresh&&cached&&Date.now()-cached.at<60000)return cached.data;
 try{const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(env.R2_ACCESS_KEY_ID),secretKey:String(env.R2_SECRET_ACCESS_KEY)}),bytes=await read('market_latest.json'),data=normalizeNasMarketSnapshot(await repairMarketSnapshotChanges(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))),await nasHash(bytes));cached={data,at:Date.now()};return data;}catch(e){if(cached)return {...cached.data,upstreamUnavailable:true};throw e;}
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
 const value={kind:'daily',r2Available:records.length>0,key,generationId:root.generationId,generatedAt:root.generatedAt,asOf:root.targetTradeDate,records,minHistoryDays:daily.minHistoryDays,maxHistoryDays:daily.maxHistoryDays,errors:[]};technicalCache={at:Date.now(),value};return value;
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

/** Only parse the requested quote. Skip the technical summary and cancel the
 * stream as soon as the matching row ends. */
async function selectStock(body:ReadableStream<Uint8Array>,symbol:string,market:string){
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 const stockKey=/"stocks"\s*:\s*\[/,identity=new RegExp('"symbol"\\s*:\\s*(?:"'+symbol+'"|'+symbol+'(?=\\s*[,}]))');
 const structure=/"(?:[^"\\]|\\.)*(?:"|\\?$)|[{}\[\]]/gs;
 let buffer='',foundArray=false,offset=0,start=0,depth=0,bytes=0;
 try{
  for(;;){
   const {value,done}=await reader.read();if(done)break;
   bytes+=value.byteLength;
   if(bytes>4_000_000)throw Error('R2_SIZE_LIMIT');
   buffer+=decoder.decode(value,{stream:true});
   if(!foundArray){
    const match=stockKey.exec(buffer);
    if(!match){buffer=buffer.slice(-64);continue;}
    foundArray=true;buffer=buffer.slice(match.index+match[0].length);
   }
   structure.lastIndex=offset;
   for(let token=structure.exec(buffer);token;token=structure.exec(buffer)){
    // A complete string token is opaque even if it contains braces.
    if(token[0][0]==='"'){if(!/(?:^|[^\\])(?:\\\\)*"$/.test(token[0].slice(1)))break;offset=structure.lastIndex;continue;}
    const char=token[0];
    if(depth===0){
     if(char===']')return new Uint8Array();
     if(char!=='{')throw Error('NAS_MARKET_ROW_INVALID');
     start=token.index;
    }
    if(char==='{'||char==='[')depth++;
    else depth--;
    offset=structure.lastIndex;
    if(depth===0){
     const row=buffer.slice(start,offset);
     if(identity.test(row)){
      const parsed=JSON.parse(row);
      if(String(parsed.symbol)===symbol&&parsed.market===market)return new TextEncoder().encode(row);
     }
    }
   }
   const consumed=depth?start:offset;
   buffer=buffer.slice(consumed);offset-=consumed;start=0;
   if(buffer.length>65_536)throw Error('NAS_MARKET_ROW_SIZE_LIMIT');
  }
  return new Uint8Array();
 }finally{void reader.cancel().catch(()=>{});}
}

export async function readNasStockQuote(symbol:string,market:'上市'|'上櫃',refresh=false){
 const code=market==='上櫃'?'TPEx':'TWSE';
 if(!refresh){
  const recent=todayMarketCache&&Date.now()-todayMarketCache.at<60_000?todayMarketCache:undefined;
  const warm=recent?.value;
  const row=warm?.stocks.find(r=>r.symbol===symbol&&r.market===code);
  if(row){const quote=nasStockQuote({...row,date:row.tradeDate,shares:row.volume,pct:row.changePercent},warm!.fetchedAt);if(quote)return quote;}
 }
 const env=marketReaderEnvironment();
 if(!nasR2Configured(env))return null;
 let uploaded:string|null=null;
 const read=createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',
  accessKey:String(env.R2_ACCESS_KEY_ID||''),secretKey:String(env.R2_SECRET_ACCESS_KEY||'')},fetch,{
  timeoutMs:2500,onResponse:(_,response)=>{uploaded=response.headers.get('Last-Modified');},
  selectBody:body=>selectStock(body,symbol,code),
 });
 const record=await read('market_latest.json');
 if(!record.length)return null;
 const row=withDailyChange(JSON.parse(new TextDecoder().decode(record)));
 return nasStockQuote({...row,symbol,market:code,date:row.date||row.tradeDate,close:num(row.close),open:num(row.open),high:num(row.high),low:num(row.low),shares:num(row.shares??row.volume),pct:row.changePercent},uploaded);
}
