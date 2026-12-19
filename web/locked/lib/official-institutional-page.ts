import {personalFinmindAllowed,personalFinmindInstitutional,personalFinmindInstitutionalWarm} from './personal-finmind';
import {VERIFIED_2026_CLOSURES} from './institutional-calendar-evidence';
import {institutionalPeriods} from './institutional-periods';
import {tpexFormatFailure} from './tpex-http-evidence';
import {readInstitutionalProgress,retainInstitutionalProgress} from './institutional-progress-cache';
import {officialPublicRead} from './official-public-read';
import {normalizeTwseDay} from './institutional-market-history';
import {normalizeTpexDay,tpexHistoryURL} from './institutional-tpex-history';
import {assertInstitutionalShares} from './institutional-units';
import {numberOrNull,validDate,latestCompletedDate} from './data-integrity';
const observed=new Map<string,{at:number;rows:any[]}>();
export function observedOfficialInstitutional(symbol:string,through:string){const hit=observed.get(symbol);return hit&&Date.now()-hit.at<900000?hit.rows.filter(r=>r.date<=through):[];}
export function parseOfficialHolidays(raw:any,year:number){if(raw.stat!=='ok'||raw.date!==year+'0101'||raw.queryYear!==undefined&&Number(raw.queryYear)!==year||!Array.isArray(raw.data)||raw.fields?.join('|')!=='日期|名稱|說明')throw Error('OFFICIAL_CALENDAR_SCHEMA_INVALID');const closed=new Set<string>(year===2026?VERIFIED_2026_CLOSURES:[]);for(const row of raw.data){if(!Array.isArray(row)||!validDate(row[0])||!row[0].startsWith(year+'-'))throw Error('OFFICIAL_CALENDAR_DATE_INVALID');if(!/開始交易|最後交易|恢復交易/.test(row[1])&&/放假|補假|休市|無交易/.test(row[1]+' '+row[2]))closed.add(row[0]);}return closed;}
export async function officialTradingCalendar(through:string){if(!validDate(through)||through>latestCompletedDate())throw Error('OFFICIAL_CALENDAR_RANGE_INVALID');const year=+through.slice(0,4),years=[year,...(+through.slice(5,7)<=4?[year-1]:[])],closed=new Set<string>(),sources:string[]=[];for(const y of years){const u='https://www.twse.com.tw/holidaySchedule/holidaySchedule?response=json&queryYear='+y;sources.push(u);for(const date of parseOfficialHolidays(await officialPublicRead(u,'json',2000),y))closed.add(date);}const dates:string[]=[];for(let back=0;back<150&&dates.length<60;back++){const d=new Date(Date.parse(through+'T00:00:00Z')-back*86400000),date=d.toISOString().slice(0,10);if(![0,6].includes(d.getUTCDay())&&!closed.has(date))dates.push(date);}if(dates.length!==60)throw Error('OFFICIAL_CALENDAR_RANGE_INVALID');const ordered=dates.reverse();return {dates:ordered,sources,requestedThrough:through,through:ordered.at(-1)!,verified:true};}
// Cache normalized official days across symbols, not per-stock full-market downloads.
// Bounded to 64 dates / 24 MB, with failed entries removed; no D1 persistence.
const dayCache=new Map<string,{task:Promise<any>;bytes:number;at:number}>();
async function officialDay(market:string,date:string,timeoutMs=3500){const key=market+':'+date,hit=dayCache.get(key);if(hit&&Date.now()-hit.at<900000)return {...await hit.task,cacheMode:'isolate'};const entry={task:null as any,bytes:0,at:Date.now()};
 entry.task=(async()=>{try{
  const edge=(globalThis as any).caches?.default,cacheKey='https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/__institutional-day/v69/'+encodeURIComponent(key),url=market==='上市'?`https://www.twse.com.tw/rwd/zh/fund/T86?date=${date.replaceAll('-','')}&selectType=ALLBUT0999&response=json`:tpexHistoryURL(date).toString();
  let day:any=null;
  if(edge)try{const response=await edge.match(cacheKey);if(response){const text=await response.text();if(text.length<=2000000){const saved=JSON.parse(text);if(saved.tradeDate===date&&saved.market===(market==='上市'?'TWSE':'TPEx')&&saved.url===url&&Date.now()-Date.parse(saved.fetchedAt)<900000&&saved.rows.length===saved.recordCount&&saved.rows.length<=3000){for(const r of saved.rows){assertInstitutionalShares(r);if(r.date!==date||r.market!==market)throw Error('INSTITUTIONAL_CACHE_IDENTITY_INVALID');}day={...saved,cacheMode:'edge'};}}}}catch{}
  if(!day){let raw:unknown,sourceUrl=url;try{raw=await officialPublicRead(url,'json',timeoutMs);}catch(e){
    if(market!=='上櫃'||!tpexFormatFailure(e))throw e;
    // Latest OpenAPI can fill a historical request only if its own publication
    // date equals the requested date. Never relabel today's data as history.
    sourceUrl='https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading';raw=await officialPublicRead(sourceUrl,'json',Math.min(timeoutMs,2500));
   }day={...(market==='上市'?normalizeTwseDay(date,raw):normalizeTpexDay(date,raw)),url,sourceUrl,cacheMode:'official-http'};
   if(edge)try{const safe={...day,quarantine:day.quarantine.map((q:any)=>({symbol:q.symbol,reason:q.reason}))};await edge.put(cacheKey,new Response(JSON.stringify(safe),{headers:{'Content-Type':'application/json','Cache-Control':'max-age=900'}}));}catch{}
  }
  entry.bytes=new TextEncoder().encode(JSON.stringify(day.rows)).byteLength;while(dayCache.size>64||[...dayCache.values()].reduce((n,e)=>n+e.bytes,0)>24000000)dayCache.delete(dayCache.keys().next().value!);return day;
 }catch(e){dayCache.delete(key);if(!(e instanceof Error&&/HTTP_(?:401|403|429)$/.test(e.message)))officialPublicRead.invalidate(market==='上市'?`https://www.twse.com.tw/rwd/zh/fund/T86?date=${date.replaceAll('-','')}&selectType=ALLBUT0999&response=json`:tpexHistoryURL(date).toString());throw e;}})();dayCache.set(key,entry);return entry.task;}

