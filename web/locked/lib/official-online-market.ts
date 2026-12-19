import {readNasMarketSnapshot} from './nas-market-snapshot';
import {marketEdgeCache} from './market-edge-cache';
import {personalYahooHistory} from './personal-otc-market';
import {personalFinmindHistory} from './personal-finmind';
import {tpexFormatFailure} from './tpex-http-evidence';
import {normalizeOtcMarket,otcCoverage} from './otc-market-adapter';
import {sourceFugleOtcFallback} from './source-fugle-otc';
import {readOrdinaryMarketArray} from './bounded-market-array';
import {tpexOfficialHistory,tpexDatedReference} from './tpex-quote-history';
// Source Sites server-only, public official HTTP reads. No env, DB, Writer or third-party service.
import {fetchOfficialJson} from './official-fetch';
import {parseTwseMiIndex,parseTpexDaily} from './market-daily';
import {officialTradingCalendar} from './official-institutional-page';
import {parseTpexPriceTable,validatedOfficialPriceRows} from './official-daily';
import {normalizeTwseDay} from './institutional-market-history';
import {parseTpex} from './institutional';
import {normalizeTpexDay,tpexHistoryURL} from './institutional-tpex-history';
import {disclosureDate} from './fundamental-normalization';
import {priceIntegrity,latestCompletedDate,validDate} from './data-integrity';
import {assertDataset} from './dataset-validation';
import {canonicalMarketRecord} from './canonical-market';
import {classificationFor} from './classification-snapshot';
import {institutionalFlowView} from './remote-institutional-reader';
import {analyze} from './analysis';
import {officialHistoryReadthrough} from './official-history-readthrough';
import {parseOfficialPriceMonth} from './official-price-history';
import catalog from './data/stocks.json';
export const OFFICIAL_ONLINE_VERSION='sites-official-online-v1';
const endpoints={
 'price:TWSE':'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=ALLBUT0999&response=json',
 'price:TPEx':'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes',
 'institutional:TWSE':'https://www.twse.com.tw/rwd/zh/fund/T86?selectType=ALLBUT0999&response=json',
 'institutional:TPEx':'https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading',
};
type Kind='price'|'institutional';type Market='TWSE'|'TPEx';
type Publication={market:Market;date:string;rows:any[];fetchedAt:string;rootHash:string;recordCount:number;sourceRecordCount:number;excluded:Record<string,number>;source:string;completeness:'partial';coverage?:any};
type State={value:Publication|null;checkedAt:number;errorCode:string|null;httpStatus:number|null;networkMs:number;verifyMs:number};
const stockIndex=new Map(catalog.stocks.map(s=>[s.id,s]));
function allowedPublicationSource(key:string,source:string,date:string){
 if([endpoints[key as keyof typeof endpoints],...(key==='price:TPEx'?['https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes']:[])].includes(source))return true;
 try{const u=new URL(source);if(u.origin!=='https://www.tpex.org.tw'||u.username||u.password)return false;
 const expected=key==='price:TPEx'?'/www/zh-tw/afterTrading/dailyQuotes':key==='institutional:TPEx'?'/www/zh-tw/insti/dailyTrade':null;
 return u.pathname===expected&&u.searchParams.get('date')===date.replaceAll('-','/')&&u.searchParams.get('id')===''&&u.searchParams.get('response')==='json'&&(key!=='institutional:TPEx'||u.searchParams.get('type')==='Daily'&&u.searchParams.get('sect')==='EW')&&[...u.searchParams.keys()].every(k=>['date','id','response','type','sect'].includes(k));
 }catch{return false;}
}

