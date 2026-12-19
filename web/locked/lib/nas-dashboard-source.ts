import {marketEdgeCache,storeMarketEdge} from './market-edge-cache';
import {repairMarketSnapshotChanges} from './market-change-readthrough';
import {withDailyChange,DAILY_CHANGE_REVISION} from './daily-change';
import {NAS_ANALYTICS_BATCH_SIZE} from './nas-page-fetch';
import {parseNasAnalysisShard} from './nas-analysis-shard';
import {buildNasAnalytics} from './nas-analytics';
import {marketReaderEnvironment} from './site-mode';
import {nasR2Configured,createNasObjectReader,nasHash,readNasCommit,readNasCommitFile,type NasIndex} from './nas-institutional-reader';
import {validDate,latestCompletedDate} from './data-integrity';
import type {TodaySnapshot,TodayBatch,TodaySector,TodayQuote,MarketName} from './today-dashboard-model';
type Obj=Record<string,unknown>;
const object=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const num=(v:unknown)=>(typeof v==='number'||typeof v==='string')&&v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
function fail(code:string):never{throw Error(code);}
function identity(v:unknown){const s=String(v||'');return /^(TWSE|TPEx)$/.test(s)?s as MarketName:fail('DASHBOARD_MARKET_INVALID');}
export function normalizeDashboardRoots(market:unknown,sectors:unknown,index:NasIndex):TodaySnapshot{
 const m=object(market),s=object(sectors),gen=m.generationId,date=String(m.targetTradeDate||'');if(typeof gen!=='string'||gen!==s.generationId||gen!==index.generationId||s.targetTradeDate!==date||index.targetTradeDate!==date||!validDate(String(s.targetTradeDate))||!validDate(index.targetTradeDate)||String(s.targetTradeDate)>latestCompletedDate()||index.targetTradeDate>latestCompletedDate()||!validDate(date)||date>latestCompletedDate()||!Array.isArray(m.stocks)||m.stocks.length!==m.count||m.stocks.length>5000||!Array.isArray(s.sectors)||s.sectors.length>250||!Array.isArray(index.shards))fail('DASHBOARD_GENERATION_OR_SCHEMA_INVALID');
 if(index.documentType!=='institutional-index'||index.unit!=='shares'||!Number.isSafeInteger(index.count)||index.count!<1||index.shards.length>180||new Set(index.shards.map(e=>e.market+':'+e.prefix)).size!==index.shards.length||!Number.isFinite(Date.parse(String(m.generatedAt))))fail('DASHBOARD_INDEX_INVALID');
 const seen=new Set<string>();const quotes:TodayQuote[]=m.stocks.map(value=>{const r=withDailyChange(object(value)),symbol=String(r.symbol||''),market=identity(r.market),key=market+':'+symbol,close=num(r.close),pct=num(r.changePercent),shares=num(r.shares??r.volume),turnover=num(r.turnover??r.turnoverValue);if(!/^\d{4,6}$/.test(symbol)||seen.has(key)||!validDate(String(r.date))||String(r.date)>date||close!==null&&close<=0||shares!==null&&(!Number.isSafeInteger(shares)||shares<0)||turnover!==null&&turnover<0)fail('DASHBOARD_QUOTE_INVALID');seen.add(key);return {symbol,market,name:String(r.name||symbol),date:String(r.date),close,pct,shares,turnover,open:num(r.open),high:num(r.high),low:num(r.low),previousClose:num(r.previousClose??r.previous),change:num(r.change),previousTradeDate:typeof r.previousTradeDate==='string'?r.previousTradeDate:null,changeComparisonOnly:r.changeComparisonOnly===true};});
 const names=new Set<string>();const parsed:TodaySector[]=s.sectors.map(value=>{const r=object(value),name=String(r.name||'');if(!name||names.has(name)||!Array.isArray(r.members)||!Array.isArray(r.daily))fail('DASHBOARD_SECTOR_INVALID');names.add(name);const members=r.members.map(value=>{const row=object(value),symbol=String(row.symbol||'');if(!/^\d{4,6}$/.test(symbol))fail('DASHBOARD_MEMBER_INVALID');return {symbol,market:identity(row.market)};});if(new Set(members.map(m=>m.market+':'+m.symbol)).size!==members.length)fail('DASHBOARD_MEMBER_DUPLICATED');const daily=r.daily.map(value=>{const d=object(value),date=String(d.date||''),amount=num(d.amount),covered=num(d.covered),total=num(d.total);if(!validDate(date)||date>String(s.targetTradeDate)||covered===null||total===null||!Number.isInteger(covered)||!Number.isInteger(total)||covered<0||covered>total||d.complete===true&&(covered!==total||amount===null))fail('DASHBOARD_SECTOR_DAY_INVALID');return {date,amount,covered,total,complete:d.complete===true};}).sort((a,b)=>a.date.localeCompare(b.date));if(new Set(daily.map(d=>d.date)).size!==daily.length||daily.length>120)fail('DASHBOARD_SECTOR_DATE_DUPLICATED');return {name,members,daily,netAmount:num(r.netAmount),acceleration:num(r.acceleration)};});
 const sourceCalendars=Object.values(index.expectedDatesByMarket||{});if(!sourceCalendars.length||sourceCalendars.some(dates=>!Array.isArray(dates)||!dates.length||dates.length>60||dates.some((d,i)=>!validDate(d)||i>0&&d<=dates[i-1])))fail('DASHBOARD_CALENDAR_INVALID');const calendars=sourceCalendars.flat(),calendar=[...new Set(calendars)].sort();if(!calendar.length||calendar.some(d=>!validDate(d)||d>index.targetTradeDate))fail('DASHBOARD_CALENDAR_INVALID');return {quoteReferenceVersion:DAILY_CHANGE_REVISION,generationId:gen,date,generatedAt:String(m.generatedAt||''),quotes,sectors:parsed,calendar,calendarByMarket:index.expectedDatesByMarket,quoteCount:quotes.length,masterCount:index.count??quotes.length,shardCount:index.shards.length};
}
type Root={snapshot:TodaySnapshot;index:NasIndex;at:number;edgeAt?:number};const roots=new Map<string,Root>();let opening:Promise<Root>|undefined;
function reader(){const env=marketReaderEnvironment();if(!nasR2Configured(env))fail('R2_CREDENTIALS_MISSING');return createNasObjectReader({account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(env.R2_ACCESS_KEY_ID),secretKey:String(env.R2_SECRET_ACCESS_KEY)},fetch,{timeoutMs:3500});}
export async function readDashboardRoot(read:(path:string)=>Promise<Uint8Array>){
 const parse=(b:Uint8Array):unknown=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
 const complete=(index:NasIndex,snapshot:TodaySnapshot)=>{const markets=[...new Set(snapshot.quotes.map(q=>q.market))];return markets.length>0&&markets.every(m=>{const p=index.reportProofs?.[m]?.[snapshot.date];return p?.rawVerified===true&&!!p.source&&/^[a-f0-9]{64}$/.test(p.rawHash);});};
 const committed=await readNasCommit(read);
 let last:unknown;
 try{
  const names=['market_latest.json','sectors_latest.json','institutional_latest.json'];
  const [m,s,i]=await Promise.all(names.map(async path=>committed?
   readNasCommitFile(read,committed,path):parse(await read(path))));
  const index=i as NasIndex,snapshot=normalizeDashboardRoots(await repairMarketSnapshotChanges(m,3200),s,index);
  snapshot.settlementVerified=complete(index,snapshot);
  return {snapshot,index,at:Date.now()};
 }catch(e){if(committed||[403,429].includes((e as {httpStatus?:number}).httpStatus||0))throw e;last=e;}
 try{
  const catalog=parse(await read('nas-v036/latest.json')) as {schemaVersion:string;namespace:string;releases:{generationId:string;targetTradeDate:string;path:string;sha256:string}[]};
  if(catalog.schemaVersion!=='nas-cloud-sync-v1'||catalog.namespace!=='nas-v036'||!Array.isArray(catalog.releases))fail('DASHBOARD_RELEASE_CATALOG_INVALID');
  for(const release of catalog.releases.slice(0,3))try{
   const gen=release.generationId;if(!/^[A-Za-z0-9_-]{1,64}$/.test(gen)||release.path!==`nas-v036/manifests/${gen}.json`||!/^[a-f0-9]{64}$/.test(release.sha256))fail('DASHBOARD_RELEASE_MAPPING_INVALID');
   const bytes=await read(release.path);if(await nasHash(bytes)!==release.sha256)fail('R2_HASH_MISMATCH');
   const manifest=parse(bytes) as {generationId:string;targetTradeDate:string;quality:{dailyMarketPublishable:boolean};files:Record<string,{path:string;bytes:number;sha256:string}>};
   if(manifest.generationId!==gen||manifest.targetTradeDate!==release.targetTradeDate||manifest.quality?.dailyMarketPublishable!==true)fail('DASHBOARD_RELEASE_NOT_PUBLISHABLE');
   const docs=await Promise.all(['market_latest.json','sectors_latest.json','institutional_latest.json'].map(async name=>{const f=manifest.files[name];if(!f||![`nas-v036/generations/${gen}/${name}`,`generations/${gen}/${name}`].includes(f.path)||!Number.isSafeInteger(f.bytes)||f.bytes<1||!/^[a-f0-9]{64}$/.test(f.sha256))fail('DASHBOARD_RELEASE_FILE_INVALID');const data=await read(f.path.startsWith('nas-v036/')?f.path:'nas-v036/'+f.path);if(data.length!==f.bytes||await nasHash(data)!==f.sha256)fail('R2_HASH_MISMATCH');return parse(data);}));
   const index=docs[2] as NasIndex,snapshot=normalizeDashboardRoots(await repairMarketSnapshotChanges(docs[0],3200),docs[1],index);if(snapshot.generationId!==gen||!complete(index,snapshot))fail('DASHBOARD_REPORT_NOT_SETTLED');snapshot.settlementVerified=true;return {snapshot,index,at:Date.now()};
  }catch(e){if([403,429].includes((e as {httpStatus?:number}).httpStatus||0))throw e;last=e;}
 }catch(e){if([403,429].includes((e as {httpStatus?:number}).httpStatus||0))throw e;last=e;}
 throw last||Error('DASHBOARD_NO_VERIFIED_GENERATION');
}
async function openRoot(read:(path:string)=>Promise<Uint8Array>){
 const root:Root=await readDashboardRoot(read),generation=root.snapshot.generationId,prior=roots.get(generation);
 roots.set(generation,root);
 while(roots.size>2)roots.delete(roots.keys().next().value!);
 root.edgeAt=prior?.edgeAt;
 if(root.at-(root.edgeAt||0)>=60_000)try{
  const cache=marketEdgeCache();
  if(cache){
   await storeMarketEdge(cache.put(rootCacheKey(generation),Response.json(root,{headers:{'Cache-Control':'public, max-age=60'}})));
   root.edgeAt=root.at;
  }
 }catch{}
 return root;
}

