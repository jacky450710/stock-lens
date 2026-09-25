import {latestInstitutionalDay} from './institutional-latest';
import {readAnomalySummary} from './institutional-anomaly-snapshot';
import {readSnapshot,writeSnapshot} from './server-snapshot';

const key='institutional-ranking:canonical-daily:v1';
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
let pending:Promise<any>|null=null;

/** The stock page and both ranking views read the same official daily records. */
export async function readInstitutionalRanking(force=false):Promise<any>{
 if(pending)return pending;
 pending=(async()=>{
  const [twse,tpex]=await Promise.all([latestInstitutionalDay('TWSE',force),latestInstitutionalDay('TPEx',force)]);
  if(!twse||!tpex||twse.date!==tpex.date)throw Error('兩市場最新法人資料日期未一致');
  const tradeDate=twse.date;
  const dailyRows=[...twse.rows,...tpex.rows].filter(r=>r.date===tradeDate&&/^\d{4,6}$/.test(r.id)&&!r.id.startsWith('0')&&[r.foreign,r.trust,r.dealer,r.total].every(finite))
    .map(r=>({id:r.id,name:r.name,market:r.market,tradeDate:r.date,foreign:r.foreign,trust:r.trust,dealer:r.dealer,total:r.total,source:r.source}));
  if(dailyRows.length<100)throw Error('法人單日資料筆數不足');
  const canonical=new Map(dailyRows.map(row=>[row.id,row]));
  const revision=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(dailyRows)))))
    .map(byte=>byte.toString(16).padStart(2,'0')).join('');
  const saved=await readSnapshot<any>(key);
  if(!force&&saved?.data?.tradeDate===tradeDate&&saved.data.revision===revision)return saved.data;

  // Historical scores are optional: never project a previous day's anomaly onto today's net.
  const previous=await readAnomalySummary();
  const validHistory=previous.tradeDate===tradeDate;
  const candidates=validHistory?(previous.records||[]).filter((record:any)=>{
    const row=canonical.get(record.symbol);
    const value=record.institution==='total'?row?.total:record.institution==='trust'?row?.trust:record.institution==='foreign'?row?.foreign:row?.dealer;
    return row&&record.tradeDate===tradeDate&&record.status==='VALID'&&record.historyCount===20&&
      finite(record.netBuySell)&&record.netBuySell===value&&record.direction===(value!>0?'BUY':value!<0?'SELL':'NEUTRAL')&&
      finite(record.zScore)&&finite(record.anomalyScore)&&finite(record.participation)&&
      finite(record.continuity?.buyDays)&&finite(record.continuity?.sellDays);
  }):[];
  const calendars=await Promise.all(['TWSE','TPEx'].map(market=>readSnapshot<any>(`institutional-history:calendar:${market}`)));
  const verified=new Set<string>();
  for(const symbol of new Set<string>(candidates.map((r:any)=>r.symbol))){
    const row=canonical.get(symbol),market=row?.market==='上市'?0:1,calendar=calendars[market]?.data;
    if(calendar?.status!=='READY'||calendar.dates?.at(-1)!==tradeDate)continue;
    const stored=await readSnapshot<any>(`institutional-anomaly:${previous.version}:stock:${symbol}`);
    const days=stored?.data?.canonicalDays?.slice(-21);
    if(stored?.data?.tradeDate===tradeDate&&days?.length===21&&days.every((day:any,index:number)=>
      day.date===calendar.dates.at(index-21)&&[day.foreign,day.trust,day.dealer,day.total,day.volume,day.turnoverValue].every(finite)))verified.add(symbol);
  }
  const records=candidates.filter((record:any)=>verified.has(record.symbol));
  const snapshot={version:'canonical-daily-ranking-v1',tradeDate,institutionalDataDate:tradeDate,generatedAt:new Date().toISOString(),
    checkedAt:[twse.checkedAt,tpex.checkedAt].sort().at(-1),revision,dailyRows,records,
    coverage:{eligible:new Set(records.map((r:any)=>r.symbol)).size,twse:new Set(records.filter((r:any)=>canonical.get(r.symbol)?.market==='上市').map((r:any)=>r.symbol)).size,
      tpex:new Set(records.filter((r:any)=>canonical.get(r.symbol)?.market==='上櫃').map((r:any)=>r.symbol)).size,
      historyComplete:validHistory&&records.length>0,unavailableReason:records.length?null:'最新法人日的完整歷史尚未驗證，異常分數暫停顯示'}};
  await writeSnapshot(key,snapshot,tradeDate);
  return snapshot;
 })().finally(()=>{pending=null});
 return pending;
}
