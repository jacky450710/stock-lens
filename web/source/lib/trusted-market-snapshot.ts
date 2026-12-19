import {env} from 'cloudflare:workers';
import catalog from './data/stocks.json';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {latestCompletedDate,priceIntegrity,sourcePriority,numberOrNull} from './data-integrity';
import {assertPublication} from './publication-gate';
import {assertSnapshotIntegrity} from './data-integrity';
import {readSnapshot,snapshotKeys} from './server-snapshot';

export const TRUSTED_SYNC_VERSION='trusted-market-sync-v10';
export const TRUSTED_SYNC_PATH='/internal/trusted-market-snapshot';
export const trustedUniverse=catalog.stocks.filter(s=>/^\d{4,6}$/.test(s.id)&&['上市','上櫃'].includes(s.market));
const symbols=new Map(trustedUniverse.map(s=>[s.id,s]));
const gatedRows=new WeakSet<object>();
export function validateTrustedRow(input:any,now=new Date(),publication=true){
 const symbol=String(input.symbol||input.id||''),stock=symbols.get(symbol);
 if(!stock||input.market!==stock.market)throw Error('SYNC_SYMBOL_MARKET_INVALID');
 if(input.status&&input.status!=='valid'&&!(input.status==='dataUnavailable'&&input.validationError==='PREVIOUS_OFFICIAL_CLOSE_UNAVAILABLE')||input.completeness&&input.completeness!=='complete'||input.validation?.valid===false)throw Error('SYNC_SOURCE_NOT_COMPLETE');
 if(!input.source||!input.validatedAt||!Number.isFinite(Date.parse(input.validatedAt)))throw Error('SYNC_PROVENANCE_MISSING');
 const row=priceIntegrity(input,{symbol,market:stock.market,now});
 // Match the existing official-price publication gate: complete OHLC can have unavailable optional metadata.
 // Null is preserved explicitly, never replaced with a fabricated zero.
 const turnover=input.turnoverValue??input.turnover??null;
 if(turnover!==null&&(typeof turnover!=='number'||!Number.isFinite(turnover)||turnover<0))throw Error('SYNC_TURNOVER_INVALID');
 // Reject alterations rather than silently correcting a purported trusted record.
 for(const k of ['change','changePct','changePercent'])if(input[k]!=null&&(row[k]===null||typeof input[k]!=='number'||Math.abs(input[k]-row[k])>1e-6))throw Error('SYNC_VALUE_NOT_VALIDATED');
 const stale=row.tradeDate<latestCompletedDate(now);
 if(stale&&input.stale!==true)throw Error('SYNC_STALE_MARKER_MISSING');
 const result={symbol:row.symbol,market:row.market,tradeDate:row.tradeDate,close:row.close,...Object.fromEntries(['date','open','high','low','previousClose','previousTradeDate','change','changePercent','changePct','volume','source','integrityVersion','changeUnavailable'].map(k=>[k,row[k]])),id:symbol,name:input.name||stock.name,turnoverValue:turnover,turnover,validatedAt:input.validatedAt,completeness:'complete',metadataCompleteness:turnover!==null&&row.previousClose!==null?'complete':'partial',stale,status:'valid',publicationGate:'official-price-day',...(input.originSnapshotKey?{originSnapshotKey:input.originSnapshotKey,originPublishedAt:input.originPublishedAt}:{}),...(input.referenceRecovered?{referenceRecovered:true,previousSource:input.previousSource,referenceValidatedAt:input.referenceValidatedAt}:{})};
 const key='official-price-day:'+stock.market+':'+row.tradeDate;
 if(publication){assertSnapshotIntegrity(key,{market:stock.market,rows:[result]},row.tradeDate,null);assertPublication(key,{market:stock.market,rows:[result]},row.tradeDate,null);Object.freeze(result);gatedRows.add(result);}
 return result;
}
export function publishedTime(row:any){return Date.parse(row.originPublishedAt||row.validatedAt||'');}
export function isNewerOfficialRecord(previous:any,next:any){
 return !!previous&&previous.symbol===next.symbol&&previous.market===next.market&&previous.tradeDate===next.tradeDate&&String(next.originSnapshotKey||'').startsWith('official-price-day:')&&sourcePriority(next.source)>=sourcePriority(previous.source)&&publishedTime(next)>publishedTime(previous);
}
const storedValues=['open','high','low','close','previousClose','previousTradeDate','change','changePct','volume','turnover'];
function sameRecord(a:any,b:any){return storedValues.every(k=>a[k]===b[k]);}
export function preferredRow(previous:any,next:any){
 if(!previous||next.tradeDate>previous.tradeDate)return true;
 if(next.tradeDate!==previous.tradeDate)return false;
 const priority=sourcePriority(next.source)-sourcePriority(previous.source);if(priority)return priority>0;
 // Use the same canonical source as readMarketSnapshot. A derived heatmap/flow summary
 // can contain a different volume scope even when its price/date and official provider match.
 return String(next.originSnapshotKey||'').startsWith('official-price-day:')&&(!String(previous.originSnapshotKey||'').startsWith('official-price-day:')||publishedTime(next)>publishedTime(previous));
}
export async function readReplicatedMarketRows(symbol?:string,market?:string){
 const db=(env as any).DB as D1Database|undefined;if(!db)return [];
 const rows=new Map<string,any>();
 // Additive schema: retain the old non-null table and all existing records.
 for(const table of ['trusted_market_snapshots','trusted_market_snapshot_records'])try{
  const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();if(!exists)continue;
  const query=symbol&&market?db.prepare(`SELECT payload FROM ${table} WHERE symbol=? AND market=? ORDER BY trade_date DESC LIMIT 2`).bind(symbol,market):db.prepare(`SELECT payload FROM ${table} ORDER BY trade_date DESC`);
  const result=await query.all<any>();for(const r of result.results||[])try{const raw=JSON.parse(r.payload),row=validateTrustedRow({...raw,stale:raw.tradeDate<latestCompletedDate()},new Date(),false);rows.set(row.symbol+':'+row.market+':'+row.tradeDate,row);}catch{}
 }catch{}
 return [...rows.values()];
}
/** A previous reference is recovered only from a dated, independently validated stored close.
 * Missing provider references are repaired; unrelated partial/invalid records remain rejected. */