const cache=new Map<string,State>(),pending=new Map<string,Promise<any>>();let active=0;
const errorCode=(e:unknown)=>e instanceof Error&&/^[A-Z][A-Z0-9_]{1,90}$/.test(e.message)?e.message:e instanceof Error&&/Timeout|Abort/.test(e.name)?'OFFICIAL_ONLINE_TIMEOUT':'OFFICIAL_ONLINE_NETWORK_ERROR';
async function sha(text:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function json(url:string,timeoutMs=4500){
 const started=performance.now();const response=await fetchOfficialJson(url,{redirect:'manual',signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json','User-Agent':'StockLensV2/2.0'}});
 console.info(JSON.stringify({event:'official_online_http',origin:new URL(url).origin,path:new URL(url).pathname,httpStatus:response.status,wallMs:Math.round(performance.now()-started)}));
 if(!response.ok){await response.body?.cancel();throw Error('OFFICIAL_ONLINE_HTTP_'+response.status);}
 if(!/application\/json|text\/json/i.test(response.headers.get('content-type')||'')){await response.body?.cancel();throw Error('OFFICIAL_ONLINE_CONTENT_TYPE_INVALID');}
 if(['/openapi/v1/tpex_mainboard_daily_close_quotes','/openapi/v1/tpex_mainboard_quotes'].includes(new URL(url).pathname)){const parsed=await readOrdinaryMarketArray(response);return {data:parsed.rows,status:response.status,url,sourceSummary:{totalRows:parsed.totalRows,excludedNonOrdinary:parsed.excludedRows}};}
 const reader=response.body?.getReader();if(!reader)throw Error('OFFICIAL_ONLINE_BODY_EMPTY');const decode=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;const deadline=Date.now()+timeoutMs;
 try{for(;;){let timer:any;const r:any=await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('OFFICIAL_ONLINE_BODY_TIMEOUT')),Math.max(0,deadline-Date.now()));})]).finally(()=>clearTimeout(timer));if(r.done)break;bytes+=r.value.byteLength;if(bytes>2000000)throw Error('OFFICIAL_ONLINE_BYTE_LIMIT');text+=decode.decode(r.value,{stream:true});}text+=decode.decode();}finally{await reader.cancel().catch(()=>{});}
 if(new URL(url).hostname==='www.tpex.org.tw'&&/^\s*</.test(text))throw Error('OFFICIAL_RESPONSE_HTML');
 let data:any;try{data=JSON.parse(text);}catch{throw Error('OFFICIAL_ONLINE_JSON_INVALID');}return {data,status:response.status,url};
}
function result(s:State,mode:string,network:boolean,dataset:string){return {publication:s.value,online:{protocol:OFFICIAL_ONLINE_VERSION,dataset,market:dataset.split(':')[1],mode,networkSucceeded:network,checkedAt:new Date(s.checkedAt).toISOString(),lastSuccessAt:s.value?.fetchedAt||null,tradeDate:s.value?.date||null,source:s.value?.source||endpoints[dataset as keyof typeof endpoints]||null,httpStatus:s.httpStatus,errorCode:s.errorCode,recordCount:s.value?.recordCount||0,sourceRecordCount:s.value?.sourceRecordCount||0,excluded:s.value?.excluded||{},completeness:'partial',persisted:false,networkMs:s.networkMs,verifyMs:s.verifyMs,cacheScope:'source-isolate',crossIsolateSingleFlight:false,autoRetry:false,...(dataset==='price:TPEx'?{otcCoverage:otcCoverage(s.value,s.errorCode)}:{})}};}
function parse(raw:any,kind:Kind,market:Market){
 let date='',rows:any[]=[],sourceRecordCount=0,excluded:Record<string,number>={};
 if(kind==='price'){
  let parsed:any[];
  if(market==='TWSE'){
   date=String(raw?.date||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
   if(raw?.stat!=='OK')throw Error('OFFICIAL_DISCLOSURE_PENDING');
   parsed=parseTwseMiIndex(raw,date);const table=raw.tables?.find((t:any)=>t.fields?.includes('證券代號')&&t.fields?.includes('收盤價'));sourceRecordCount=table?.data?.length||parsed.length;
  }else if(Array.isArray(raw)){return normalizeOtcMarket(raw);}else{
   date=disclosureDate(raw?.date)||'';
   if(raw?.stat!=='ok'||!validDate(date))throw Error('TPEX_PRICE_SCHEMA_UNVERIFIED');
   parsed=parseTpexPriceTable(raw,date);sourceRecordCount=parsed.length;
   // A dailyQuotes table is not OpenAPI evidence. Its numeric Change must
   // agree with an independently dated prior close before Reader shows color.
   if(parsed.some(r=>!r.name||r.name===r.symbol))throw Error('TPEX_PRICE_FIELDS_UNVERIFIED');
   parsed=parsed.filter(r=>/^[1-9]\d{3}$/.test(r.symbol)&&(!stockIndex.has(r.symbol)||stockIndex.get(r.symbol)?.market==='上櫃'));
  }

  const provider=new Map(parsed.map(r=>[r.symbol,r]));
  rows=validatedOfficialPriceRows(parsed,market==='TWSE'?'上市':'上櫃',date).map(r=>{const original:any=provider.get(r.symbol);const {raw,...clean}=r as any;return {...clean,...(market==='TPEx'?{source:'TPEx 官方 dailyQuotes'}:{}),providerChange:original?.change??null};});
  excluded={UNSUPPORTED_SYMBOL_SCOPE:sourceRecordCount-parsed.length,NO_COMPLETE_OHLC:parsed.length-rows.length};
 }else if(market==='TWSE'){
  date=String(raw?.date||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');if(raw?.stat!=='OK')throw Error('INSTITUTIONAL_DISCLOSURE_PENDING');const day=normalizeTwseDay(date,raw);rows=day.rows;sourceRecordCount=raw.data.length;excluded={OUTSIDE_ORDINARY_STOCK_SCOPE:day.excludedByScope,INVALID_INSTITUTIONAL_ROW:day.quarantine.length};if(day.quarantine.length)throw Error('OFFICIAL_ONLINE_INSTITUTIONAL_ROW_INVALID');
 }else{
  if(!Array.isArray(raw)){date=disclosureDate(raw?.date)||'';const day=normalizeTpexDay(date,raw);if(day.quarantine.length)throw Error('OFFICIAL_ONLINE_INSTITUTIONAL_ROW_INVALID');rows=day.rows;sourceRecordCount=rows.length;}else{
  if(!raw.length||raw.length>3000)throw Error('TPEX_ONLINE_INSTITUTIONAL_SCHEMA_UNVERIFIED');const parsed:any[]=parseTpex(raw);if(parsed.length!==raw.length)throw Error('TPEX_ONLINE_INSTITUTIONAL_FIELDS_UNVERIFIED');rows=parsed;sourceRecordCount=raw.length;const dates=new Set(rows.map(r=>r.date));if(dates.size!==1)throw Error('TPEX_ONLINE_INSTITUTIONAL_MIXED_DATES');date=rows[0].date;assertDataset('institutional',{rows});}
 }
 if(kind==='institutional')assertDataset('institutional',{rows});
 if(!validDate(date)||date>latestCompletedDate()||!rows.length||rows.length>3000)throw Error('OFFICIAL_ONLINE_DATE_OR_COUNT_INVALID');
 return {date,rows,sourceRecordCount,excluded};
}
const priorDays=new Map<string,{at:number;task:Promise<any>}>();
async function previousTwse(date:string){const hit=priorDays.get(date);if(hit&&Date.now()-hit.at<86400000)return hit.task;const task=json('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date='+date.replaceAll('-','')+'&type=ALLBUT0999&response=json',1800).then(r=>{const p=parse(r.data,'price','TWSE');if(p.date!==date)throw Error('OFFICIAL_PREVIOUS_DATE_MISMATCH');return {...p,source:'TWSE MI_INDEX previous official session'};}).catch(e=>{if(priorDays.get(date)?.task===task)priorDays.delete(date);throw e;});if(priorDays.size>=3)priorDays.delete(priorDays.keys().next().value!);priorDays.set(date,{at:Date.now(),task});return task;}
export async function officialOnline(kind:Kind,market:Market,force=false){
 const key=kind+':'+market,hit=cache.get(key),now=Date.now();
 if(hit&&now-hit.checkedAt<(hit.errorCode?60000:force?30000:120000))return result(hit,hit.errorCode?'stale-cache':force?'force-rate-limited':'memory-cache',false,key);
 if(pending.has(key))return pending.get(key)!;
 if(active>=4)return result(hit||{value:null,checkedAt:now,errorCode:'OFFICIAL_ONLINE_BUSY',httpStatus:null,networkMs:0,verifyMs:0},'unavailable',false,key);
 active++;
 const task=(async()=>{const start=performance.now();let status:number|null=null,networkMs=0,verifyMs=0;
  try{
   const edge=marketEdgeCache(),cacheKey='https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/__official-online-cache/v67/'+(market==='TPEx'?'reference-v4/':'')+key;
   if(edge)try{const response=await edge.match(cacheKey);if(response){const saved:State=await response.json();if(saved.value&&Date.now()-saved.checkedAt<(force?30000:120000)&&allowedPublicationSource(key,saved.value.source,saved.value.date)&&saved.value.recordCount===saved.value.rows?.length&&saved.value.recordCount<=3000&&saved.value.rootHash===await sha(JSON.stringify(saved.value.rows))&&validDate(saved.value.date)&&saved.value.date<=latestCompletedDate()&&(!hit?.value||saved.value.date>=hit.value.date)){if(key==='price:TPEx')saved.value.rows=saved.value.rows.map((r:any)=>priceIntegrity(r,{market:'上櫃',tradeDate:saved.value!.date}));cache.set(key,saved);return {...result(saved,force?'force-rate-limited':'edge-cache',false,key),online:{...result(saved,force?'force-rate-limited':'edge-cache',false,key).online,cacheScope:'edge-and-isolate'}};}}}catch{/* Optional cache cannot bypass official validation or break the official read. */}
   let response:any;try{response=await json(key==='institutional:TPEx'?tpexHistoryURL(latestCompletedDate()).toString():endpoints[key as keyof typeof endpoints]);if(key==='institutional:TPEx')normalizeTpexDay(latestCompletedDate(),response.data);}catch(e){
    if(market!=='TPEx')throw e;
    if(kind==='price'&&(tpexFormatFailure(e)||errorCode(e)==='OFFICIAL_ONLINE_HTTP_403')){
     try{response=await json('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');}catch(second){
      if(!tpexFormatFailure(e)||!tpexFormatFailure(second))throw second;
      const date=latestCompletedDate(),url=new URL('https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes');url.search=new URLSearchParams({date:date.replaceAll('-','/'),id:'',response:'json'}).toString();response=await json(url.toString(),2500);
      if(disclosureDate(response.data?.date)!==date)throw Error('TPEX_PRICE_DATE_MISMATCH');
     }
    }else if(kind==='institutional'&&tpexFormatFailure(e)){
     response=await json(endpoints['institutional:TPEx'],2500);
    }else throw e;
   }status=response.status;networkMs=Math.round(performance.now()-start);const begin=performance.now(),p=parse(response.data,kind,market);if(response.sourceSummary){p.sourceRecordCount=response.sourceSummary.totalRows;p.excluded.EXCLUDED_NON_ORDINARY=response.sourceSummary.excludedNonOrdinary;}
   if(kind==='price'&&market==='TWSE')try{
    const prior=new Date(p.date+'T00:00:00Z');do{prior.setUTCDate(prior.getUTCDate()-1);}while([0,6].includes(prior.getUTCDay()));
    let date=prior.toISOString().slice(0,10),ref:any;
    try{ref=await previousTwse(date);}catch(first){let calendar;try{calendar=await officialTradingCalendar(p.date);}catch{throw first;}const actual=calendar.dates.filter(d=>d<p.date).at(-1);if(!actual||actual===date)throw first;date=actual;ref=await previousTwse(date);}
    const bySymbol=new Map(ref.rows.map((r:any)=>[r.symbol,r]));
    p.rows=p.rows.map(r=>{const old:any=bySymbol.get(r.symbol);if(!old||r.providerChange===null||Math.abs((r.close-old.close)-r.providerChange)>0.000001)return r;return priceIntegrity({...r,previousClose:old.close,previousTradeDate:date,previousSource:ref.source},{market:'上市',tradeDate:p.date});});
   }catch{p.excluded.PREVIOUS_CLOSE_UNVERIFIED=p.rows.length;}

   if(kind==='price'&&market==='TPEx'&&p.rows.some(r=>r.changeUnavailable))try{
    const calendar=await officialTradingCalendar(p.date),previousDate=calendar.dates.filter(d=>d<p.date).at(-1)!;
    const url='https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date='+previousDate.replaceAll('-','/')+'&id=&response=json',response=await json(url,2500),previous=parseTpexPriceTable(response.data,previousDate),bySymbol=new Map(previous.map(r=>[r.symbol,r]));
    p.rows=p.rows.map(r=>{if(!r.changeUnavailable)return r;const old:any=bySymbol.get(r.symbol);return tpexDatedReference({...r,market:'上櫃',tradeDate:p.date},old?{...old,date:old.tradeDate,market:'上櫃'}:null);});
    console.info(JSON.stringify({event:'tpex_previous_verified',officialDate:p.date,previousDate,verified:p.rows.filter(r=>r.previousTradeDate===previousDate).length,unverified:p.rows.filter(r=>!r.previousTradeDate).length,source:url,persisted:false}));
   }catch{p.excluded.PREVIOUS_CLOSE_UNVERIFIED=p.rows.filter(r=>r.changeUnavailable).length;}
   if(hit?.value&&p.date<hit.value.date)throw Error('OFFICIAL_ONLINE_REGRESSED_DATE');
   // A dated, validated daily publication remains a usable reference after the
   // short latest-quote TTL expires. Never substitute another session's close.
   if(kind==='price'&&market==='TWSE'){if(priorDays.size>=3&&!priorDays.has(p.date))priorDays.delete(priorDays.keys().next().value!);priorDays.set(p.date,{at:Date.now(),task:Promise.resolve({...p,source:'TWSE MI_INDEX previous official session'})});}
   const rootHash=await sha(JSON.stringify(p.rows));verifyMs=Math.round(performance.now()-begin);
   const value={...p,market,fetchedAt:new Date().toISOString(),source:response.url||endpoints[key as keyof typeof endpoints],rootHash,recordCount:p.rows.length,completeness:'partial' as const},state={value,checkedAt:Date.now(),errorCode:null,httpStatus:status,networkMs,verifyMs};cache.set(key,state);
   if(edge)try{await edge.put(cacheKey,new Response(JSON.stringify(state),{headers:{'Content-Type':'application/json','Cache-Control':'max-age=120'}}));}catch{/* Keep verified isolate state; no D1 write fallback. */}
   console.info(JSON.stringify({event:'sites_official_online',dataset:key,httpStatus:status,officialDate:p.date,records:p.rows.length,excluded:p.excluded,networkMs,verifyMs,persisted:false,...(kind==='price'?{sampleQuotes:p.rows.filter(r=>['1802','2330','2383','1303','3131','6173','6274','3105','1815','3264'].includes(r.symbol)).map(r=>({symbol:r.symbol,tradeDate:r.tradeDate,price:r.close,providerChange:r.providerChange??null,referencePrice:r.previousClose??null,referenceMethod:r.referenceMethod||null,referenceTradeDate:r.referenceTradeDate||r.previousTradeDate||null,verificationStatus:r.verificationStatus||null,previousDate:r.previousTradeDate||null,changePercent:r.changePercent??null}))}:{})}));return result(state,'online-new',true,key);
  }catch(e){if(key==='price:TPEx'){const alternative=await sourceFugleOtcFallback();if(alternative){const value:Publication={...alternative,market:'TPEx',recordCount:alternative.rows.length,completeness:'partial',rootHash:await sha(JSON.stringify(alternative.rows))};const state={value,checkedAt:Date.now(),errorCode:null,httpStatus:200,networkMs,verifyMs};cache.set(key,state);return result(state,'licensed-fugle-fallback',true,key);}}const code=errorCode(e),s={value:hit?.value&&now-Date.parse(hit.value.fetchedAt)<86400000?hit.value:null,checkedAt:now,errorCode:code,httpStatus:status??(Number((e as any)?.httpStatus)||Number(code.match(/HTTP_(\d{3})/)?.[1])||null),networkMs:Math.round(performance.now()-start),verifyMs};cache.set(key,s);console.warn(JSON.stringify({event:'sites_official_online',dataset:key,httpStatus:s.httpStatus,errorCode:code,persisted:false}));return result(s,s.value?'stale-cache':'unavailable',false,key);}
 })().finally(()=>{active--;pending.delete(key);});pending.set(key,task);return task;
}
export function onlineQuote(p:Publication,symbol:string,meta:any){
 const stock=stockIndex.get(symbol),r=p.rows.find(r=>r.symbol===symbol);if(!stock||!r||stock.market!==(p.market==='TWSE'?'上市':'上櫃'))return null;
 return {id:symbol,market:stock.market,name:r.name,officialChangeEvidence:r.officialChangeEvidence,referenceSource:r.referenceSource,referenceMethod:r.referenceMethod,referenceTradeDate:r.referenceTradeDate,verificationStatus:r.verificationStatus,providerChange:r.providerChange,price:r.close,open:r.open,high:r.high,low:r.low,volume:r.volume,turnoverValue:r.turnoverValue,previous:r.previousClose??null,previousTradeDate:r.previousTradeDate??null,change:r.change??null,changePct:r.changePercent??null,changePercent:r.changePercent??null,changeUnavailable:r.changeUnavailable,time:p.date+'T14:30:00+08:00',tradeDate:p.date,fetchedAt:p.fetchedAt,source:p.source,quoteType:r.provider==='fugle'?'vendor-daily':'official-daily',canonical:true,onlineSource:meta,publication:{protocol:OFFICIAL_ONLINE_VERSION,date:p.date,recordCount:p.recordCount,completeness:'partial',rootHash:p.rootHash,verified:true,persisted:false}};
}
export function onlineHeatmap(base:any,sets:any[]){
 let stocks=[...(base?.stocks||[])],coverage={...base?.marketCoverage},dates={...base?.marketDates};
 for(const result of sets){const p:Publication=result.publication;if(!p||dates[p.market]>p.date)continue;const label=p.market==='TWSE'?'上市':'上櫃';const fresh=p.rows.flatMap(r=>{const entry=stockIndex.get(r.symbol);if(!entry||entry.market!==label||r.symbol.startsWith('0'))return [];const record=canonicalMarketRecord({...r,fetchedAt:p.fetchedAt},{symbol:r.symbol,tradeDate:p.date});if(record.status==='invalid')return [];return [{...classificationFor(r.symbol),...record,dataDate:p.date,market:label,referenceStatus:r.changeUnavailable?'unavailable':'verified',officialOnline:{verified:true,rootHash:p.rootHash,protocol:OFFICIAL_ONLINE_VERSION}}];});stocks=[...stocks.filter(s=>s.market!==p.market&&s.market!==label),...fresh];dates[p.market]=p.date;coverage[p.market]={date:p.date,count:fresh.length,recordCount:p.recordCount,completeness:'partial',source:p.source,sourceRecordCount:p.sourceRecordCount,catalogMarketCount:catalog.stocks.filter(s=>s.market===label&&!s.id.startsWith('0')).length,unsupportedOrOtherSecurities:p.excluded.UNSUPPORTED_SYMBOL_SCOPE||0,noCompleteOHLC:p.excluded.NO_COMPLETE_OHLC||0,missingCatalogSymbols:catalog.stocks.filter(s=>s.market===label&&!s.id.startsWith('0')&&!fresh.some(r=>r.symbol===s.id)).map(s=>s.id)};}
 return {...base,stocks:stocks.sort((a,b)=>b.turnoverValue-a.turnoverValue),count:stocks.length,dataDate:Object.values(dates).filter(Boolean).sort().at(-1)||null,marketDates:dates,marketCoverage:coverage,marketTurnover:stocks.reduce((n,s)=>n+s.turnoverValue,0),universeCoverage:Object.fromEntries((['TWSE','TPEx'] as const).map(market=>{const label=market==='TWSE'?'上市':'上櫃',catalogue=catalog.stocks.filter(s=>s.market===label&&!s.id.startsWith('0')),present=new Set(stocks.filter(s=>s.market===label).map(s=>s.symbol));return [market,{catalogueCount:catalogue.length,quoteCount:present.size,catalogueIsTradingUniverse:false,missingCatalogueSymbols:catalogue.filter(s=>!present.has(s.id)).map(s=>s.id)}]})),onlineSources:sets.map(s=>s.online),fetchedAt:new Date().toISOString(),mixedDates:new Set(Object.values(dates).filter(Boolean)).size>1};
}
export async function onlineFlow(base:any,force=false,fallback?:(markets:Market[])=>Promise<any>){
 const nasPrices=readNasMarketSnapshot().catch(()=>null);
 const results=await Promise.all((['TWSE','TPEx'] as const).map(async market=>{
  const [day,published]=await Promise.all([officialOnline('institutional',market,force),nasPrices]);
  const date=day.publication?.date;
  if(!date)return {market,day,price:null};
  const rows=published?.stocks.filter(row=>row.market===market&&row.tradeDate===date)??[];
  const price=rows.length?{date,rows}:(await officialOnline('price',market,false)).publication;
  return {market,day,price};
 }));
 const missing=results.filter(r=>!r.day.publication).map(r=>r.market);
 let data=base||(missing.length&&fallback?await fallback(missing):null);
 for(const {market,day,price} of results){
  const p=day.publication;
  if(p)data=institutionalFlowView(data,{dataset:market+':institutional',...p,generation:p.rootHash} as any,price);
 }
 return {...data,onlineSources:results.map(r=>r.day.online)};
}
const histories=new Map<string,{at:number;task:Promise<any[]>}>();
export async function onlineHistory(data:any,q:any){
 const after=data.bars?.at(-1)?.date,replaceVendorBasis=data.market==='上櫃'&&['yahoo-personal','mis-personal'].includes(q.provider)&&data.bars?.[0]?.provider!=='yahoo-personal';if(!after||after>=q.tradeDate&&!replaceVendorBasis)return data;
 if(data.market==='上櫃'){const vendor=['yahoo-personal','mis-personal'].includes(q.provider),history=await(q.provider==='finmind-personal'?personalFinmindHistory(data.id,q.tradeDate):vendor?(await personalYahooHistory(data.id)).bars:tpexOfficialHistory(data.id,q.tradeDate));if(history.at(-1)?.date!==q.tradeDate)throw Error('TPEX_HISTORY_BEHIND_QUOTE');const keep=vendor?[]:data.bars.filter((b:any)=>b.date<history[0].date),bars=[...keep,...history],last=bars.at(-1);if(q.provider!=='mis-personal'&&(['open','high','low','volume'].some(k=>last[k]!==q[k])||last.close!==q.price))throw Error('TPEX_HISTORY_QUOTE_CONFLICT');const analysis=analyze(bars,data.id);return {...data,bars,analysis,priceDataDate:q.tradeDate,technicalDataDate:q.tradeDate,historyReadError:null,historyReadThrough:{verified:true,to:q.tradeDate,storedThrough:after,persistence:'response-only'},datasets:{...data.datasets,rawPrice:{...data.datasets?.rawPrice,value:bars,dataDate:q.tradeDate},technical:{...data.datasets?.technical,value:analysis,dataDate:q.tradeDate}}};}
 const key=data.id+':'+q.tradeDate,hit=histories.get(key);let task:Promise<any[]>;
 if(hit&&Date.now()-hit.at<120000)task=hit.task;else{
  task=(async()=>{if(after.slice(0,7)!==q.tradeDate.slice(0,7)){const history=await officialHistoryReadthrough(data.id,q.tradeDate);if(history[0].date>after)throw Error('OFFICIAL_ONLINE_HISTORY_BACKFILL_REQUIRED');return history;}const month=q.tradeDate.slice(0,7)+'-01',url='https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date='+month.replaceAll('-','')+'&stockNo='+data.id+'&response=json',r=await json(url),raw=r.data;
   if(raw.stat!=='OK'||raw.date!==month.replaceAll('-','')||!new RegExp('(?:^|\\s)'+data.id+'(?:\\s|$)').test(raw.title||'')||!Array.isArray(raw.data)||raw.data.length>31)throw Error('OFFICIAL_ONLINE_HISTORY_IDENTITY_INVALID');
   const rows=parseOfficialPriceMonth(raw,month.slice(0,7),'上市');if(rows.length!==raw.data.length)throw Error('OFFICIAL_ONLINE_HISTORY_ROW_LOSS');assertDataset('rawPrice',rows,{symbol:data.id,market:data.market});return rows;})();if(histories.size>=8)histories.delete(histories.keys().next().value!);histories.set(key,{at:Date.now(),task});}
 const month=await task,extra=month.filter(r=>r.date>after&&r.date<=q.tradeDate),bars=[...data.bars,...extra],last=bars.at(-1);
 if(last?.date!==q.tradeDate||['open','high','low','volume'].some(k=>last[k]!==q[k])||last.close!==q.price)throw Error('OFFICIAL_ONLINE_HISTORY_QUOTE_CONFLICT');assertDataset('rawPrice',bars,{symbol:data.id,market:data.market});
 const analysis=analyze(bars,data.id);return {...data,bars,analysis,priceDataDate:q.tradeDate,technicalDataDate:q.tradeDate,historyReadError:null,remoteReadError:null,nativeReadError:null,rawPriceStale:false,historyReadThrough:{verified:true,to:q.tradeDate,storedThrough:after,persistence:'response-only'},datasets:{...data.datasets,rawPrice:{...data.datasets?.rawPrice,value:bars,dataDate:q.tradeDate},technical:{...data.datasets?.technical,value:analysis,dataDate:q.tradeDate}}};
}
/** Market HTTP success is not proof that the requested security has a valid quote. */
export function onlineStockResult(response:any,symbol:string){
 const quote=response.publication?onlineQuote(response.publication,symbol,response.online):null;
 const online=quote?response.online:{...response.online,symbol,marketTradeDate:response.online.tradeDate,tradeDate:null,lastSuccessAt:null,networkSucceeded:false,mode:'historical-cache',errorCode:response.online.errorCode||'OFFICIAL_SYMBOL_UNPRICED_OR_NOT_PUBLISHED'};
 return {quote:quote?{...quote,onlineSource:online}:null,online};
}
