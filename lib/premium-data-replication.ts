import {env} from 'cloudflare:workers';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {latestCompletedDate} from './data-integrity';
import {assertPublication,guardedSnapshot} from './publication-gate';
import {assertSnapshotIntegrity} from './data-integrity';
import {syncSignature,verifySyncBody} from './trusted-market-snapshot';
import {publishEtfReports,readEtf} from './etf-holdings';
import {readUniverse} from './etf-universe';
import {checksum,publishCopiedGeneration,materializeInstitutionalBatch,resourceExceeded,boundedText} from './premium-batch-writer';

export const PREMIUM_EXPORT_PATH='/internal/premium-data-export';
// Explicit public-market allowlist. Never export stock/member/session tables.
const prefixes=['official-price-day:','market-heatmap:','market-flow:summary:','institutional-history:official-v1','institutional-history:market:','etf:holdings:','market-flow:history:'];
export const replicableSnapshot=(key:string)=>prefixes.some(prefix=>key.startsWith(prefix))&&guardedSnapshot(key);
function compareKeys(a:string,b:string){const rank=(k:string)=>prefixes.findIndex(p=>k.startsWith(p));const diff=rank(a)-rank(b);if(diff)return diff;if(a.startsWith('official-price-day:')&&b.startsWith('official-price-day:')){const date=b.split(':').at(-1)!.localeCompare(a.split(':').at(-1)!);if(date)return date;}return a.localeCompare(b);}
async function exportKeys(since:number,until:number){
 const floor=new Date(Date.now()-45*86400000).toISOString().slice(0,10),db=(env as any).DB as D1Database;
 const groups=await Promise.all(prefixes.map(prefix=>db.prepare('SELECT key FROM data_snapshots WHERE key>=? AND key<? AND updated_at>? AND updated_at<=? ORDER BY key LIMIT 1000').bind(prefix,prefix+'\uffff',since,until).all<any>()));
 return [...new Set<string>(groups.flatMap(g=>(g.results||[]).map((r:any)=>r.key)))].filter(key=>!/(?:official-price-day:|institutional-history:market:)/.test(key)||key.split(':').at(-1)!>=floor).sort(compareKeys);
}
async function signedResponse(body:any,secret:string,nonce:string){const text=JSON.stringify(body);return new Response(text,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await syncSignature(secret,nonce+':'+text)}});}
export async function premiumExportResponse(request:Request){
 const vars=env as any,url=new URL(request.url),stamp=request.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=request.headers.get('X-Stock-Lens-Sync-Nonce')||'',secret=vars.PREMIUM_DATA_SYNC_KEY;
 if(request.method!=='GET'||!secret||!/^\d+$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>60000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||request.headers.get('X-Stock-Lens-Sync-Signature')!==await syncSignature(secret,stamp+':'+nonce+':'+url.pathname+url.search))return Response.json({error:'Forbidden'},{status:403});
 if(url.searchParams.get('protocol')!=='v25')return Response.json({error:'BATCH_PROTOCOL_REQUIRED'},{status:409});
 const db=vars.DB as D1Database,key=url.searchParams.get('key'),since=Number(url.searchParams.get('since')||0),until=Number(url.searchParams.get('until')||Date.now()),cursor=url.searchParams.get('cursor')||'';
 if(!Number.isSafeInteger(since)||since<0||!Number.isSafeInteger(until)||until<since||until>Date.now()+60000||cursor&&!replicableSnapshot(cursor)||key&&!replicableSnapshot(key))return Response.json({error:'INVALID_CURSOR'},{status:400});
 const keys=key?[]:await exportKeys(since,until),selected=key||keys.find(k=>!cursor||compareKeys(k,cursor)>0);
 const meta=selected?await db.prepare('SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?').bind(selected).first<any>():null;
 if(!meta)return signedResponse({key:null,nextCursor:null,watermark:until,generatedAt:new Date().toISOString()},secret,nonce);
 const parts=meta.payload.startsWith('@chunks:')?meta.payload.split(':'):null,count=parts?Number(parts.at(-1)):1,generation=parts?(parts.length===2?selected:parts.slice(1,-1).join(':')):null;
 if(!Number.isInteger(count)||count<1||count>96)throw Error('EXPORT_MANIFEST_INVALID');
 const version=await checksum(meta.payload+':'+meta.updated_at),offset=Number(url.searchParams.get('part')||0);
 if(!Number.isInteger(offset)||offset<0||offset>=count)return Response.json({error:'INVALID_PART'},{status:400});
 if(url.searchParams.has('version')&&url.searchParams.get('version')!==version)return Response.json({error:'SOURCE_VERSION_CHANGED'},{status:409});
 let chunks:any[]=[];
 if(url.searchParams.has('part'))chunks=parts?(await db.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? AND chunk_index>=? ORDER BY chunk_index LIMIT 4').bind(generation,offset).all<any>()).results||[]:[{chunk_index:0,payload:meta.payload}];
 if(chunks.some(r=>new TextEncoder().encode(r.payload).byteLength>96000))throw Error('EXPORT_CHUNK_TOO_LARGE');
 let fund:any=null;if(selected?.startsWith('etf:holdings:')&&!url.searchParams.has('part'))fund=(await readUniverse()).find(f=>f.etfCode===selected.slice(13))||null;
 return signedResponse({protocol:'v25',key:selected,date:meta.data_date,updatedAt:meta.updated_at,version,count,chunks:await Promise.all(chunks.map(async r=>({...r,checksum:await checksum(r.payload)}))),fund,nextCursor:keys.some(k=>compareKeys(k,selected!)>0)?selected:null,watermark:until,generatedAt:new Date().toISOString()},secret,nonce);
}
async function getPacket(params:Record<string,string>){
 const vars=env as any,url=new URL(vars.PREMIUM_DATA_UPSTREAM||'');if(url.protocol!=='https:'||!url.hostname.endsWith('.chatgpt.site')||!vars.PREMIUM_DATA_SYNC_KEY||!vars.PREMIUM_DATA_DISPATCH_TOKEN)throw Error('PREMIUM_SYNC_CONFIGURATION_MISSING');
 url.pathname=PREMIUM_EXPORT_PATH;url.search='?'+new URLSearchParams({protocol:'v25',...params});url.hash='';const stamp=String(Date.now()),nonce=crypto.randomUUID();
 const r=await fetch(url,{headers:{'OAI-Sites-Authorization':'Bearer '+vars.PREMIUM_DATA_DISPATCH_TOKEN,'X-Stock-Lens-Sync-Time':stamp,'X-Stock-Lens-Sync-Nonce':nonce,'X-Stock-Lens-Sync-Signature':await syncSignature(vars.PREMIUM_DATA_SYNC_KEY,stamp+':'+nonce+':'+url.pathname+url.search)},redirect:'manual',signal:AbortSignal.timeout(20000)});
 if(!r.ok){const reason=(await boundedText(r,8192)).slice(0,500);if(resourceExceeded(reason))throw Error('RESOURCE_EXCEEDED_SOURCE');throw Error(r.status===409?'PREMIUM_SYNC_VERSION_CHANGED':'PREMIUM_SYNC_HTTP_'+r.status);}
 const body=await boundedText(r,450000);await verifySyncBody(vars.PREMIUM_DATA_SYNC_KEY,nonce,body,r.headers.get('X-Stock-Lens-Sync-Signature')||'');
 const packet=JSON.parse(body);if(Math.abs(Date.now()-Date.parse(packet.generatedAt))>60000)throw Error('PREMIUM_SYNC_DATE_INVALID');return packet;
}
export async function syncPremiumDataset(cursor:string|null,since=0,until=Date.now()){
 const d=(env as any).DB as D1Database,state=cursor?.startsWith('{')?JSON.parse(cursor):null;
 const result=(next:any,key:string|null,date:string|null)=>({status:next?'partial':'replicated',watermark:until,key,nextCursor:next&&typeof next==='object'?JSON.stringify(next):next,effectiveTradeDate:date});
 if(!state){const p=await getPacket({since:String(since),until:String(until),...(cursor?{cursor}:{})});if(!p.key)return result(null,null,null);
  if(!replicableSnapshot(p.key))throw Error('PREMIUM_SYNC_KEY_INVALID');
  const marker=(await readSnapshot<any>('premium-replica:'+p.key,true))?.data,prior=await readSnapshot<any>(p.key,true);
  if(marker?.sourceUpdatedAt>=p.updatedAt||prior?.dataDate&&prior.dataDate>p.date)return result(p.nextCursor,p.key,p.date);
  return result({...p,chunks:undefined,phase:'chunks',part:0,chain:'',generation:p.key+':'+Date.now()+':'+crypto.randomUUID()},p.key,p.date);
 }
 if(!replicableSnapshot(state.key))throw Error('PREMIUM_SYNC_KEY_INVALID');
 if(state.phase==='chunks'){
  const p=await getPacket({key:state.key,part:String(state.part),version:state.version});if(p.key!==state.key||p.version!==state.version||p.count!==state.count||!p.chunks.length)throw Error('PREMIUM_SYNC_VERSION_MISMATCH');
  for(let i=0;i<p.chunks.length;i++){const c=p.chunks[i];if(c.chunk_index!==state.part+i||await checksum(c.payload)!==c.checksum)throw Error('PREMIUM_SYNC_CHUNK_INVALID');}
  await d.batch(p.chunks.map((c:any)=>d.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO UPDATE SET payload=excluded.payload').bind(state.generation,c.chunk_index,c.payload)));
  const saved=await d.prepare('SELECT chunk_index,payload FROM data_snapshot_chunks WHERE key=? AND chunk_index>=? ORDER BY chunk_index LIMIT 4').bind(state.generation,state.part).all<any>();
  for(const c of p.chunks){const r=saved.results?.find((r:any)=>r.chunk_index===c.chunk_index);if(!r||await checksum(r.payload)!==c.checksum)throw Error('PREMIUM_SYNC_READBACK');}
  if(state.part>0&&state.chain===undefined)throw Error('PREMIUM_SYNC_VERSION_CHANGED');
  for(const c of p.chunks)state.chain=await checksum((state.chain||'')+':'+c.checksum);
  state.part+=p.chunks.length;if(state.part===state.count)state.phase='publish';return result(state,state.key,state.date);
 }
 if(state.phase==='publish'){await getPacket({key:state.key,version:state.version});const published=await publishCopiedGeneration(state.key,state.date,state.generation,state.count,state.chain);state.recordCount=published.rows?.length??published.stocks?.length??published.current?.holdings?.length??null;state.phase='materialize';state.rowCursor=0;return result(state,state.key,state.date);}
 const value=(await readSnapshot<any>(state.key,true))?.data;if(!value)throw Error('PREMIUM_SYNC_PUBLISHED_MISSING');
 if(state.key.startsWith('institutional-history:market:')&&value.status==='READY'){const batch=await materializeInstitutionalBatch(value,state.rowCursor);state.rowCursor=batch.cursor;if(!batch.done)return result(state,state.key,state.date);}
 if(state.key.startsWith('etf:holdings:')){if(!state.fund||state.fund.etfCode!==value.etfCode)throw Error('PREMIUM_SYNC_ETF_IDENTITY');await publishEtfReports(state.fund,[value.previous,value.current].filter(Boolean));await readEtf(state.fund.kind);}
 await writeSnapshot('premium-replica:'+state.key,{sourceUpdatedAt:state.updatedAt,sourceDate:state.date,sourceVersion:state.version,checksum:state.chain,recordCount:state.recordCount,stale:state.date<latestCompletedDate(),lastSuccessAt:Date.now()},null);
 return {...result(state.nextCursor,state.key,state.date),sourceVersion:state.version,checksum:state.chain,recordCount:state.recordCount,readbackVerified:true};
}
