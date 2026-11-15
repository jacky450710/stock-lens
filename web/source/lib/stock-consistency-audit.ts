import {readReplicatedMarketRows} from './trusted-market-snapshot';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {latestCompletedDate} from './data-integrity';
import {env} from 'cloudflare:workers';
import catalog from './data/stocks.json';
import {snapshotKeys,readSnapshot} from './server-snapshot';
import {readEtf} from './etf-holdings';
import {createDecisionEtfResolver} from './decision-etf';
import {summarizeConsistency} from './stock-consistency';
export const CONSISTENCY_AUDIT_VERSION='premium-v21-consistency-v1';
export const analysisUniverse=catalog.stocks.filter(s=>/^\d{4,6}$/.test(s.id)&&['上市','上櫃'].includes(s.market));
const schema="CREATE TABLE IF NOT EXISTS stock_consistency_audits (id TEXT PRIMARY KEY,status TEXT NOT NULL,payload TEXT NOT NULL,updated_at INTEGER NOT NULL)";

/** Background, bounded D1 reads only. Never spends trial credits or queries providers. */
export async function runConsistencyAudit(force=false){
 const db=(env as any).DB as D1Database|undefined;if(!db)return null;await db.prepare(schema).run();
 const initializationBefore=(await readSnapshot<any>('official-market-coverage-v1'))?.data||null;
 const prior=await db.prepare('SELECT status,payload,updated_at FROM stock_consistency_audits WHERE id=?').bind(CONSISTENCY_AUDIT_VERSION).first<any>();
 if(!force&&prior?.status==='complete'&&Date.now()-prior.updated_at<86400000&&JSON.parse(prior.payload).marketInitialization?.requestedDate===latestCompletedDate()&&JSON.parse(prior.payload).marketInitialization?.updatedAt===initializationBefore?.updatedAt)return JSON.parse(prior.payload);
 const claim=await db.prepare("INSERT INTO stock_consistency_audits (id,status,payload,updated_at) VALUES (?,'running','{}',?) ON CONFLICT(id) DO UPDATE SET status='running',updated_at=excluded.updated_at WHERE stock_consistency_audits.status!='running' OR stock_consistency_audits.updated_at<?").bind(CONSISTENCY_AUDIT_VERSION,Date.now(),Date.now()-300000).run();
 if(!claim.meta.changes)return null;
 try{
  const etfSnapshot=await readEtf('passive',undefined,undefined,undefined,true);
  const etfFor=createDecisionEtfResolver(etfSnapshot);
  const keys=await snapshotKeys('stock:',5000),supported=new Set(analysisUniverse.map(s=>s.id)),cache=new Map<string,any>();
  const stockKeys=keys.filter(key=>supported.has(key.slice(6)));
  for(let i=0;i<stockKeys.length;i+=4){await Promise.all(stockKeys.slice(i,i+4).map(async key=>{const symbol=key.slice(6),[base,detail,news,quote]=await Promise.all([readSnapshot<any>(key),readSnapshot<any>('v2:detail:'+symbol),readSnapshot<any>('stock-news:'+symbol),readSnapshot<any>('live-quote:'+symbol)]);if(base?.data)cache.set(symbol,{...base.data,etfDecisionFlow:etfFor(symbol,base.data.bars?.at(-1)?.date||null),datasets:{...(detail?.data?.datasets||base.data.datasets),rawPrice:{...(detail?.data?.datasets?.rawPrice||base.data.datasets?.rawPrice),value:base.data.bars}},newsSnapshot:news?.data||base.data.newsSnapshot,auditQuote:quote?.data});}));}
  const marketKeys=[`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`],allOfficial=await snapshotKeys('official-price-day:',500),officialKeys=['TWSE','TPEx'].flatMap(market=>allOfficial.filter(key=>key.startsWith('official-price-day:'+market+':')).sort().reverse().slice(0,2));
  const marketRows=new Map<string,any>();
  for(const key of [...marketKeys,...officialKeys]){const snap=await readSnapshot<any>(key);for(const row of snap?.data?.stocks||snap?.data?.rows||[]){const symbol=String(row.symbol||row.id),prior=marketRows.get(symbol);if(supported.has(symbol)&&row.close!=null&&(!prior||(row.date||row.tradeDate)>(prior.date||prior.tradeDate)||key.startsWith('official-price-day:')&&(row.date||row.tradeDate)===(prior.date||prior.tradeDate)))marketRows.set(symbol,row);}}
  for(const row of await readReplicatedMarketRows()){const prior=marketRows.get(row.symbol);if(!prior||row.tradeDate>(prior.tradeDate||prior.date)||row.tradeDate===(prior.tradeDate||prior.date)&&(prior.previousClose==null||!prior.previousTradeDate))marketRows.set(row.symbol,row);}
  const inputs=analysisUniverse.map(s=>cache.get(s.id)||{...s,bars:marketRows.has(s.id)?[marketRows.get(s.id)]:[],auditSnapshotMissing:true});
  for(const input of inputs){if(!input.etfDecisionFlow)input.etfDecisionFlow=etfFor(input.id,input.bars?.at(-1)?.date||null);}
  const initialization=(await readSnapshot<any>('official-market-coverage-v1'))?.data||null;
  const missingByMarket={上市:0,上櫃:0};for(const s of analysisUniverse){if(!cache.has(s.id)&&!marketRows.has(s.id))missingByMarket[s.market as '上市'|'上櫃']++;}
  const report={missingByMarket,coverageScope:'trusted OHLC snapshot availability; full historical stock snapshots counted separately',marketInitialization:initialization,version:CONSISTENCY_AUDIT_VERSION,...summarizeConsistency(inputs,analysisUniverse.length),stockSnapshotCount:cache.size,marketQuoteCount:marketRows.size,missingStockSnapshotCount:analysisUniverse.length-cache.size,generatedAt:new Date().toISOString()};
  const {controlSamples,...summary}=report;
  const statements=[db.prepare("INSERT INTO stock_consistency_audits (id,status,payload,updated_at) VALUES (?,'complete',?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload,updated_at=excluded.updated_at").bind(CONSISTENCY_AUDIT_VERSION+':summary',JSON.stringify(summary),Date.now()),...controlSamples.map(control=>db.prepare("INSERT INTO stock_consistency_audits (id,status,payload,updated_at) VALUES (?,'complete',?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload,updated_at=excluded.updated_at").bind(CONSISTENCY_AUDIT_VERSION+':'+control.symbol,JSON.stringify(control),Date.now())),db.prepare("UPDATE stock_consistency_audits SET status='complete',payload=?,updated_at=? WHERE id=?").bind(JSON.stringify(report),Date.now(),CONSISTENCY_AUDIT_VERSION)];
  await db.batch(statements);
  console.info('stock_consistency_complete',JSON.stringify({scanned:report.scannedCount,missing:report.withoutDataCount,mismatch:report.mismatchCountAfter}));return report;
 }catch(e){await db.prepare("UPDATE stock_consistency_audits SET status='failed',payload=?,updated_at=? WHERE id=?").bind(JSON.stringify({reason:e instanceof Error?e.message:'AUDIT_FAILED'}),Date.now(),CONSISTENCY_AUDIT_VERSION).run();throw e;}
}