export function resolveStoredPrevious(input:any,history:any[],now=new Date()){
 const repairable=!input.status||input.status==='valid'||input.status==='dataUnavailable'&&input.validationError==='PREVIOUS_OFFICIAL_CLOSE_UNAVAILABLE';
 if(!repairable||input.completeness&&input.completeness!=='complete'||input.validation?.valid===false)return input;
 const raw=priceIntegrity(input,{symbol:input.symbol,market:input.market,now});
 const candidates=history.filter(r=>r.symbol===raw.symbol&&r.market===raw.market&&r.tradeDate<raw.tradeDate&&Date.parse(raw.tradeDate)-Date.parse(r.tradeDate)<=12*86400000&&sourcePriority(r.source)>=sourcePriority(raw.source)).sort((a,b)=>b.tradeDate.localeCompare(a.tradeDate));
 const reference=candidates[0];
 if(!reference)return input;
 if(raw.previousClose!==null){if(raw.previousTradeDate===reference.tradeDate&&Math.abs(raw.previousClose-reference.close)>1e-6)throw Error('SYNC_PREVIOUS_CLOSE_MISMATCH');return input;}
 const resolved=priceIntegrity({...raw,previousClose:reference.close,previousTradeDate:reference.tradeDate,previousSource:reference.source,status:'valid',validationError:null,completeness:'complete',validatedAt:now.toISOString()}, {symbol:raw.symbol,market:raw.market,now});
 return {...resolved,referenceRecovered:true,referenceValidatedAt:reference.validatedAt};
}
export const trustedMarketTable='CREATE TABLE IF NOT EXISTS trusted_market_snapshot_records (symbol TEXT NOT NULL,market TEXT NOT NULL,trade_date TEXT NOT NULL,open REAL NOT NULL,high REAL NOT NULL,low REAL NOT NULL,close REAL NOT NULL,previous_close REAL,previous_trade_date TEXT,change REAL,change_pct REAL,volume REAL NOT NULL,turnover REAL,source TEXT NOT NULL,validated_at TEXT NOT NULL,completeness TEXT NOT NULL,stale INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(symbol,market,trade_date))';
/** Validate the whole batch first. Equal/newer records are immutable; only newer official revisions replace older records. The legacy table remains untouched. */
export async function persistTrustedMarketRows(rows:any[]){
 const db=(env as any).DB as D1Database|undefined;if(!db)throw Error('SYNC_DB_MISSING');
 const validated=rows.map(r=>gatedRows.has(r)&&Object.isFrozen(r)&&(!(r.tradeDate<latestCompletedDate())||r.stale===true)?r:validateTrustedRow(r)),seen=new Set<string>();for(const r of validated){const key=r.symbol+':'+r.market+':'+r.tradeDate;if(seen.has(key))throw Error('SYNC_DUPLICATE_RECORD');seen.add(key);}
 await db.prepare(trustedMarketTable).run();
 const existing=await db.prepare('SELECT symbol,market,trade_date,payload FROM trusted_market_snapshot_records').all<any>(),present=new Map((existing.results||[]).map(r=>[r.symbol+':'+r.market+':'+r.trade_date,JSON.parse(r.payload)])),missing=validated.filter(r=>{const old=present.get(r.symbol+':'+r.market+':'+r.tradeDate);return !old||!sameRecord(old,r)&&isNewerOfficialRecord(old,r);});
 const sql="INSERT INTO trusted_market_snapshot_records (symbol,market,trade_date,open,high,low,close,previous_close,previous_trade_date,change,change_pct,volume,turnover,source,validated_at,completeness,stale,payload) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,market,trade_date) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,previous_close=excluded.previous_close,previous_trade_date=excluded.previous_trade_date,change=excluded.change,change_pct=excluded.change_pct,volume=excluded.volume,turnover=excluded.turnover,source=excluded.source,validated_at=excluded.validated_at,completeness=excluded.completeness,stale=excluded.stale,payload=excluded.payload WHERE COALESCE(json_extract(excluded.payload,'$.originPublishedAt'),excluded.validated_at)>COALESCE(json_extract(trusted_market_snapshot_records.payload,'$.originPublishedAt'),trusted_market_snapshot_records.validated_at)";
 let inserted=0;
 // Each batch has disjoint immutable keys; validate the entire input before launching any batch.
 // Four concurrent requests remove serial network latency without changing the conflict policy.
 for(let start=0;start<missing.length;start+=160){const result=await Promise.all(Array.from({length:Math.min(4,Math.ceil((missing.length-start)/40))},(_,i)=>db.batch(missing.slice(start+i*40,start+(i+1)*40).map(r=>db.prepare(sql).bind(r.symbol,r.market,r.tradeDate,r.open,r.high,r.low,r.close,r.previousClose,r.previousTradeDate,r.change,r.changePct,r.volume,r.turnover,r.source,r.validatedAt,r.completeness,r.stale?1:0,JSON.stringify(r))))));inserted+=result.flat().reduce((n,r)=>n+Number(r.meta?.changes||0),0);}return inserted;
}
export function previousCachedKey(source:string,date:string,keys:string[]){return keys.filter(k=>k.startsWith('official-price-day:'+source+':')&&k.split(':').at(-1)!<date).sort().reverse()[0]||null;}
/** Read trusted cache only: no provider traffic or member records. */
export async function collectTrustedMarketRows(requireComplete=true){
 const rows=new Map<string,any>(),excluded:Record<string,number>={},allOfficial=await snapshotKeys('official-price-day:',500);
 const heatmapKey=`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
 const inputs:any[]=[],history:any[]=[];
 const capture=(r:any,updatedAt:number,fallbackMarket?:string,originSnapshotKey?:string)=>{
  const symbol=String(r.symbol||r.id||''),stock=symbols.get(symbol);if(!stock)return;
  const base={...r,originSnapshotKey,originPublishedAt:new Date(updatedAt).toISOString(),symbol,market:r.market||fallbackMarket||stock.market,changePct:r.changePct??r.changePercent,turnoverValue:r.turnoverValue??r.turnover??numberOrNull(r.raw?.TransactionAmount??r.raw?.TradingValue??r.raw?.TradeValue??r.raw?.TradingMoney??r.raw?.Trading_money??r.raw?.['成交金額']??r.raw?.['成交金額(元)']),validatedAt:new Date(updatedAt).toISOString(),stale:(r.tradeDate||r.date)<latestCompletedDate()};inputs.push(base);
  try{if(base.status==='invalid'||base.validation?.valid===false||base.status==='dataUnavailable'&&base.validationError!=='PREVIOUS_OFFICIAL_CLOSE_UNAVAILABLE')return;history.push(priceIntegrity(base,{symbol,market:stock.market}));}catch{}
 };
 const heatmap=await readSnapshot<any>(heatmapKey);for(const r of heatmap?.data?.stocks||[])capture(r,heatmap!.updatedAt,undefined,heatmapKey);
 // Read existing published summary price fields only; institutional/market-flow calculations stay untouched.
 const summaries=(await snapshotKeys('market-flow:summary:',50)).filter(k=>k.includes(':'+MARKET_RECORD_VERSION+':'));for(const key of summaries){const snap=await readSnapshot<any>(key);for(const r of snap?.data?.rows||[])if(r.source&&sourcePriority(r.source)===2)capture(r,snap!.updatedAt,undefined,key);}

 // Each market/symbol can carry an older effective date. Select its actual prior cached disclosure, not the globally latest two dates.
 const needed=new Map<string,Set<string>>();for(const r of history){const source=r.market==='上櫃'?'TPEx':'TWSE',dates=needed.get(source)||new Set<string>();dates.add(r.tradeDate);needed.set(source,dates);}
 const keys=new Set<string>();for(const source of ['TWSE','TPEx']){const available=allOfficial.filter(k=>k.startsWith('official-price-day:'+source+':')).sort().reverse();for(const k of available.slice(0,2))keys.add(k);for(const date of needed.get(source)||[]){const prior=previousCachedKey(source,date,available);if(prior)keys.add(prior);}}
 for(const key of keys){const snap=await readSnapshot<any>(key);for(const r of snap?.data?.rows||[])capture(r,snap!.updatedAt,snap?.data?.market,key);}
 // Market-wide OHLC already covers these symbols; do not deserialize full multi-year stock histories for quote replication.
 const covered=new Set(history.map(r=>r.symbol));
 const stockKeys=(await snapshotKeys('stock:',5000)).filter(k=>symbols.has(k.slice(6))&&!covered.has(k.slice(6)));
 for(let start=0;start<stockKeys.length;start+=8)await Promise.all(stockKeys.slice(start,start+8).map(async key=>{const s=await readSnapshot<any>(key);for(const r of s?.data?.bars?.slice(-2)||[])capture({...r,symbol:key.slice(6),source:r.source||s!.data.source},s!.updatedAt,s?.data?.market,key);}));
 const dated=new Map<string,any[]>();for(const r of history){const list=dated.get(r.symbol)||[];list.push(r);dated.set(r.symbol,list);}
 inputs.sort((a,b)=>String(b.tradeDate||b.date||'').localeCompare(String(a.tradeDate||a.date||''))||sourcePriority(b.source)-sourcePriority(a.source));
 for(const base of inputs)try{
  const normalized=requireComplete?resolveStoredPrevious(base,dated.get(base.symbol)||[]):base;
  const candidate=validateTrustedRow(normalized,new Date(),false);
  // Only the chosen generation is published. Equivalent cached summaries need no duplicate publication work.
  if(preferredRow(rows.get(base.symbol),candidate))rows.set(base.symbol,requireComplete?validateTrustedRow(normalized):candidate);
 }catch(e){const reason=e instanceof Error?e.message:'SYNC_SOURCE_INVALID';if(!excluded[reason])console.info('trusted_export_rejection',JSON.stringify({reason,symbol:base.symbol,market:base.market,tradeDate:base.tradeDate||base.date,source:base.source,status:base.status,validationError:base.validationError,turnover:base.turnoverValue,keys:Object.keys(base),rawKeys:Object.keys(base.raw||{}),rawTurnover:Object.fromEntries(Object.entries(base.raw||{}).filter(([k])=>/amount|money|value|金額|金钱/i.test(k))),referenceDates:(dated.get(base.symbol)||[]).map(r=>r.tradeDate)}));excluded[reason]=(excluded[reason]||0)+1;}
 for(const r of await readReplicatedMarketRows())if(preferredRow(rows.get(r.symbol),r))rows.set(r.symbol,r);
 const previousRows:any[]=[],previousSeen=new Set<string>();
 if(requireComplete)for(const row of rows.values()){
  if(!row.previousTradeDate)continue;
  const raw=inputs.find(r=>r.symbol===row.symbol&&r.market===row.market&&(r.tradeDate||r.date)===row.previousTradeDate);
  if(!raw)continue;
  try{const previous=validateTrustedRow(resolveStoredPrevious(raw,dated.get(row.symbol)||[])),key=previous.symbol+':'+previous.market+':'+previous.tradeDate;
   if(Math.abs(previous.close-row.previousClose)>1e-6)throw Error('SYNC_PREVIOUS_CLOSE_MISMATCH');
   if(!previousSeen.has(key)){previousRows.push(previous);previousSeen.add(key);}
  }catch(e){const reason=e instanceof Error?e.message:'SYNC_REFERENCE_INVALID';excluded[reason]=(excluded[reason]||0)+1;}
 }
 return {rows:[...rows.values()],previousRows,excluded};
}
const bytes=(s:string)=>new TextEncoder().encode(s);
async function mac(secret:string,message:string){const key=await crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes(message)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export async function syncSignature(secret:string,message:string){return mac(secret,message);}
function same(a:string,b:string){let difference=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return difference===0;}
export async function trustedSnapshotResponse(request:Request){
 const secret=(env as any).MARKET_SYNC_KEY,stamp=request.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=request.headers.get('X-Stock-Lens-Sync-Nonce')||'',signature=request.headers.get('X-Stock-Lens-Sync-Signature')||'';
 if(request.method!=='GET'||!secret||!/^\d+$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>60000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||!same(signature,await mac(secret,stamp+':'+nonce+':'+TRUSTED_SYNC_PATH)))return Response.json({error:'Forbidden'},{status:403,headers:{'Cache-Control':'no-store'}});
 const started=Date.now();console.info('trusted_export_stage',JSON.stringify({stage:'collect',started}));const collected=await collectTrustedMarketRows();console.info('trusted_export_stage',JSON.stringify({stage:'validated',rows:collected.rows.length,elapsed:Date.now()-started}));// Records were read from already published D1 generations and revalidated above.
 // Export never rewrites the source database; only the destination coverage difference needs writes.
 console.info('trusted_export_stage',JSON.stringify({stage:'response',rows:collected.rows.length,elapsed:Date.now()-started}));const binding=(env as any).DB as D1Database,ids=new Set(collected.rows.map(r=>r.symbol)),missing=trustedUniverse.filter(s=>!ids.has(s.id));
 // Bounded production D1 audit evidence, separate from the unchanged source price records.
 await binding.prepare('CREATE TABLE IF NOT EXISTS market_snapshot_export_audits (id TEXT PRIMARY KEY,payload TEXT NOT NULL,updated_at INTEGER NOT NULL)').run();
 const audit={version:TRUSTED_SYNC_VERSION,effectiveDate:latestCompletedDate(),universeCount:trustedUniverse.length,scannedCount:trustedUniverse.length,presentCount:ids.size,missingCount:missing.length,twseMissing:missing.filter(s=>s.market==='上市').length,tpexMissing:missing.filter(s=>s.market==='上櫃').length,previousReferenceCount:collected.previousRows.length,publicationGate:'official-price-day',rejectedReasons:collected.excluded,generatedAt:new Date().toISOString()};
 await binding.prepare('INSERT INTO market_snapshot_export_audits (id,payload,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(TRUSTED_SYNC_VERSION,JSON.stringify(audit),Date.now()).run();
 const body=JSON.stringify({version:TRUSTED_SYNC_VERSION,generatedAt:new Date().toISOString(),effectiveDate:latestCompletedDate(),universeCount:trustedUniverse.length,...collected});
 return new Response(body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await mac(secret,nonce+':'+body)}});
}
export async function verifySyncBody(secret:string,nonce:string,body:string,signature:string){if(!same(signature,await mac(secret,nonce+':'+body)))throw Error('SYNC_RESPONSE_SIGNATURE_INVALID');}