async function discardIncompleteDay(market:string,date:string){
 dayCache.delete(market+':'+date);
 const url=market==='上市'?`https://www.twse.com.tw/rwd/zh/fund/T86?date=${date.replaceAll('-','')}&selectType=ALLBUT0999&response=json`:tpexHistoryURL(date).toString();officialPublicRead.invalidate(url);
 const edge=(globalThis as {caches?:{default?:Cache}}).caches?.default;
 try{await edge?.delete?.('https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/__institutional-day/v69/'+encodeURIComponent(market+':'+date));}catch{/* Optional cache cannot prevent a bounded retry. */}
}
/** Invalidate a single dated official read when a verified T86 correction
 * supersedes it, instead of waiting out the 900-second cache. */
export async function invalidateOfficialInstitutionalDay(market:string,date:string){
 await discardIncompleteDay(market,date);
}
export function normalizeTwseCorrections(raw:any,date:string,sourceUrl:string){
 const day=normalizeTwseDay(date,raw),code=raw.fields.indexOf('證券代號');
 const byId=new Map<string,unknown[]|null>();
 for(const item of raw.data){
  const symbol=String(item[code]).trim();
  byId.set(symbol,byId.has(symbol)?null:item);
 }
 const rows=new Map<string,ReturnType<typeof normalizeTwseDay>['rows'][number]&{
  symbol:string;sourceUrl:string;fetchedAt:string;unit:string;institutionalBasis:string;foreignDealer:number;foreignExDealer:number
 }>();
 for(const row of day.rows){
 const symbol=row.id,source=byId.get(symbol);
 if(!source)continue;
 const net=numberOrNull(source[raw.fields.indexOf('外資自營商買賣超股數')]);
 const buy=numberOrNull(source[raw.fields.indexOf('外資自營商買進股數')]),sell=numberOrNull(source[raw.fields.indexOf('外資自營商賣出股數')]);
 if(net===null||!Number.isSafeInteger(net)||row.foreign+net+row.trust+row.dealer!==row.total)continue;
 const foreignBuy=Number.isSafeInteger(row.foreignBuy)&&Number.isSafeInteger(buy)?row.foreignBuy!+buy!:undefined;
 const foreignSell=Number.isSafeInteger(row.foreignSell)&&Number.isSafeInteger(sell)?row.foreignSell!+sell!:undefined;
 const basis='TWSE-foreign-includes-foreign-dealer',result={...row,symbol,foreignExDealer:row.foreign,foreignDealer:net,
  foreign:row.foreign+net,foreignBuy,foreignSell,basis,institutionalBasis:basis,sourceUrl,fetchedAt:day.fetchedAt,unit:'shares'};
 try{assertInstitutionalShares(result);rows.set(symbol,result);}catch{continue;}
}

 return rows;
}
export function normalizeTwseInstitutionalCorrection(raw:any,symbol:string,date:string,sourceUrl:string){
 return normalizeTwseCorrections(raw,date,sourceUrl).get(symbol)??null;
}
const normalized=new WeakMap<object,ReturnType<typeof normalizeTwseCorrections>>();
export async function freshTwseCorrections(date:string){
 if(!validDate(date)||date>latestCompletedDate())throw Error('INVALID_T86_DATE');
 const url=`https://www.twse.com.tw/rwd/zh/fund/T86?date=${date.replaceAll('-','')}&selectType=ALLBUT0999&response=json`;
 const raw=await officialPublicRead(url,'json',5500);
 if(raw?.date!==date.replaceAll('-',''))throw Error('INVALID_T86_DATE');
 const rows=normalized.get(raw)??normalizeTwseCorrections(raw,date,url);
 normalized.set(raw,rows);
 return rows;
}
export async function freshTwseInstitutionalRow(symbol:string,date:string){
 if(!/^[1-9]\d{3}$/.test(symbol)||!validDate(date)||date>latestCompletedDate())return null;
 return (await freshTwseCorrections(date)).get(symbol)??null;
}
export async function officialInstitutionalPage(symbol:string,market:string,through:string,before?:string,requestedDates?:string[],nas?:{calendarDates:string[];calendarVerified:boolean;days:any[];asOf:string} | null){
 if(!/^\d{4}$/.test(symbol)||!['上市','上櫃'].includes(market))throw Error('INSTITUTIONAL_HISTORY_IDENTITY_INVALID');const calendar=nas?.calendarVerified&&nas.asOf===through&&nas.calendarDates.length&&nas.calendarDates.at(-1)===through?
  {dates:nas.calendarDates,through,sources:['NAS R2 official market calendar'],verified:true}:await officialTradingCalendar(through);through=calendar.through;if(before&&(!validDate(before)||before>through||before<calendar.dates[0]))throw Error('INSTITUTIONAL_PAGE_RANGE_INVALID');
 if(requestedDates&&(!requestedDates.length||requestedDates.length>4||new Set(requestedDates).size!==requestedDates.length||requestedDates.some(d=>!calendar.dates.includes(d))))throw Error('INSTITUTIONAL_PAGE_RANGE_INVALID');
 const retained=new Map([...(await readInstitutionalProgress(symbol,market,through)),...(nas?.days||[]).filter(row=>calendar.dates.includes(row.date))].map(row=>[row.date,row]));
 const throughRow=market==='上市'&&!nas?.days.some(row=>row.date===through)?await freshTwseInstitutionalRow(symbol,through).catch(()=>null):null;
 if(throughRow)retained.set(through,throughRow);
 if(market==='上櫃'&&personalFinmindAllowed())try{const rows=(await personalFinmindInstitutional(symbol,through)).filter(r=>calendar.dates.includes(r.date));for(const row of rows){assertInstitutionalShares(row);if(!retained.has(row.date))retained.set(row.date,row);}await retainInstitutionalProgress(symbol,market,through,rows);}catch{/* Per-dataset429/403 cooldown stays authoritative; missing rows remain partial. */}
 const missing=calendar.dates.filter(date=>!retained.has(date));
 const dates=requestedDates?[...requestedDates].sort().reverse():before?calendar.dates.filter(d=>d<=before).slice(-4).reverse():(missing.length?missing:calendar.dates).slice(-4).reverse(),records:any[]=[],errors:any[]=[],checks:any[]=[];let next=0;
 const timeoutMs=dates.filter(date=>!retained.has(date)).length<=1?6000:3500;
 await Promise.all(Array.from({length:2},async()=>{while(next<dates.length){const date=dates[next++],start=Date.now();try{const cached=retained.get(date);if(cached){records.push(cached);checks.push({date,httpStatus:null,officialCount:null,source:cached.sourceUrl||cached.source,cacheMode:cached===throughRow?'official-dated-reconciled':'verified-stock-cache',fetchedAt:cached.fetchedAt,wallMs:Date.now()-start});continue;}if(personalFinmindInstitutionalWarm(symbol,through)){const row=(await personalFinmindInstitutional(symbol,through)).find(r=>r.date===date);if(!row)throw Error('FINMIND_INSTITUTIONAL_SYMBOL_MISSING');records.push(row);checks.push({date,httpStatus:null,source:row.source,cacheMode:'personal-finmind-verified',fetchedAt:row.fetchedAt,wallMs:Date.now()-start});continue;}const day=await officialDay(market,date,timeoutMs),r=day.rows.find((r:any)=>r.id===symbol);if(!r){await discardIncompleteDay(market,date);throw Error(day.quarantine.some((q:any)=>q.symbol===symbol)?'OFFICIAL_INSTITUTIONAL_INVALID_ROWS':'OFFICIAL_INSTITUTIONAL_SYMBOL_MISSING');}assertInstitutionalShares(r);records.push({...r,fetchedAt:day.fetchedAt,sourceUrl:day.sourceUrl||day.url,unit:'shares'});checks.push({date,httpStatus:day.cacheMode==='official-http'?200:null,officialCount:day.recordCount,source:day.sourceUrl||day.url,cacheMode:day.cacheMode,fetchedAt:day.fetchedAt,wallMs:Date.now()-start});}catch(e){if(personalFinmindAllowed()&&(market==='上櫃'&&(tpexFormatFailure(e)||e instanceof Error&&e.message==='TPEX_HISTORY_DATE_MISMATCH')||market==='上市'&&e instanceof Error&&(/^(?:TimeoutError|AbortError)$/.test(e.name)||/^(?:OFFICIAL_PUBLIC_HTTP_(?:307|500|502|503|504)|OFFICIAL_PUBLIC_(?:TIMEOUT|BODY_TIMEOUT|NETWORK_OR_PARSE_ERROR)|OFFICIAL_REDIRECT_(?:REJECTED|ERROR_PAGE|LIMIT)|TWSE_HISTORY_DATE_OR_SCHEMA_INVALID|OFFICIAL_INSTITUTIONAL_(?:SYMBOL_MISSING|INVALID_ROWS))$/.test(e.message))))try{const row=(await personalFinmindInstitutional(symbol,through)).find(r=>r.date===date);if(!row)throw Error('FINMIND_INSTITUTIONAL_SYMBOL_MISSING');assertInstitutionalShares(row);records.push(row);checks.push({date,httpStatus:null,source:row.source,cacheMode:'personal-finmind-verified',fetchedAt:row.fetchedAt,wallMs:Date.now()-start});continue;}catch(fallback){checks.push({date,errorCode:fallback instanceof Error&&/^[A-Z0-9_]+$/.test(fallback.message)?fallback.message:'FINMIND_FALLBACK_UNAVAILABLE',source:'FinMind personal',wallMs:Date.now()-start});}const code=e instanceof Error&&/^(?:TimeoutError|AbortError)$/.test(e.name)?'OFFICIAL_INSTITUTIONAL_TIMEOUT':e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_INSTITUTIONAL_NETWORK_ERROR';errors.push({date,errorCode:code});checks.push({date,errorCode:code,wallMs:Date.now()-start});}}}));
 const progress=await retainInstitutionalProgress(symbol,market,through,records.filter(r=>r!==throughRow&&!nas?.days.includes(r)));
 const known=new Map([...progress,...observedOfficialInstitutional(symbol,through)].map(r=>[r.date,r]));for(const r of records){const old=known.get(r.date);if(old&&r!==throughRow&&!nas?.days.includes(r)&&['foreign','trust','dealer','total','market'].some(k=>old[k]!==r[k])){
  // A verified official T86 read superseding a NAS-derived row is a legal
  // correction, not a conflict: accept it and invalidate the dated cache so
  // the stale day is not served for another 900 seconds. Two official reads
  // that disagree with each other still throw below.
  const oldIsNas=nas?.days.some((d:any)=>d.date===r.date&&['foreign','trust','dealer','total'].every((k:string)=>d[k]===old[k]))||typeof old.source==='string'&&old.source.includes('NAS');
  const newIsOfficial=typeof r.sourceUrl==='string'&&r.sourceUrl.includes('twse.com.tw/rwd/zh/fund/T86')||r.source==='TWSE T86';
  if(market==='上市'&&oldIsNas&&newIsOfficial){await discardIncompleteDay(market,r.date);known.set(r.date,r);continue;}
  throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');}known.set(r.date,r);}if(observed.size>=16&&!observed.has(symbol))observed.delete(observed.keys().next().value!);observed.set(symbol,{at:Date.now(),rows:[...known.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-60)});
 const oldest=dates.at(-1),index=calendar.dates.indexOf(oldest||''),fatal=errors.some(e=>/HTTP_(?:401|403|429)$|RATE_LIMIT|AUTH/.test(e.errorCode)||market==='上櫃'&&/REDIRECT|CONTENT_TYPE/.test(e.errorCode));const nextBefore=!fatal&&index>0?calendar.dates[index-1]:null;
 const retainedDays=[...new Map([...progress,...retained.values(),...records,...(throughRow?[throughRow]:[])].map(r=>[r.date,r])).values()].filter(r=>calendar.dates.includes(r.date)).sort((a,b)=>a.date.localeCompare(b.date));
 const coverage=institutionalPeriods(retainedDays,calendar.dates,through,true).map(({period,expectedDates,dates,missingDates,complete})=>({period,expectedDates,actualDates:dates,missingDates,complete}));
 console.info(JSON.stringify({coverageScope:'source-verified-progress',coverage,event:'official_institutional_page',symbol,market,through,pageDates:dates,records:records.length,sourceChecks:checks,nextBefore,errors,shares:records.map(({date,foreign,trust,dealer,total})=>({date,foreign,trust,dealer,total})),persisted:false}));
 return {symbol,market,through,coverage,days:records.sort((a,b)=>a.date.localeCompare(b.date)),retainedDays,calendarDates:calendar.dates,calendarVerified:true,calendarSources:calendar.sources,calendarBasis:calendar.sources.join('; '),pageDates:dates,nextBefore,errors,sourceChecks:checks,unit:'shares',persisted:false};
}
