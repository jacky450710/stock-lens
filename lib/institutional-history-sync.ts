import {env} from 'cloudflare:workers';
import {parseTwseT86,parseTpex,toChipRows,type NormalizedInstitutional} from './institutional';
import {latestValidTradingDay} from './latest-trading-day';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {stockAnomalySnapshot,readAnomalySummary} from './institutional-anomaly-snapshot';
import {requestMarketJSON} from './upstream-data';
import catalog from './data/stocks.json';

const sourceKey='institutional-history:official-v1';
const progressKey='institutional-history:progress-v1';
const validSymbols=new Set(catalog.stocks.filter(s=>/^\d{4}$/.test(s.id)&&!s.id.startsWith('0')).map(s=>s.id));
let pending:Promise<any>|null=null;
let latestPending:Promise<any>|null=null;
async function json(url:string){return requestMarketJSON(new URL(url),{symbol:'market',market:'TWSE/TPEx'},{Accept:'application/json,text/plain,*/*','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)',Referer:'https://www.twse.com.tw/'})}
async function loadOfficialLatest(force:boolean){
 const cached=await readSnapshot<any>(sourceKey);
 if(!force&&cached&&Date.now()-cached.updatedAt<15*60_000)return cached.data;
 const results=await Promise.allSettled([
  latestValidTradingDay(async date=>parseTwseT86(await json(`https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${date}`)),(r,date)=>r.length>100&&r.every(x=>x.date===date)),
  fetch('https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading',{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLensV2/2.0'},signal:AbortSignal.timeout(8000)}).then(async r=>{if(!r.ok)throw Error('TPEX_LATEST_UNAVAILABLE');const rows=parseTpex(await r.json());if(rows.length<100||rows.some(r=>!r.date))throw Error('TPEX_LATEST_SCHEMA_UNVERIFIED');return rows})
 ]);
 const tw=results[0].status==='fulfilled'?results[0].value.data:(cached?.data.rows||[]).filter((r:any)=>r.market==='上市');
 const tp=results[1].status==='fulfilled'?results[1].value:(cached?.data.rows||[]).filter((r:any)=>r.market==='上櫃');
 if(!tw.length&&!tp.length)throw Error('官方法人資料暫時無法取得');
 const rows=[...tw,...tp].filter(r=>validSymbols.has(r.id));
 const data={rows,checkedAt:new Date().toISOString(),dates:{twse:tw[0]?.date??null,tpex:tp[0]?.date??null},sourceStatus:{twse:results[0].status,tpex:results[1].status}};
 await writeSnapshot(sourceKey,data,[tw[0]?.date,tp[0]?.date].filter(Boolean).sort().at(-1)!);return data;
}
export function officialLatest(force:boolean){if(latestPending)return latestPending;latestPending=loadOfficialLatest(force).finally(()=>{latestPending=null});return latestPending;}
export function historyRequestStart(data:any,latestDate:string,now=Date.now()){
 const floor=new Date(now-65*86400000).toISOString().slice(0,10);
 const chips=(data.chips||[]).filter((c:any)=>c.date<=latestDate),bars=(data.bars||[]).filter((b:any)=>b.date<=latestDate);
 const chipDates=[...new Set<string>(chips.map((c:any)=>c.date))].sort();
 const lastBars=bars.slice().sort((a:any,b:any)=>a.date.localeCompare(b.date));
 if(chipDates.length<21||lastBars.length<21)return floor;
 const recent=lastBars.slice(-21),missing=recent.find((b:any)=>!chipDates.includes(b.date)||!Number.isFinite(b.turnoverValue)||!Number.isFinite(b.volume));
 if(missing)return missing.date;
 const last=[chipDates.at(-1)!,lastBars.at(-1).date].sort()[0];
 return new Date(Date.parse(last+'T00:00:00Z')+86400000).toISOString().slice(0,10);
}
async function history(dataset:string,id:string,start:string,end:string){
 const url=new URL('https://api.finmindtrade.com/api/v4/data');url.search=new URLSearchParams({dataset,data_id:id,start_date:start,end_date:end}).toString();
 const token=(env as any).FINMIND_TOKEN||process.env.FINMIND_TOKEN;
 const j=await requestMarketJSON(url,{symbol:id,market:'TWSE/TPEx'},token?{Authorization:`Bearer ${token}`}:{ });
 if(!Array.isArray(j.data))throw Error('法人歷史來源格式不完整');return j.data;
}
export function mergeHistory(base:any,chips:any[],prices:any[],official:NormalizedInstitutional){
 const chipMap=new Map<string,any>();
 for(const c of [...(base.chips||[]),...chips])if((!c.stock_id||String(c.stock_id)===official.id)&&c.date<=official.date)chipMap.set(`${c.date}:${c.name}`,c);
 for(const key of chipMap.keys())if(key.startsWith(official.date+':'))chipMap.delete(key);
 for(const c of toChipRows([official],official.id))chipMap.set(`${c.date}:${c.name}`,c);
 const barMap=new Map<string,any>((base.bars||[]).map((b:any)=>[b.date,b]));
 for(const p of prices)if(String(p.stock_id)===official.id&&p.date<=official.date&&Number.isFinite(p.Trading_Volume)&&Number.isFinite(p.Trading_money))barMap.set(p.date,{date:p.date,open:p.open,high:p.max,low:p.min,close:p.close,volume:p.Trading_Volume,turnoverValue:p.Trading_money});
 const bars=[...barMap.values()].sort((a,b)=>a.date.localeCompare(b.date));
 return {...base,id:official.id,name:official.name,market:official.market,bars,chips:[...chipMap.values()].sort((a,b)=>a.date.localeCompare(b.date)),priceDataDate:bars.at(-1)?.date??null,chipDiagnostics:{source:`${official.source} + FinMind 歷史（股／元）`},fetchedAt:new Date().toISOString()};
}
/** Bounded incremental backfill. A refresh never downloads 20 days × the entire market. */
export function refreshAnomalyUniverse(force=false,batchSize=8):Promise<any>{
 if(pending)return pending;
 pending=(async()=>{
  const old=(await readSnapshot<any>(progressKey))?.data||{completed:{},errors:{}};
  if(!force&&old.checkedAt&&Date.now()-Date.parse(old.checkedAt)<60_000)return old;
  const official=await officialLatest(force),rows:NormalizedInstitutional[]=official.rows;
  const priority=new Map<string,NormalizedInstitutional>();
  for(const market of ['上市','上櫃'])for(const field of ['total','trust'] as const)for(const sign of [1,-1])for(const r of rows.filter(r=>r.market===market&&r[field]*sign>0).sort((a,b)=>sign*(b[field]-a[field])).slice(0,5))priority.set(r.id,r);
  const storedKeys=await snapshotKeys('stock:');
  for(const key of storedKeys){const r=rows.find(r=>r.id===key.slice(6));if(r)priority.set(r.id,r)}
  for(const r of rows)priority.set(r.id,r);
  const queue=[...priority.values()].filter(r=>old.completed[r.id]!==r.date&&(!old.errors[r.id]?.at||Date.now()-old.errors[r.id].at>15*60_000));
  const selected=queue.slice(0,batchSize);
  const results:PromiseSettledResult<string>[]=[];
  for(let offset=0;offset<selected.length;offset+=2)results.push(...await Promise.allSettled(selected.slice(offset,offset+2).map(async r=>{
   const saved=await readSnapshot<any>(`institutional-history:stock:${r.id}`);
   const base=saved?.data||(await readSnapshot<any>(`stock:${r.id}`))?.data||{};
   const start=historyRequestStart(base,r.date);
   const [chips,prices]=start<=r.date?await Promise.all([history('TaiwanStockInstitutionalInvestorsBuySell',r.id,start,r.date),history('TaiwanStockPrice',r.id,start,r.date)]):[[],[]];
   const data=mergeHistory(base,chips,prices,r),snapshot=await stockAnomalySnapshot(data);
   if(snapshot.tradeDate!==r.date||snapshot.canonicalDays.length<21)throw Error('有效法人歷史尚不足 21 個交易日');
   await writeSnapshot(`institutional-history:stock:${r.id}`,{...data,canonicalDays:snapshot.canonicalDays},r.date);
   old.completed[r.id]=r.date;delete old.errors[r.id];return r.id;
  })));
  results.forEach((r,i)=>{if(r.status==='rejected')old.errors[selected[i].id]={at:Date.now(),reason:r.reason instanceof Error?r.reason.message:'歷史補齊失敗'}});
  const progress={...old,checkedAt:new Date().toISOString(),sourceDates:official.dates,universe:rows.length,remaining:queue.length-selected.length,processed:results.filter(r=>r.status==='fulfilled').length};
  await writeSnapshot(progressKey,progress,[official.dates.twse,official.dates.tpex].sort().at(-1)!);
  await readAnomalySummary(true);return progress;
 })().finally(()=>{pending=null});return pending;
}
