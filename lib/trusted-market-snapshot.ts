import {env} from 'cloudflare:workers';
import catalog from './data/stocks.json';
import {CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {latestCompletedDate,priceIntegrity,sourcePriority} from './data-integrity';
import {assertPublication} from './publication-gate';
import {assertSnapshotIntegrity} from './data-integrity';
import {readSnapshot,snapshotKeys} from './server-snapshot';

export const TRUSTED_SYNC_VERSION='trusted-market-sync-v1';
export const TRUSTED_SYNC_PATH='/internal/trusted-market-snapshot';
export const trustedUniverse=catalog.stocks.filter(s=>/^\d{4,6}$/.test(s.id)&&['上市','上櫃'].includes(s.market));
const symbols=new Map(trustedUniverse.map(s=>[s.id,s]));
export function validateTrustedRow(input:any,now=new Date()){
 const symbol=String(input.symbol||input.id||''),stock=symbols.get(symbol);
 if(!stock||input.market!==stock.market)throw Error('SYNC_SYMBOL_MARKET_INVALID');
 if(input.status&&input.status!=='valid'||input.completeness&&input.completeness!=='complete'||input.validation?.valid===false)throw Error('SYNC_SOURCE_NOT_COMPLETE');
 if(!input.source||!input.validatedAt||!Number.isFinite(Date.parse(input.validatedAt)))throw Error('SYNC_PROVENANCE_MISSING');
 const row=priceIntegrity(input,{symbol,market:stock.market,now});
 if(row.previousClose===null||!row.previousTradeDate)throw Error('SYNC_PREVIOUS_REFERENCE_MISSING');
 const turnover=input.turnoverValue??input.turnover;
 if(typeof turnover!=='number'||!Number.isFinite(turnover)||turnover<0)throw Error('SYNC_TURNOVER_INVALID');
 // Reject alterations rather than silently correcting a purported trusted record.
 for(const k of ['change','changePct'])if(typeof input[k]!=='number'||Math.abs(input[k]-row[k])>1e-6)throw Error('SYNC_VALUE_NOT_VALIDATED');
 const stale=row.tradeDate<latestCompletedDate(now);
 if(stale&&input.stale!==true)throw Error('SYNC_STALE_MARKER_MISSING');
 const result={...row,id:symbol,name:input.name||stock.name,turnoverValue:turnover,turnover,validatedAt:input.validatedAt,completeness:'complete',stale};
 const key='official-price-day:'+stock.market+':'+row.tradeDate;
 assertSnapshotIntegrity(key,{market:stock.market,rows:[result]},row.tradeDate,null);
 assertPublication(key,{market:stock.market,rows:[result]},row.tradeDate,null);
 return result;
}
export function preferredRow(previous:any,next:any){return !previous||next.tradeDate>previous.tradeDate||next.tradeDate===previous.tradeDate&&sourcePriority(next.source)>sourcePriority(previous.source);}
export async function readReplicatedMarketRows(symbol?:string,market?:string){
 const db=(env as any).DB as D1Database|undefined;if(!db)return [];
 try{const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='trusted_market_snapshots'").first();if(!exists)return [];
 const statement=symbol&&market?db.prepare('SELECT payload FROM trusted_market_snapshots WHERE symbol=? AND market=? ORDER BY trade_date DESC LIMIT 2').bind(symbol,market):db.prepare('SELECT payload FROM trusted_market_snapshots ORDER BY trade_date DESC');const result=await statement.all<any>();return (result.results||[]).flatMap(r=>{try{const row=JSON.parse(r.payload);return [validateTrustedRow({...row,stale:row.tradeDate<latestCompletedDate()})]}catch{return []}});
 }catch{return []}
}
/** Read trusted cache only: no provider traffic or member records. */
export async function collectTrustedMarketRows(requireComplete=true){
 const rows=new Map<string,any>(),excluded:Record<string,number>={},allOfficial=await snapshotKeys('official-price-day:',500);
 const keys=[`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`,...['TWSE','TPEx'].flatMap(m=>allOfficial.filter(k=>k.startsWith('official-price-day:'+m+':')).sort().reverse().slice(0,2))];
 const add=(r:any,updatedAt:number,fallbackMarket?:string)=>{
  const symbol=String(r.symbol||r.id||''),stock=symbols.get(symbol);if(!stock)return;
  try{const base={...r,symbol,market:r.market||fallbackMarket||stock.market,changePct:r.changePct??r.changePercent,turnoverValue:r.turnoverValue??r.turnover,validatedAt:new Date(updatedAt).toISOString(),stale:(r.tradeDate||r.date)<latestCompletedDate()};
   const candidate=requireComplete?validateTrustedRow(base):priceIntegrity(base,{symbol,market:stock.market});
   if(preferredRow(rows.get(symbol),candidate))rows.set(symbol,candidate);
  }catch(e){const reason=e instanceof Error?e.message:'SYNC_SOURCE_INVALID';excluded[reason]=(excluded[reason]||0)+1;}
 };
 for(const key of keys){const s=await readSnapshot<any>(key);for(const r of s?.data?.stocks||s?.data?.rows||[])add(r,s!.updatedAt,s?.data?.market);}
 const stockKeys=(await snapshotKeys('stock:',5000)).filter(k=>symbols.has(k.slice(6)));
 for(let start=0;start<stockKeys.length;start+=8)await Promise.all(stockKeys.slice(start,start+8).map(async key=>{const s=await readSnapshot<any>(key);for(const r of s?.data?.bars?.slice(-2)||[])add({...r,symbol:key.slice(6),source:r.source||s!.data.source},s!.updatedAt,s?.data?.market);}));
 for(const r of await readReplicatedMarketRows())if(preferredRow(rows.get(r.symbol),r))rows.set(r.symbol,r);
 return {rows:[...rows.values()],excluded};
}
const bytes=(s:string)=>new TextEncoder().encode(s);
async function mac(secret:string,message:string){const key=await crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes(message)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export async function syncSignature(secret:string,message:string){return mac(secret,message);}
function same(a:string,b:string){let difference=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return difference===0;}
export async function trustedSnapshotResponse(request:Request){
 const secret=(env as any).MARKET_SYNC_KEY,stamp=request.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=request.headers.get('X-Stock-Lens-Sync-Nonce')||'',signature=request.headers.get('X-Stock-Lens-Sync-Signature')||'';
 if(request.method!=='GET'||!secret||!/^\d+$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>60000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||!same(signature,await mac(secret,stamp+':'+nonce+':'+TRUSTED_SYNC_PATH)))return Response.json({error:'Forbidden'},{status:403,headers:{'Cache-Control':'no-store'}});
 const collected=await collectTrustedMarketRows(),body=JSON.stringify({version:TRUSTED_SYNC_VERSION,generatedAt:new Date().toISOString(),effectiveDate:latestCompletedDate(),universeCount:trustedUniverse.length,...collected});
 return new Response(body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await mac(secret,nonce+':'+body)}});
}
export async function verifySyncBody(secret:string,nonce:string,body:string,signature:string){if(!same(signature,await mac(secret,nonce+':'+body)))throw Error('SYNC_RESPONSE_SIGNATURE_INVALID');}
