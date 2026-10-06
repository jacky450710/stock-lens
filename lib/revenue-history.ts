import {env} from 'cloudflare:workers';
import {sourcePriority} from './data-integrity';
import {readSnapshot,writeSnapshot} from './server-snapshot';
const db=()=>{const d=(env as any).DB as D1Database|undefined;if(!d)throw Error('D1_UNAVAILABLE');return d};
const num=(v:unknown)=>{if(v===null||v===undefined||String(v).trim()===''||/^[-—]+$/.test(String(v)))return null;const n=Number(String(v).replaceAll(',',''));return Number.isFinite(n)?n:null};
export function revenueSeries(rows:any[]){
 const months=new Map<string,any>();
 for(const r of rows){let y=num(r.revenue_year),m=num(r.revenue_month);const iso=String(r.yearMonth||r.month||r.date||'').match(/^(\d{4})-(\d{2})/);if(!y&&iso){y=+iso[1];m=+iso[2]}const roc=String(r['資料年月']||'').replaceAll('/','');if(!y&&/^\d{5,6}$/.test(roc)){y=+roc.slice(0,-2);if(y<1911)y+=1911;m=+roc.slice(-2)}const value=num(r.revenue??r['營業收入-當月營收']);if(!y||!m||m<1||m>12||value===null||value<0)continue;const month=`${y}-${String(m).padStart(2,'0')}`;if(month>=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7)||r.estimated===true)continue;const old=months.get(month);if(old&&sourcePriority(old.source)>sourcePriority(r.source))continue;months.set(month,{date:month+'-01',month,yearMonth:month,revenue:r.revenue!==undefined?value:value*1000,revenue_year:y,revenue_month:m,yoy:num(r.yoy??r['營業收入-去年同月增減(%)']),mom:num(r.mom??r['營業收入-上月比較增減(%)']),symbol:r.symbol||r.stock_id||null,fetchedAt:r.fetchedAt||null,note:r.note||r['備註']||null,source:r.source||null})}
 const pct=(a:number,b:number|undefined)=>b===undefined||b===0?null:(a/b-1)*100;
 return [...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(r=>{const prev=new Date(Date.UTC(r.revenue_year,r.revenue_month-2,1)).toISOString().slice(0,7),lastYear=`${r.revenue_year-1}-${String(r.revenue_month).padStart(2,'0')}`;return {...r,mom:pct(r.revenue,months.get(prev)?.revenue),yoy:pct(r.revenue,months.get(lastYear)?.revenue)}});
}
export function revenueTrends(rows:any[]){return {threeMonth:rows.slice(-3),sixMonth:rows.slice(-6)}}
export function historicalRevenueMonths(now=new Date(),count=26){const today=now.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),[y,m]=today.split('-').map(Number);return Array.from({length:count},(_,i)=>new Date(Date.UTC(y,m-2-i,1)).toISOString().slice(0,7))}
const text=(s:string)=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
/** Official MOPS monthly reports: monetary columns are NT$ thousands. */
export function parseMopsRevenue(html:string,month:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('REVENUE_MONTH_INVALID');
 const rows:any[]=[];
 for(const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){const cells=[...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c=>text(c[1]));if(cells.length<7||!/^\d{4,6}$/.test(cells[0]))continue;const revenue=num(cells[2]);if(revenue===null||revenue<0)continue;rows.push({symbol:cells[0],month,revenue:revenue*1000,mom:num(cells[5]),yoy:num(cells[6]),source:'MOPS 歷史月營收公告'})}
 if(!rows.length)throw Error('MOPS_REVENUE_REPORT_EMPTY');return rows;
}
export async function readRevenueHistory(symbol:string){const result=await db().prepare('SELECT revenue_month,payload,source,updated_at FROM monthly_revenue_history WHERE symbol=? ORDER BY revenue_month').bind(symbol).all<any>();const saved=result.results||[];const rows=revenueSeries(saved.flatMap((r:any)=>{try{return [{...JSON.parse(r.payload),symbol,month:r.revenue_month,source:r.source,fetchedAt:JSON.parse(r.payload).fetchedAt||new Date(Number(r.updated_at)).toISOString()}]}catch{return []}})).slice(-36);return {rows,source:rows.at(-1)?.source||null,updatedAt:saved.length?Math.max(...saved.map((r:any)=>Number(r.updated_at)||0)):0}}
export async function persistRevenueHistory(symbol:string,rows:any[]){
 if(!/^\d{4,6}$/.test(symbol))throw Error('REVENUE_SYMBOL_INVALID');
 const normalized=revenueSeries(rows);if(normalized.length!==rows.length)throw Error('REVENUE_DUPLICATE_OR_INVALID_MONTH');const clean=normalized.slice(-36);
 for(const r of clean){if(r.symbol&&r.symbol!==symbol)throw Error('REVENUE_SYMBOL_MISMATCH');if(!r.source||!r.fetchedAt||(!Number.isFinite(Date.parse(r.fetchedAt))||Date.parse(r.fetchedAt)>Date.now()+60000))throw Error('REVENUE_PROVENANCE_MISSING');}
 for(let i=0;i<clean.length;i+=12)await db().batch(clean.slice(i,i+12).map(r=>db().prepare(`INSERT INTO monthly_revenue_history (symbol,revenue_month,payload,source,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(symbol,revenue_month) DO UPDATE SET payload=excluded.payload,source=excluded.source,updated_at=excluded.updated_at WHERE excluded.updated_at>=monthly_revenue_history.updated_at AND (excluded.source LIKE 'TWSE%' OR excluded.source LIKE 'TPEx%' OR excluded.source LIKE 'MOPS%' OR NOT(monthly_revenue_history.source LIKE 'TWSE%' OR monthly_revenue_history.source LIKE 'TPEx%' OR monthly_revenue_history.source LIKE 'MOPS%'))`).bind(symbol,r.month,JSON.stringify({...r,symbol}),r.source,Date.parse(r.fetchedAt))));return clean;
}
const freshRows=(symbol:string,rows:any[])=>{const clean=revenueSeries(rows.map(r=>({...r,symbol,fetchedAt:r.fetchedAt||new Date().toISOString()})));if(clean.length!==rows.length)throw Error('REVENUE_PROVIDER_VALIDATION_FAILED');return clean};
async function latestOfficial(symbol:string,market:string){const otc=market==='上櫃',u=otc?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O':'https://openapi.twse.com.tw/v1/opendata/t187ap05_L';const response=await fetch(u,{signal:AbortSignal.timeout(6000)});if(!response.ok)throw Error('OFFICIAL_REVENUE_HTTP_'+response.status);const data=await response.json() as any;if(!Array.isArray(data))throw Error('OFFICIAL_REVENUE_SCHEMA');const row=data.find(r=>String(r['公司代號']||r.Code)===symbol);return row?[{...row,source:otc?'TPEx / MOPS':'TWSE / MOPS'}]:[]}
async function finmindHistory(symbol:string){const u=new URL('https://api.finmindtrade.com/api/v4/data');const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});u.search=new URLSearchParams({dataset:'TaiwanStockMonthRevenue',data_id:symbol,start_date:`${Number(today.slice(0,4))-3}-${today.slice(5,7)}-01`}).toString();const token=(env as any).FINMIND_TOKEN;const r=await fetch(u,{headers:{Accept:'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error('FINMIND_REVENUE_HTTP_'+r.status);const data=await r.json() as any;if(data.status!==200||!Array.isArray(data.data))throw Error('FINMIND_REVENUE_SCHEMA');return data.data.filter((row:any)=>!row.stock_id||String(row.stock_id)===symbol).map((row:any)=>({...row,source:'FinMind (MOPS monthly revenue)'}))}
const monthRequests=new Map<string,Promise<any[]>>();
async function officialMonth(month:string,market:string){const requestKey=market+':'+month;if(monthRequests.has(requestKey))return monthRequests.get(requestKey)!;const task=(async()=>{const code=market==='上櫃'?'otc':'sii',key=`revenue:mops:${code}:${month}`,hit=await readSnapshot<any[]>(key);if(hit?.data?.length&&Date.now()-hit.updatedAt<86400000)return hit.data.map(r=>({...r,fetchedAt:r.fetchedAt||new Date(hit.updatedAt).toISOString()}));const [y,m]=month.split('-').map(Number);const url=`https://mops.twse.com.tw/nas/t21/${code}/t21sc03_${y-1911}_${m}_0.html`;const r=await fetch(url,{headers:{Accept:'text/html','User-Agent':'StockLensV2/2.0'},signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('MOPS_REVENUE_HTTP_'+r.status);const body=await r.text();const rows=parseMopsRevenue(body,month).map(row=>({...row,fetchedAt:new Date().toISOString()}));await writeSnapshot(key,rows,month);return rows})().finally(()=>monthRequests.delete(requestKey));monthRequests.set(requestKey,task);return task}
const running=new Map<string,Promise<any>>();
export async function revenueNeedsRefresh(symbol:string,history?:Awaited<ReturnType<typeof readRevenueHistory>>){
 const h=history||await readRevenueHistory(symbol),sync=await readSnapshot<any>(`revenue:sync:${symbol}`);
 if(!sync)return true;
 const period=sync.data.lastError?900000:sync.data.remainingMonths?2000:3600000;
 return Date.now()-sync.updatedAt>period||(h.rows.length<24&&!sync.data.lastError);
}
export async function refreshRevenueHistory(base:{id:string;market?:string},force=false){
 const symbol=String(base.id);if(running.has(symbol))return running.get(symbol);
 const task=(async()=>{
  const saved=await readRevenueHistory(symbol);if(!force&&!await revenueNeedsRefresh(symbol,saved))return {...saved,errorReason:null};
  const market=base.market==='上櫃'?'上櫃':'上市',previousSync=await readSnapshot<any>(`revenue:sync:${symbol}`),errors:string[]=[];let received=false;
  // Persist official announcements first. Secondary history can only fill gaps.
  const latest=await latestOfficial(symbol,market).catch(()=>{errors.push('OFFICIAL_LATEST_UNAVAILABLE');return []});
  if(latest.length){try{await persistRevenueHistory(symbol,freshRows(symbol,latest));received=true;}catch{errors.push('OFFICIAL_LATEST_VALIDATION_FAILED')}}
  const history=await readRevenueHistory(symbol),official=new Set(history.rows.filter(r=>sourcePriority(r.source)===2).map(r=>r.month));
  const wanted=historicalRevenueMonths(),todo=wanted.filter(m=>!official.has(m));let next=0;
  // Bounded resumable batches finish within Worker waitUntil lifetime; every month is committed independently.
  const attemptedMonths={...previousSync?.data?.attemptedMonths};const batch=todo.filter(m=>!attemptedMonths[m]||Date.now()-attemptedMonths[m]>900000).slice(0,8);
  await Promise.all(Array.from({length:4},async()=>{while(next<batch.length){const month=batch[next++];attemptedMonths[month]=Date.now();try{const all=await officialMonth(month,market),row=all.find(r=>r.symbol===symbol);if(row){await persistRevenueHistory(symbol,freshRows(symbol,[row]));received=true;}else errors.push('MOPS_SYMBOL_MONTH_UNAVAILABLE:'+month)}catch{errors.push('MOPS_HISTORY_UNAVAILABLE:'+month)}}}));
  const officialResult=await readRevenueHistory(symbol);
  if(officialResult.rows.length<24){try{const secondary=await finmindHistory(symbol);if(secondary.length){await persistRevenueHistory(symbol,freshRows(symbol,secondary));received=true;}}catch{errors.push('FINMIND_HISTORY_UNAVAILABLE')}}
  const complete=await readRevenueHistory(symbol),verified=new Set(complete.rows.filter(r=>sourcePriority(r.source)===2).map(r=>r.month)),remainingMonths=wanted.filter(m=>!verified.has(m)).length;
  const blocked=!received&&errors.length>0,errorReason=complete.rows.length<24?'REVENUE_HISTORY_PARTIAL':errors.length?'REVENUE_SOURCE_FALLBACK':null;
  await writeSnapshot(`revenue:sync:${symbol}`,{months:complete.rows.length,remainingMonths,attemptedMonths,lastError:remainingMonths&&batch.length===0?'REVENUE_HISTORY_RETRY_PENDING':blocked?'REVENUE_PROVIDERS_UNAVAILABLE':null,providerErrors:errors,lastSuccessAt:received?new Date().toISOString():previousSync?.data?.lastSuccessAt||null},complete.rows.at(-1)?.month||null);
  if(!complete.rows.length)throw Error('REVENUE_UNAVAILABLE');return {...complete,errorReason};
 })().finally(()=>running.delete(symbol));running.set(symbol,task);return task;
}
