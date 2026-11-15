import {readOfficialPeerPe} from './official-market-fundamentals';
import {hydrateValuation,officialValuationMetrics} from './fundamental-normalization';
import {env} from 'cloudflare:workers';
import {classifyStock} from './market-themes';
import catalog from './data/stocks.json';
import {calculatePeerPe,comparablePeers,type PeerPeSample} from './peer-pe';
import {validateDataset} from './dataset-validation';
import {latestCompletedDate} from './data-integrity';
import {readSnapshot} from './server-snapshot';
export async function readPeerPe(symbol:string){
 try{const market=catalog.stocks.find(s=>s.id===symbol)?.market==='上櫃'?'上櫃':'上市';const value=await readOfficialPeerPe(symbol,market);if(value.sampleCount)return value;}catch{/* The existing verified snapshot comparison remains available. */}
 const classification=classifyStock(symbol,null),asOf=latestCompletedDate(),db=(env as any).DB as D1Database|undefined,samples:PeerPeSample[]=[];
 if(!db)throw Error('PEER_STORE_UNAVAILABLE');
 const candidates=new Map<string,any>(),failures=new Map<string,any>();
 const failedKeys=(await db.prepare('SELECT key FROM data_snapshots WHERE key>=? AND key<? LIMIT 3000').bind('validation-failure:valuation:','validation-failure:valuation:\uffff').all<any>()).results||[];
 // Read failure payloads only when a scoped marker actually exists, not one D1 lookup per peer.
 const relevant=new Set<string>();
 const ids=catalog.stocks.filter(s=>s.id!==symbol&&comparablePeers(classification,classifyStock(s.id,null))).map(s=>s.id);
 for(const id of ids)relevant.add('validation-failure:valuation:'+id);for(let i=0;i<failedKeys.length;i+=8)await Promise.all(failedKeys.slice(i,i+8).filter((r:any)=>relevant.has(r.key)).map(async(r:any)=>failures.set(r.key.slice('validation-failure:valuation:'.length),(await readSnapshot<any>(r.key))?.data)));
 for(let i=0;i<ids.length;i+=80){const part=ids.slice(i,i+80),result=await db.prepare(`SELECT v.symbol,v.trade_date,v.payload FROM valuation_snapshots v WHERE v.symbol IN (${part.map(()=>'?').join(',')}) AND v.trade_date=(SELECT MAX(p.trade_date) FROM valuation_snapshots p WHERE p.symbol=v.symbol AND p.trade_date<=?)`).bind(...part,asOf).all<{symbol:string;trade_date:string;payload:string}>();
  for(const row of result.results||[])try{const value=hydrateValuation(JSON.parse(row.payload),row.trade_date);if(value)candidates.set(row.symbol,{value,date:row.trade_date});}catch{}
 }
 // The existing published official array contains verified peers even before any
 // user has visited their stock page. No provider request or per-peer ETL here.
 const idSet=new Set(ids);
 for(const market of ['TWSE','TPEx']){const saved=await readSnapshot<any[]>(`v2:official:${market}:valuation`);if(!Array.isArray(saved?.data))continue;for(const row of saved.data){const id=String(row.Code||row.SecuritiesCompanyCode||row['證券代號']||''),value=officialValuationMetrics(row,market+' official valuation');if(!idSet.has(id)||!value)continue;const date=value.pe.dataDate||value.pb.dataDate;if(!candidates.has(id)||date>candidates.get(id).date)candidates.set(id,{value,date});}}
 for(const [id,{value:v,date}]of candidates){const metric=v.pe,validation=validateDataset('valuation',v),failed=failures.get(id);samples.push({symbol:id,pe:metric?.value??null,eps:v.eps??null,classification:classifyStock(id,null),dataDate:metric?.dataDate||date,source:metric?.source||'',validated:validation.valid&&metric?.validation?.valid!==false,publicationFailed:!!(metric?.validation?.publicationFailed||failed&&!failed.resolvedAt)});}

 return calculatePeerPe(symbol,classification,samples,asOf);
}