export async function dashboardBatch(cursor=0,generation='',fresh=false,lean=false):Promise<TodayBatch>{
 if(!Number.isInteger(cursor)||cursor<0||cursor>200||generation&&!/^[A-Za-z0-9_-]{1,64}$/.test(generation))fail('DASHBOARD_CURSOR_INVALID');const read=reader();let root=generation?roots.get(generation)||await cachedRoot(generation):[...roots.values()].at(-1);
 if(!root||!generation&&(fresh||Date.now()-root.at>60000)){root=await openDashboardRoot(read);}
 if(generation&&root.snapshot.generationId!==generation)fail('DASHBOARD_GENERATION_CHANGED');const {snapshot,index}=root,entries=[...index.shards].sort((a,b)=>(a.market+':'+a.prefix).localeCompare(b.market+':'+b.prefix));if(cursor>entries.length)fail('DASHBOARD_CURSOR_INVALID');const selected=entries.slice(cursor,cursor+(lean?1:6)),stocks:TodayBatch['stocks']=[],errors:TodayBatch['errors']=[];let next=0,fatal:Error|undefined;
 const diagnostics:{path:string;indexHashMatched:boolean;contentSha256?:string;sourceGeneration:string|null;records:number;attempts:{path:string;errorCode:string;httpStatus:number|null}[]}[]=[];
 const settled=await Promise.allSettled(Array.from({length:Math.min(4,selected.length)},async()=>{while(next<selected.length&&!fatal){
  const entry=selected[next++],market=identity(entry.market),alias=`institutional/${market}/${entry.prefix}.json`;let path=alias;const attempts:{path:string;errorCode:string;httpStatus:number|null}[]=[];
  try{
   if(!/^[1-9]\d$/.test(entry.prefix))fail('DASHBOARD_SHARD_MAPPING_INVALID');
   const relative=`generations/${snapshot.generationId}/${alias}`,namespaced='nas-v036/'+relative;
   if(![relative,namespaced,alias].includes(entry.path))fail('DASHBOARD_SHARD_MAPPING_INVALID');
   const candidates=entry.path===alias?[alias,relative,namespaced]:[entry.path];
   let accepted=false,last:Error|undefined;
   for(const candidate of [...new Set(candidates)]){path=candidate;try{
    const bytes=await retryShardRead(read,candidate),actual=await nasHash(bytes),matched=bytes.length===entry.bytes&&actual===entry.sha256;
    if(!matched)fail('R2_HASH_MISMATCH');
    const decoded=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(decoded.generationId!==snapshot.generationId||decoded.targetTradeDate!==index.targetTradeDate)
     fail('DASHBOARD_SHARD_GENERATION_MISMATCH');
    const parsed=parseNasAnalysisShard(decoded,market,entry.prefix);
    stocks.push(...parsed.stocks);for(const issue of parsed.issues)errors.push({path:candidate+'#'+issue.symbol,errorCode:issue.errorCode});diagnostics.push({path:candidate,indexHashMatched:matched,contentSha256:actual,sourceGeneration:parsed.sourceGeneration,records:parsed.stocks.length,attempts});accepted=true;break;
   }catch(e){if([403,429].includes((e as {httpStatus?:number}).httpStatus||0))throw e;last=e instanceof Error?e:Error('NAS_ANALYSIS_READ_FAILED');attempts.push({path:candidate,errorCode:/^[A-Z][A-Z0-9_]+$/.test(last.message)?last.message:'NAS_ANALYSIS_JSON_INVALID',httpStatus:(e as {httpStatus?:number}).httpStatus??null});}}
   if(!accepted)throw last||Error('DASHBOARD_SHARD_UNAVAILABLE');
  }catch(e){if([403,429].includes((e as {httpStatus?:number}).httpStatus||0))fatal=e instanceof Error?e:Error('R2_READ_FAILED');errors.push({path,errorCode:e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'R2_DASHBOARD_READ_FAILED'});diagnostics.push({path,indexHashMatched:false,sourceGeneration:null,records:0,attempts});}
 }}));

 for(const result of settled)if(result.status==='rejected'){errors.push({path:'batch:'+cursor,errorCode:'DASHBOARD_WORKER_RETRY_PENDING'});diagnostics.push({path:'batch:'+cursor,indexHashMatched:false,sourceGeneration:null,records:0,attempts:[]});}
 // Keep successful peers even when another object is rate limited or forbidden.

 const analytics=lean?undefined:buildNasAnalytics(snapshot,stocks);console.info(JSON.stringify({event:'nas_analytics_batch',generationId:snapshot.generationId,date:analytics?.tradeDate||snapshot.date,cursor,stocks:stocks.length,twse:stocks.filter(s=>s.market==='TWSE').length,tpex:stocks.filter(s=>s.market==='TPEx').length,activeSectors:analytics?.sectors.filter(s=>s.daily.some(d=>d.amount!==null)).length,validZ20:analytics?.records.filter(r=>r.institution==='total'&&r.status==='VALID').length,aliasDigestDifferences:diagnostics.filter(d=>d.records>0&&!d.indexHashMatched).length,attemptFailures:diagnostics.flatMap(d=>d.attempts).slice(0,8),errors:errors.length,errorCodes:[...new Set(errors.map(e=>e.errorCode))]}));
 const end=cursor+selected.length;return {snapshot:cursor===0?snapshot:undefined,generationId:snapshot.generationId,stocks,analytics,diagnostics,cursor,nextCursor:end<entries.length?end:null,totalShards:entries.length,loadedShards:end,errors,...(fatal?{upstreamStopped:true}: {})};
}

