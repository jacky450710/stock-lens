import {syncTrustedMarketSnapshots,replicatedMarketSnapshot} from './market-snapshot-replication';
import {parseTpexPublishedCsv} from './tpex-published-csv';
import {parseTpexDaily} from './market-daily';
import {env} from 'cloudflare:workers';
import {officialDay} from './official-daily';
import {latestCompletedDate,priceIntegrity} from './data-integrity';
import {readSnapshot,writeSnapshot} from './server-snapshot';

export const MARKET_BACKFILL_VERSION='official-market-coverage-v1';
let pending:Promise<any>|null=null;
const priorSession=(date:string)=>{const d=new Date(date+'T00:00:00Z');do{d.setUTCDate(d.getUTCDate()-1)}while([0,6].includes(d.getUTCDay()));return d.toISOString().slice(0,10)};
/** Same bounded official market-wide initialization in each bound production DB.
 * No member reads, credits, copied peer data, or per-stock provider requests.
 * Publication uses the normal integrity/consistency gate and retains trusted data on failure.
 */
export function backfillMarketSnapshots(force=false){
 if((env as any).MARKET_SYNC_UPSTREAM)return syncTrustedMarketSnapshots(force);
 if(pending)return pending;
 pending=(async()=>{
  const requestedDate=latestCompletedDate(),prior=(await readSnapshot<any>(MARKET_BACKFILL_VERSION))?.data;
  if(!force&&prior?.requestedDate===requestedDate&&Date.now()-prior.updatedAt<(prior.status==='complete'?3600000:60000))return prior;
  const db=(env as any).DB as D1Database|undefined;
  if(!db)return {status:'unavailable',markets:[]};
  await db.prepare('CREATE TABLE IF NOT EXISTS market_snapshot_jobs (id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)').run();
  const lease=await db.prepare("INSERT INTO market_snapshot_jobs (id,lease_until,payload) VALUES (?,?,'{}') ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until WHERE market_snapshot_jobs.lease_until<?").bind(MARKET_BACKFILL_VERSION,Date.now()+60000,Date.now()).run();
  if(!lease.meta.changes)return {status:'running',markets:[]};
  const results=await Promise.all((['上市','上櫃'] as const).map(async market=>{
   const source=market==='上市'?'TWSE':'TPEx';let sourceAttempt:any=null,date=requestedDate,current:any[]=[],previous:any[]=[],previousDate:string|null=null;
   try{
    // TPEx's historical web endpoint may time out while its official daily OpenAPI is available.
    // Accept only a matching completed session; never relabel current data as a historical day.
    if(market==='上櫃')try{
     const response=await fetch('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLensV2/2.0'},signal:AbortSignal.timeout(8000)});
     sourceAttempt={source:'TPEx OpenAPI',httpStatus:response.status};
     if(response.ok){const parsed=parseTpexDaily(await response.json()),valid=parsed.flatMap(r=>{try{return [priceIntegrity({...r,market,source,previousClose:null,previousTradeDate:null,change:null,changePercent:null,changePct:null},{market})]}catch{return []}});
      const effective=valid.map(r=>r.tradeDate).sort().at(-1);sourceAttempt={...sourceAttempt,parsedCount:parsed.length,validCount:valid.length,effectiveDate:effective||null};
      if(effective){date=effective;current=valid.filter(r=>r.tradeDate===effective)}
     }
    }catch(e){sourceAttempt={source:'TPEx OpenAPI',error:e instanceof Error?e.message:'FETCH_FAILED'};}
    if(market==='上櫃'&&!current.length)try{
     const response=await fetch('https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW',{headers:{Accept:'text/csv','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(5000)});
     const alternate:any={source:'TPEx government dataset 11371 CSV',httpStatus:response.status};
     if(response.ok){const bytes=await response.arrayBuffer(),utf8=new TextDecoder().decode(bytes),text=utf8.includes('�')?new TextDecoder('big5').decode(bytes):utf8;
      const parsed=parseTpexPublishedCsv(text),valid=parsed.flatMap(r=>{try{return [priceIntegrity({...r,market,source,previousClose:null,previousTradeDate:null,change:null,changePercent:null,changePct:null},{market})]}catch{return []}}),effective=valid.map(r=>r.tradeDate).sort().at(-1);
      Object.assign(alternate,{parsedCount:parsed.length,validCount:valid.length,effectiveDate:effective||null});if(effective){date=effective;current=valid.filter(r=>r.tradeDate===effective)}
     }
     sourceAttempt={...sourceAttempt,alternate};
    }catch(e){sourceAttempt={...sourceAttempt,alternate:{source:'TPEx government dataset 11371 CSV',error:e instanceof Error?e.message:'FETCH_FAILED'}};}
    // Holidays have no record; never relabel a prior trading session as today.
    for(let attempt=0;!current.length&&attempt<3;attempt++){try{current=await officialDay(market,date);break}catch(e){if(!/NO_VALID_DATA/.test(String(e))||attempt===2)throw e;date=priorSession(date)}}
    let candidate=priorSession(date);
    for(let attempt=0;attempt<3;attempt++){try{previous=await officialDay(market,candidate);previousDate=candidate;break}catch(e){if(!/NO_VALID_DATA/.test(String(e)))break;candidate=priorSession(candidate)}}
    const before=new Map(previous.map(r=>[r.symbol,r]));
    const rows=current.map(r=>{const p=before.get(r.symbol);return priceIntegrity({...r,market,source,previousClose:p?.close??null,previousTradeDate:p?.tradeDate??null},{tradeDate:date,market})});
    await writeSnapshot(`official-price-day:${source}:${date}`,{market,source,tradeDate:date,previousTradeDate:previousDate,rows},date);
    const stored=await readSnapshot<any>(`official-price-day:${source}:${date}`);
    if(stored?.data?.rows?.length!==rows.length)throw Error('MARKET_COVERAGE_READBACK_MISMATCH');
    return {market,source,status:'ready',date,previousDate,count:rows.length,withPreviousCount:rows.filter(r=>!r.changeUnavailable).length,stale:date<requestedDate,sourceAttempt,error:null};
   }catch(e){return {market,source,status:'retained',date,count:0,sourceAttempt,error:e instanceof Error?e.message:'MARKET_BACKFILL_FAILED'}}
  }));
  const report={version:MARKET_BACKFILL_VERSION,requestedDate,status:results.every(r=>r.status==='ready')?'complete':'partial',markets:results,updatedAt:Date.now(),rootCause:'Market-wide initialization was dependent on logged-in page/API traffic; now the same official batch initializer runs independently in each DB.'};
  await writeSnapshot(MARKET_BACKFILL_VERSION,report,requestedDate);await db.prepare('UPDATE market_snapshot_jobs SET lease_until=0,payload=? WHERE id=?').bind(JSON.stringify(report),MARKET_BACKFILL_VERSION).run();console.info('market_coverage_complete',JSON.stringify({status:report.status,markets:results}));return report;
 })().finally(()=>{pending=null});return pending;
}

/** Quote-only fallback for the public summary; never claims full K history or spends trial quota. */
export async function readMarketSnapshot(symbol:string,market:string){
 const replica=await replicatedMarketSnapshot(symbol,market);
 const source=market==='上櫃'?'TPEx':'TWSE',report=(await readSnapshot<any>(MARKET_BACKFILL_VERSION))?.data;
 const prefix='official-price-day:'+source+':';
 const latest=await (env as any).DB.prepare('SELECT data_date FROM data_snapshots WHERE key>=? AND key<? ORDER BY data_date DESC LIMIT 1').bind(prefix,prefix+'\uffff').first();
 const date=latest?.data_date||report?.markets?.find((r:any)=>r.source===source)?.date||latestCompletedDate();
 const currentSnapshot=await readSnapshot<any>(`official-price-day:${source}:${date}`),current=currentSnapshot?.data?.rows?.find((r:any)=>r.symbol===symbol);
 if(!current)return replica;
 if(replica&&(replica.priceDataDate>current.tradeDate||replica.priceDataDate===current.tradeDate&&(current.previousClose==null||!current.previousTradeDate||replica.publishedAt>(currentSnapshot?.updatedAt||0))))return replica;
 const previous=current.previousTradeDate?(await readSnapshot<any>(`official-price-day:${source}:${current.previousTradeDate}`))?.data?.rows?.find((r:any)=>r.symbol===symbol):null;
 return {bars:[previous,current].filter(Boolean),priceDataDate:current.tradeDate,source,rawPricePartial:true};
}
