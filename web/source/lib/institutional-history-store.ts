import {validateBeforeWrite,markDatasetPublished} from './dataset-publication';
import {env} from 'cloudflare:workers';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {ANOMALY_VERSION} from './institutional-anomaly';
import {canonicalFromStock} from './institutional-canonical';
import {stockAnomalySnapshot} from './institutional-anomaly-snapshot';
import {backfillTwseDay} from './institutional-market-history';
import {backfillTpexDay} from './institutional-tpex-history';
export const INSTITUTIONAL_HISTORY_TARGET=40;
export const institutionalMarket=(market:string)=>market==='上櫃'||market==='TPEx'?'TPEx':'TWSE';
const db=()=> (env as any).DB as D1Database;
const validDate=(d:unknown)=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const finite=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)?n:null;
export function normalizeInstitutionalDay(day:any){
 const foreign=finite(day.foreign),trust=finite(day.trust??day.investmentTrust),dealer=finite(day.dealer);
 const supplied=finite(day.total??day.totalInstitutional),total=[foreign,trust,dealer].every(n=>n!==null)?foreign!+trust!+dealer!:null;
 if(!validDate(day.date)||supplied!==null&&total!==null&&supplied!==total)return null;
 return {...day,foreign,trust,dealer,total};
}
export function mergeInstitutionalDays(...series:any[][]){
 const map=new Map<string,any>();
 const identities=new Set<string>(),markets=new Set<string>();
 for(const raw of series.flat()){for(const id of [raw.id,raw.symbol])if(id!=null)identities.add(String(id));if(raw.market!=null)markets.add(institutionalMarket(raw.market));}
 if(identities.size>1)throw Error('INSTITUTIONAL_IDENTITY_CONFLICT');
 if(markets.size>1)throw Error('INSTITUTIONAL_MARKET_CONFLICT');
 for(const days of series)for(const raw of days){const d=normalizeInstitutionalDay(raw);if(!d)continue;const old=map.get(d.date)||{};if([old.foreign,old.trust,old.dealer,old.total].every(Number.isFinite)&&![d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite))continue;if(['foreign','trust','dealer','total'].some(k=>old[k]!==null&&old[k]!==undefined&&d[k]!==null&&old[k]!==d[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');const merged={...old,...d};for(const k of ['foreign','trust','dealer','total'])merged[k]=d[k]??old[k]??null;map.set(d.date,merged);}
 return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function readInstitutionalHistory(symbol:string,market:string){
 const m=institutionalMarket(market);
 try{
  const result=await db().prepare('SELECT trade_date AS date,"foreign",investment_trust AS trust,dealer,total_institutional AS total,source,updated_at AS updatedAt FROM institutional_daily_history WHERE symbol=? AND market=? ORDER BY trade_date DESC LIMIT 100').bind(symbol,m).all();
  const days=mergeInstitutionalDays((result.results||[]) as any[]);
  const [stockCalendar,marketCalendar]=await Promise.all([readSnapshot<any>(`institutional-calendar:${m}:${symbol}`),readSnapshot<any>(`institutional-history:calendar:${m}`)]);
  const certified=[...(stockCalendar?.data?.calendarVerified===true?stockCalendar.data.dates||[]:[]),...(marketCalendar?.data?.calendarVerified===true?marketCalendar.data.dates||[]:[])];
  const dates=[...new Set<string>(certified.length?certified:[...days.map(d=>d.date)])].filter(validDate).sort();
  const calendarVerified=certified.length>0;
  return {days,dates,calendarVerified,historyDays:days.filter(d=>[d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite)).length,market:m,source:days.at(-1)?.source||null,tradeDate:days.at(-1)?.date||null};
 }catch{return {days:[],dates:[],calendarVerified:false,historyDays:0,market:m,source:null,tradeDate:null};}
}
export async function persistInstitutionalHistory(symbol:string,market:string,days:any[],dates:string[],source:string){
 if(days.length)await validateBeforeWrite('institutional',symbol,days);
 const m=institutionalMarket(market),existing=await readInstitutionalHistory(symbol,m),rows=mergeInstitutionalDays(existing.days.filter(d=>days.some(n=>n.date===d.date)),days),updatedAt=Date.now();
 for(let i=0;i<rows.length;i+=25)await db().batch(rows.slice(i,i+25).map(d=>db().prepare('INSERT INTO institutional_daily_history (symbol,market,trade_date,"foreign",investment_trust,dealer,total_institutional,source,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,market,trade_date) DO UPDATE SET "foreign"=COALESCE(excluded."foreign",institutional_daily_history."foreign"),investment_trust=COALESCE(excluded.investment_trust,institutional_daily_history.investment_trust),dealer=COALESCE(excluded.dealer,institutional_daily_history.dealer),total_institutional=COALESCE(excluded.total_institutional,institutional_daily_history.total_institutional),source=excluded.source,updated_at=excluded.updated_at').bind(symbol,m,d.date,d.foreign,d.trust,d.dealer,d.total,d.source||source,updatedAt)));
 if(rows.length)await markDatasetPublished('institutional',symbol);
 const old=await readSnapshot<any>(`institutional-calendar:${m}:${symbol}`);
 const calendar=[...new Set<string>([...(old?.data?.dates||[]),...dates,...rows.map(d=>d.date)])].filter(validDate).sort().slice(-120);
 await writeSnapshot(`institutional-calendar:${m}:${symbol}`,{market:m,symbol,dates:calendar,unit:'shares',source,updatedAt},calendar.at(-1)||null);
 return readInstitutionalHistory(symbol,m);
}
const pending=new Map<string,Promise<any>>();
/** One historical provider request, then bounded official fallback. Never clear saved days. */
export function refreshInstitutionalHistory(base:any):Promise<any>{
 const symbol=String(base.id),market=institutionalMarket(base.market),key=`institutional-refresh:${market}:${symbol}`;
 if(pending.has(key))return pending.get(key)!;
 const task=(async()=>{
  let old=await readInstitutionalHistory(symbol,market);const state=(await readSnapshot<any>(key))?.data||{};
  const dates=(base.bars||[]).filter((b:any)=>validDate(b.date)&&b.volume>0).map((b:any)=>b.date);
  const legacy=(await readSnapshot<any>(`institutional-anomaly:${ANOMALY_VERSION}:stock:${symbol}`))?.data;
  const imported=mergeInstitutionalDays(old.days,(legacy?.canonicalDays||[]).map((d:any)=>({...d,source:legacy?.records?.[0]?.source||'persisted institutional snapshot'})));
  if(imported.length>old.days.length)old=await persistInstitutionalHistory(symbol,market,imported,dates,'persisted institutional snapshot');
  const latest=dates.at(-1)||old.tradeDate;
  if(old.historyDays>=40&&old.tradeDate===latest){if(!state.lastAttempt)await writeSnapshot(key,{...state,lastAttempt:Date.now(),progress:false},latest);if(Date.now()-(state.lastAttempt||Date.now())<900_000)return old;}
  if(Date.now()-(state.lastAttempt||0)<(state.progress?2500:300_000))return old;
  let days=old.days,errorReason:string|null=null,lastFinmindAttempt=state.lastFinmindAttempt||0;
  await writeSnapshot(key,{...state,lastAttempt:Date.now(),progress:false,lastFinmindAttempt:Date.now()-lastFinmindAttempt>30*60_000?Date.now():lastFinmindAttempt},old.tradeDate);
  if(Date.now()-lastFinmindAttempt>30*60_000){
   lastFinmindAttempt=Date.now();
   try{
    const url=new URL('https://api.finmindtrade.com/api/v4/data');url.search=new URLSearchParams({dataset:'TaiwanStockInstitutionalInvestorsBuySell',data_id:symbol,start_date:new Date(Date.now()-150*86400000).toISOString().slice(0,10)}).toString();
    const token=(env as any).FINMIND_TOKEN,r=await fetch(url,{headers:token?{Authorization:`Bearer ${token}`}:{},signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error(`INSTITUTIONAL_PROVIDER_HTTP_${r.status}`);const j=await r.json() as any;if(j.status!==200||!Array.isArray(j.data))throw Error('INSTITUTIONAL_PROVIDER_UNAVAILABLE');
    const c=canonicalFromStock({...base,chips:j.data}),received=c.days.map(d=>({...d,source:'FinMind institutional history (shares)'}));
    if(!received.length)throw Error('INSTITUTIONAL_HISTORY_EMPTY');days=mergeInstitutionalDays(days,received);
    await stockAnomalySnapshot({...base,chips:j.data,chipDiagnostics:{source:'FinMind institutional history (shares)'}});
   }catch(e){errorReason=e instanceof Error?e.message:'INSTITUTIONAL_PROVIDER_UNAVAILABLE';}
  }
  // Price observations and official institutional sessions are genuine trading days, not calendar offsets.
  const needed=dates.slice(-40).reverse().filter((date:string)=>!days.some(d=>d.date===date&&[d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite))).slice(0,4);
  if(needed.length){const result=await Promise.allSettled(needed.map(async(date:string)=>{
   await (market==='TWSE'?backfillTwseDay:backfillTpexDay)(date);
   const day=(await readSnapshot<any>(`institutional-history:market:${market}:${date}`))?.data;
   const row=day?.rows?.find((r:any)=>r.id===symbol);return row?{...row,date,source:row.source||day.source}:null;
  }));days=mergeInstitutionalDays(days,result.flatMap(r=>r.status==='fulfilled'&&r.value?[r.value]:[]));}
  const saved=await persistInstitutionalHistory(symbol,market,days,dates,'official / FinMind institutional history (shares)');
  await writeSnapshot(key,{lastAttempt:Date.now(),lastFinmindAttempt,progress:saved.historyDays>old.historyDays,errorReason,historyDays:saved.historyDays},saved.tradeDate);
  return {...saved,errorReason};
 })().finally(()=>pending.delete(key));pending.set(key,task);return task;
}