/** Version probe reads one small index, never the121 institutional shards. */
export async function dashboardGeneration(){const read=reader(),committed=await readNasCommit(read);try{const raw=committed?await readNasCommitFile<NasIndex>(read,committed,'institutional_latest.json'):JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await read('institutional_latest.json'))) as NasIndex;if(raw.documentType!=='institutional-index'||raw.unit!=='shares'||!/^[A-Za-z0-9_-]{1,64}$/.test(raw.generationId)||!Array.isArray(raw.shards)||raw.shards.length>180||!validDate(raw.targetTradeDate))throw Error('DASHBOARD_VERSION_INVALID');return {generationId:raw.generationId,updatedAt:raw.generatedAt||null,tradeDate:raw.targetTradeDate,totalShards:raw.shards.length,metadataOnly:true};}catch(error){if(committed)throw error;const {snapshot,index}=await readDashboardRoot(read);return {generationId:snapshot.generationId,updatedAt:snapshot.generatedAt,tradeDate:snapshot.date,totalShards:index.shards.length,metadataOnly:true};}}

async function retryShardRead(read:(path:string)=>Promise<Uint8Array>,path:string){for(let attempt=0;;attempt++)try{return await read(path);}catch(e){const status=(e as any)?.httpStatus,transient=status?[408,500,502,503,504].includes(status):/TIMEOUT|NETWORK|FETCH|AbortError|TimeoutError/i.test(String((e as any)?.code||'')+' '+String((e as any)?.message||'')+' '+String((e as any)?.name||''));if(attempt>=1||!transient)throw e;await new Promise(r=>setTimeout(r,250*(attempt+1)));}}
/** Root documents seed the UI independently of the121-shard analytics job. */
function openDashboardRoot(read:(path:string)=>Promise<Uint8Array>){
 opening??=openRoot(read).finally(()=>{opening=undefined;});
 return opening;
}
export async function dashboardRoots(fresh=false){
 const latest=[...roots.values()].at(-1);
 const root=!fresh&&latest&&Date.now()-latest.at<60000?latest:await openDashboardRoot(reader());return {snapshot:root.snapshot,generationId:root.snapshot.generationId,totalShards:root.index.shards.length,batchSize:NAS_ANALYTICS_BATCH_SIZE,rootOnly:true};}

const rootCacheKey=(generation:string)=>'https://stock-lens-unlocked-jacky.pages.dev/__nas-roots-v2/'+generation;
async function cachedRoot(generation:string):Promise<Root|undefined>{try{const cache=marketEdgeCache();if(!cache)return;const response=await cache.match(rootCacheKey(generation));if(!response)return;const text=await response.text();if(text.length>4000000)return;const value=JSON.parse(text);if(value?.snapshot?.generationId!==generation||value?.index?.generationId!==generation||!Array.isArray(value.snapshot.quotes)||value.snapshot.quotes.length>5000||!Array.isArray(value.index.shards)||value.index.shards.length>180||!Number.isFinite(value.at)||Date.now()-value.at>60000)return;roots.set(generation,value);while(roots.size>2)roots.delete(roots.keys().next().value!);return value;}catch{return;}}
