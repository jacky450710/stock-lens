// Server-only immutable dataset Reader. No Writer, member database or provider calls.
import {remoteJson,previousWeekday} from './latest-published-market';
import {buildSectorSnapshots} from './sector-snapshot';
import {remoteSha,remoteCanonical,RemoteMarketError,type RemotePublication} from './remote-market-reader';
import {latestCompletedDate,validDate} from './data-integrity';
import {classificationFor,reclassifyRows} from './classification-snapshot';
type Dataset='TWSE:institutional'|'TPEx:institutional';
export type InstitutionalPublication={dataset:Dataset;date:string;generation:string;rootHash:string;recordCount:number;rows:any[];completeness:'partial'};
const states=new Map<string,{expires:number;task:Promise<InstitutionalPublication>}>();
export async function readRemoteInstitutional(key:string,dataset:Dataset,request:typeof fetch=fetch):Promise<InstitutionalPublication>{
 if(typeof key!=='string'||!/^[\x21-\x7e]{32,256}$/.test(key)||!['TWSE:institutional','TPEx:institutional'].includes(dataset))throw new RemoteMarketError('REMOTE_CONFIGURATION_INVALID');
 const scope=await remoteSha(key)+':'+dataset,hit=states.get(scope);if(hit&&Date.now()<hit.expires)return hit.task;
 const task=(async()=>{
  const started=performance.now(),rows:any[]=[],symbols=new Set<string>();let descriptor:any=null,chain='0'.repeat(64),cursor=0;
  // Pin date/generation from page one. Bounded 20 pages, no retries or background fetches.
  for(let page=0;page<20;page++){
   if(performance.now()-started>8000)throw new RemoteMarketError('REMOTE_INSTITUTIONAL_TIMEOUT');
   const query=new URLSearchParams({dataset,limit:'100',cursor:String(cursor),...(descriptor?{date:descriptor.dataDate,generation:descriptor.generation}:{})});
   const {value:p}=await remoteJson(key,'/v1/dataset?'+query,180000,request);
   if(p.protocol!=='stock-lens-dataset-reader-v1'||p.dataset!==dataset||!validDate(p.dataDate)||p.dataDate>latestCompletedDate()||!/^[a-f0-9]{64}$/.test(p.generation)||!/^[a-f0-9]{64}$/.test(p.rootHash)||!Number.isSafeInteger(p.recordCount)||p.recordCount<1||p.recordCount>2000||p.metadata?.unit!=='shares'||p.metadata?.completeness!=='partial'||p.metadata?.dataset!==dataset||p.metadata?.date!==p.dataDate||!Number.isSafeInteger(p.metadata?.sourceRecordCount)||p.metadata.sourceRecordCount<p.recordCount||!Array.isArray(p.records)||!p.records.length||p.records.length>100||p.cursor!==cursor)throw new RemoteMarketError('REMOTE_INSTITUTIONAL_DESCRIPTOR_INVALID');
   if(descriptor&&['dataDate','generation','rootHash','recordCount'].some(k=>descriptor[k]!==p[k]))throw new RemoteMarketError('REMOTE_INSTITUTIONAL_VERSION_CHANGED');
   descriptor=p;
   for(const record of p.records){const r=record.row;
    if(record.ordinal!==cursor++||await remoteSha(remoteCanonical(r))!==record.sha256||!/^\d{4,6}$/.test(r.id)||symbols.has(r.id)||r.date!==p.dataDate||r.market!==(dataset.startsWith('TWSE:')?'上市':'上櫃')||![r.foreign,r.trust,r.dealer,r.total].every(Number.isSafeInteger)||r.foreign+r.trust+r.dealer!==r.total||!(dataset.startsWith('TWSE:')?/^TWSE T86$/:/^TPEx/).test(r.source||''))throw new RemoteMarketError('REMOTE_INSTITUTIONAL_ROW_INVALID');
    symbols.add(r.id);chain=await remoteSha(chain+':'+record.sha256);rows.push(r);
   }
   if(p.nextCursor===null){if(cursor!==p.recordCount||chain!==p.rootHash||performance.now()-started>8000)throw new RemoteMarketError('REMOTE_INSTITUTIONAL_ROOT_INVALID');return {dataset,date:p.dataDate,generation:p.generation,rootHash:chain,recordCount:rows.length,rows,completeness:'partial' as const};}
   if(p.nextCursor!==cursor||cursor>=p.recordCount)throw new RemoteMarketError('REMOTE_INSTITUTIONAL_CURSOR_INVALID');
  }
  throw new RemoteMarketError('REMOTE_INSTITUTIONAL_PAGE_LIMIT');
 })().catch(e=>{const state=states.get(scope);if(state)state.expires=Date.now()+60000;throw e;});
 if(states.size>=4)states.delete(states.keys().next().value!);states.set(scope,{expires:Date.now()+60000,task});return task;
}
/** Prices are joined only on the identical publication date; no invented streaks. */
export function institutionalFlowView(saved:any,p:InstitutionalPublication,prices:Pick<RemotePublication,'date'|'rows'>|null){
 const market=p.dataset.startsWith('TWSE:')?'上市':'上櫃',oldDate=market==='上市'?saved?.twseInstitutionalDate:saved?.tpexDate;
 if(oldDate&&oldDate>p.date)return saved;
 const known=new Map(prices?.date===p.date?prices.rows.map(r=>[r.symbol,r]):[]);
 const fresh=reclassifyRows(p.rows.filter(r=>!r.id.startsWith('0')).map(r=>{const q=known.get(r.id);return {...classificationFor(r.id),...r,tradeDate:q?.tradeDate||null,institutionalDate:p.date,open:q?.open??null,high:q?.high??null,low:q?.low??null,close:q?.close??null,previousClose:q?.previousClose??null,previousTradeDate:q?.previousTradeDate??null,change:q?.change??null,changePct:q?.changePercent??null,changeUnavailable:q?.changeUnavailable??true,volume:q?.volume??null,turnover:q?.turnoverValue??null,foreignStreak:null,trustStreak:null};}));
 const replay=(saved?.replay||[]).filter((f:any)=>f.date!==p.date);const existingFrame=(saved?.replay||[]).find((f:any)=>f.date===p.date);replay.push({date:p.date,rows:[...fresh,...(existingFrame?.rows||[]).filter((r:any)=>r.market!==market)]});replay.sort((a:any,b:any)=>a.date.localeCompare(b.date));
 const rows=[...fresh,...(saved?.rows||[]).filter((r:any)=>r.market!==market)].sort((a,b)=>Math.abs(b.total)-Math.abs(a.total)||a.id.localeCompare(b.id));
 // Existing multi-day analytics remain explicitly dated; one T86 day cannot manufacture streaks or anomalies.
 return {...saved,rows,replay,sectorFrames:buildSectorSnapshots(replay),date:[p.date,saved?.institutionalDate].filter(Boolean).sort().at(-1),historyDates:replay.map((f:any)=>f.date),historyDays:replay.length,historyComplete:!!saved?.historyComplete&&(oldDate===p.date||oldDate===previousWeekday(p.date)),count:rows.length,twseCount:rows.filter(r=>r.market==='上市').length,tpexCount:rows.filter(r=>r.market==='上櫃').length,institutionalDate:[p.date,saved?.institutionalDate].filter(Boolean).sort().at(-1),twseInstitutionalDate:market==='上市'?p.date:saved?.twseInstitutionalDate,tpexDate:market==='上櫃'?p.date:saved?.tpexDate,completeness:'partial',institutionalPublication:{date:p.date,market,generation:p.generation,rootHash:p.rootHash,recordCount:p.recordCount,verified:true},source:'Published official institutional snapshots; per-market dates',cacheStatus:'verified-read-through',historyAnalyticsDate:saved?.institutionalDate||null,historyAnalyticsStale:saved?.institutionalDate!==p.date};
}
