import {env} from 'cloudflare:workers';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {latestCompletedDate} from './data-integrity';
import {collectTrustedMarketRows,readReplicatedMarketRows,validateTrustedRow,preferredRow,trustedUniverse,TRUSTED_SYNC_VERSION,TRUSTED_SYNC_PATH,syncSignature,verifySyncBody,persistTrustedMarketRows,trustedMarketTable,isNewerOfficialRecord,publishedTime} from './trusted-market-snapshot';

let pending:Promise<any>|null=null;
const schema=[
 trustedMarketTable,
 'CREATE TABLE IF NOT EXISTS market_replication_jobs (id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS market_replication_samples (symbol TEXT PRIMARY KEY,payload TEXT NOT NULL)'
];
const values=['close','previousClose','change','changePct','volume'] as const;
function mismatch(a:any,b:any){return values.filter(k=>a[k]===null||b[k]===null?a[k]!==b[k]:Math.abs(a[k]-b[k])>1e-6);}
function coverage(rows:any[]){const ids=new Set(rows.map(r=>r.symbol));const missing=trustedUniverse.filter(s=>!ids.has(s.id));return {universeCount:trustedUniverse.length,presentCount:trustedUniverse.length-missing.length,missingCount:missing.length,twseMissing:missing.filter(s=>s.market==='上市').length,tpexMissing:missing.filter(s=>s.market==='上櫃').length};}
async function fetchSource(){
 const vars=env as any,upstream=new URL(vars.MARKET_SYNC_UPSTREAM),secret=vars.MARKET_SYNC_KEY;
 if(upstream.protocol!=='https:'||!upstream.hostname.endsWith('.chatgpt.site')||upstream.username||upstream.password||!secret||!vars.MARKET_SYNC_DISPATCH_TOKEN)throw Error('SYNC_CONFIGURATION_INVALID');
 upstream.pathname=TRUSTED_SYNC_PATH;upstream.search='';upstream.hash='';
 const stamp=String(Date.now()),nonce=crypto.randomUUID(),headers=new Headers({'Accept':'application/json','OAI-Sites-Authorization':'Bearer '+vars.MARKET_SYNC_DISPATCH_TOKEN,'X-Stock-Lens-Sync-Time':stamp,'X-Stock-Lens-Sync-Nonce':nonce,'X-Stock-Lens-Sync-Signature':await syncSignature(secret,stamp+':'+nonce+':'+TRUSTED_SYNC_PATH)});
 const response=await fetch(upstream,{headers,redirect:'manual',signal:AbortSignal.timeout(25000)});
 if(!response.ok)throw Error('SYNC_UPSTREAM_HTTP_'+response.status);
 const body=await response.text();if(body.length>8_000_000)throw Error('SYNC_RESPONSE_TOO_LARGE');await verifySyncBody(secret,nonce,body,response.headers.get('X-Stock-Lens-Sync-Signature')||'');
 const payload=JSON.parse(body);if(!Array.isArray(payload.previousRows)||payload.version!==TRUSTED_SYNC_VERSION||payload.effectiveDate!==latestCompletedDate()||!Number.isFinite(Date.parse(payload.generatedAt))||Math.abs(Date.now()-Date.parse(payload.generatedAt))>60000||!Array.isArray(payload.rows))throw Error('SYNC_ENVELOPE_INVALID');
 return payload;
}
export function syncTrustedMarketSnapshots(force=false){
 if(pending)return pending;
 pending=(async()=>{
  const db=(env as any).DB as D1Database|undefined;if(!db)throw Error('SYNC_DB_MISSING');await db.batch(schema.map(s=>db.prepare(s)));
  const prior=await db.prepare('SELECT lease_until,payload FROM market_replication_jobs WHERE id=?').bind(TRUSTED_SYNC_VERSION).first<any>();
  if(!force&&prior){const r=JSON.parse(prior.payload);if(r.effectiveDate===latestCompletedDate()&&Date.now()-r.updatedAt<(r.status==='complete'?900000:300000))return r;}
  const claim=await db.prepare("INSERT INTO market_replication_jobs (id,lease_until,payload) VALUES (?,?,'{}') ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until WHERE market_replication_jobs.lease_until<?").bind(TRUSTED_SYNC_VERSION,Date.now()+45000,Date.now()).run();if(!claim.meta.changes)return {status:'running'};
  let report:any;
  try{
   const [packet,before]=await Promise.all([fetchSource(),collectTrustedMarketRows()]),sourceRows:any[]=[],previousRows:any[]=[],seen=new Set<string>();
   // Validate the entire signed batch before writing anything.
   for(const r of packet.rows){const row=validateTrustedRow(r),key=row.symbol+':'+row.market+':'+row.tradeDate;if(seen.has(key))throw Error('SYNC_DUPLICATE_RECORD');seen.add(key);sourceRows.push(row);}
   for(const r of packet.previousRows){const row=validateTrustedRow(r),key=row.symbol+':'+row.market+':'+row.tradeDate;if(seen.has(key))throw Error('SYNC_DUPLICATE_RECORD');seen.add(key);previousRows.push(row);}
   for(const row of sourceRows){const ref=previousRows.find(r=>r.symbol===row.symbol&&r.market===row.market&&r.tradeDate===row.previousTradeDate);if(ref&&Math.abs(ref.close-row.previousClose)>1e-6)throw Error('SYNC_PREVIOUS_CLOSE_MISMATCH');}
   const existing=new Map(before.rows.map(r=>[r.symbol,r])),missingBefore=new Set(trustedUniverse.filter(s=>!existing.has(s.id)).map(s=>s.id)),newRows=sourceRows.filter(r=>missingBefore.has(r.symbol)),revisions=sourceRows.filter(r=>{const old=existing.get(r.symbol);return old&&mismatch(r,old).length>0&&isNewerOfficialRecord(old,r);}),writeRows=[...newRows,...revisions];
   // Only coverage gaps and verified newer official revisions are written. Equal/newer target records stay unchanged.
   const references=previousRows.filter(r=>writeRows.some(current=>current.symbol===r.symbol&&current.market===r.market&&current.previousTradeDate===r.tradeDate));
   const inserted=await persistTrustedMarketRows([...references,...writeRows]);
   // Independent D1 readback, followed by merge with the pre-existing trusted records.
   const replicas=await readReplicatedMarketRows(),merged=new Map(existing);
   for(const r of replicas){const old=merged.get(r.symbol);let oldComplete=false;try{if(old){validateTrustedRow(old,new Date(),false);oldComplete=true;}}catch{}if(preferredRow(old,r)||old&&old.tradeDate===r.tradeDate&&!oldComplete)merged.set(r.symbol,r);}
   const comparisons=sourceRows.flatMap(source=>{const target=merged.get(source.symbol);return target?.tradeDate===source.tradeDate?[{symbol:source.symbol,market:source.market,source,target,mismatch:mismatch(source,target),backfilled:missingBefore.has(source.symbol)}]:[];});
   const sampleSymbols=[...new Set([...comparisons.filter(c=>c.market==='上市'&&!c.symbol.startsWith('0')).slice(0,10),...comparisons.filter(c=>c.market==='上櫃'&&!c.symbol.startsWith('0')&&c.backfilled).slice(0,20),...comparisons.filter(c=>c.market==='上櫃'&&!c.symbol.startsWith('0')).slice(0,20)].map(c=>c.symbol))],samples=comparisons.filter(c=>sampleSymbols.includes(c.symbol));
   const priorSamples=await db.prepare('SELECT symbol,payload FROM market_replication_samples').all<any>(),wasMissing=new Set((priorSamples.results||[]).filter(r=>JSON.parse(r.payload).backfilled).map(r=>r.symbol));
   await db.batch(samples.map(s=>db.prepare('INSERT INTO market_replication_samples (symbol,payload) VALUES (?,?) ON CONFLICT(symbol) DO UPDATE SET payload=excluded.payload').bind(s.symbol,JSON.stringify({...s,backfilled:s.backfilled||wasMissing.has(s.symbol)}))));
   const after=coverage([...merged.values()]),mismatches=comparisons.filter(c=>c.mismatch.length);
   report={version:TRUSTED_SYNC_VERSION,status:mismatches.length?'value_mismatch':'complete',effectiveDate:latestCompletedDate(),updatedAt:Date.now(),sourceCoverage:{...coverage(sourceRows),exportExclusions:packet.excluded},targetBefore:coverage(before.rows),targetAfter:after,replicatedSnapshotCount:replicas.length,insertedSnapshotCount:inserted,exactDiffCount:newRows.length,reconciledSnapshotCount:revisions.length,rejectedCount:0,rejectedReasons:{},previousReferenceCount:references.length,previousReferenceReadback:references.every(r=>replicas.some(p=>p.symbol===r.symbol&&p.market===r.market&&p.tradeDate===r.tradeDate&&p.close===r.close)),validationParity:true,backfilledSnapshotCount:newRows.filter(r=>missingBefore.has(r.symbol)).length,comparedCount:comparisons.length,valueMismatchCount:mismatches.length,mismatchSamples:mismatches.slice(0,20).map(c=>({symbol:c.symbol,fields:c.mismatch})),skippedDifferentDateCount:sourceRows.length-comparisons.length,sampleCount:samples.length,remainingMissingSymbols:trustedUniverse.filter(s=>!merged.has(s.id)).map(s=>s.id),timezone:'Asia/Taipei',remainingMissingByMarket:{TWSE:trustedUniverse.filter(s=>s.market==='上市'&&!merged.has(s.id)).map(s=>s.id),TPEx:trustedUniverse.filter(s=>s.market==='上櫃'&&!merged.has(s.id)).map(s=>s.id)}};
   if(writeRows.some(r=>!replicas.some(p=>p.symbol===r.symbol&&p.market===r.market&&p.tradeDate===r.tradeDate)))throw Error('SYNC_D1_READBACK_MISSING');
   const {remainingMissingSymbols:omittedMissing,mismatchSamples:omittedMismatches,...health}=report;
   await writeSnapshot('official-market-coverage-v1',{...health,requestedDate:report.effectiveDate,markets:['上市','上櫃'].map(m=>({market:m,source:'trusted Unlocked snapshot',status:'ready',count:[...merged.values()].filter(r=>r.market===m).length}))},report.effectiveDate);
  }catch(e){report={version:TRUSTED_SYNC_VERSION,status:'retained',effectiveDate:latestCompletedDate(),updatedAt:Date.now(),reason:e instanceof Error?e.message:'SYNC_FAILED'};}
  const {remainingMissingSymbols,mismatchSamples,...summary}=report;await db.prepare("INSERT INTO market_replication_jobs (id,lease_until,payload) VALUES (?,0,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,lease_until=0").bind(TRUSTED_SYNC_VERSION+':summary',JSON.stringify(summary)).run();
  await db.prepare('UPDATE market_replication_jobs SET lease_until=0,payload=? WHERE id=?').bind(JSON.stringify(report),TRUSTED_SYNC_VERSION).run();console.info('market_replication_complete',JSON.stringify({status:report.status,inserted:report.insertedSnapshotCount,missing:report.targetAfter?.missingCount,reason:report.reason}));return report;
 })().finally(()=>{pending=null});return pending;
}
export async function replicatedMarketSnapshot(symbol:string,market:string){const rows=await readReplicatedMarketRows(symbol,market);if(!rows.length)return null;rows.sort((a,b)=>a.tradeDate.localeCompare(b.tradeDate));const row=rows.at(-1);return {bars:rows.slice(-2),priceDataDate:row.tradeDate,source:row.source,rawPricePartial:rows.length<60,stale:row.stale,publishedAt:publishedTime(row)};}
