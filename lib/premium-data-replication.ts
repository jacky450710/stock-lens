import {env} from 'cloudflare:workers';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {latestCompletedDate} from './data-integrity';
import {assertPublication,guardedSnapshot} from './publication-gate';
import {assertSnapshotIntegrity} from './data-integrity';
import {syncSignature,verifySyncBody} from './trusted-market-snapshot';
import {publishEtfReports,readEtf} from './etf-holdings';
import {readUniverse} from './etf-universe';
import {persistInstitutionalMarketDay} from './premium-data-update';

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
export async function premiumExportResponse(request:Request){
 const vars=env as any,url=new URL(request.url),stamp=request.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=request.headers.get('X-Stock-Lens-Sync-Nonce')||'',secret=vars.PREMIUM_DATA_SYNC_KEY;
 if(request.method!=='GET'||!secret||!/^\d+$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>60000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce)||request.headers.get('X-Stock-Lens-Sync-Signature')!==await syncSignature(secret,stamp+':'+nonce+':'+url.pathname+url.search))return Response.json({error:'Forbidden'},{status:403});
 const cursor=url.searchParams.get('cursor')||'';if(cursor&&!replicableSnapshot(cursor))return Response.json({error:'INVALID_CURSOR'},{status:400});
 const since=Number(url.searchParams.get('since')||0),until=Number(url.searchParams.get('until')||Date.now());if(!Number.isSafeInteger(since)||since<0||!Number.isSafeInteger(until)||until<since||until>Date.now()+60000)return Response.json({error:'INVALID_WATERMARK'},{status:400});
 const keys=await exportKeys(since,until),key=keys.find(k=>!cursor||compareKeys(k,cursor)>0),entry=key?await readSnapshot<any>(key,true):null;
 let fund:any=null;if(key?.startsWith('etf:holdings:'))fund=(await readUniverse()).find(f=>f.etfCode===key.slice(13))||null;
 if(key&&entry){assertSnapshotIntegrity(key,entry.data,entry.dataDate,null);assertPublication(key,entry.data,entry.dataDate,null);}
 const body=JSON.stringify({watermark:until,key,entry:entry?{data:entry.data,dataDate:entry.dataDate,updatedAt:entry.updatedAt}:null,fund,nextCursor:key&&keys.some(k=>compareKeys(k,key)>0)?key:null,effectiveTradeDate:entry?.dataDate||null,generatedAt:new Date().toISOString()});
 if(body.length>8_000_000)return Response.json({error:'REPLICATION_BATCH_TOO_LARGE'},{status:503});
 return new Response(body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await syncSignature(secret,nonce+':'+body)}});
}
export async function syncPremiumDataset(cursor:string|null,since=0,until=Date.now()){
 const vars=env as any,url=new URL(vars.PREMIUM_DATA_UPSTREAM||'');if(url.protocol!=='https:'||!url.hostname.endsWith('.chatgpt.site')||!vars.PREMIUM_DATA_SYNC_KEY||!vars.PREMIUM_DATA_DISPATCH_TOKEN)throw Error('PREMIUM_SYNC_CONFIGURATION_MISSING');
 url.pathname=PREMIUM_EXPORT_PATH;url.search='?'+new URLSearchParams({...(cursor?{cursor}:{}),since:String(since),until:String(until)});url.hash='';
 const stamp=String(Date.now()),nonce=crypto.randomUUID(),headers={'OAI-Sites-Authorization':'Bearer '+vars.PREMIUM_DATA_DISPATCH_TOKEN,'X-Stock-Lens-Sync-Time':stamp,'X-Stock-Lens-Sync-Nonce':nonce,'X-Stock-Lens-Sync-Signature':await syncSignature(vars.PREMIUM_DATA_SYNC_KEY,stamp+':'+nonce+':'+url.pathname+url.search)};
 const r=await fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('PREMIUM_SYNC_HTTP_'+r.status);
 const body=await r.text();if(body.length>8_000_000)throw Error('PREMIUM_SYNC_TOO_LARGE');await verifySyncBody(vars.PREMIUM_DATA_SYNC_KEY,nonce,body,r.headers.get('X-Stock-Lens-Sync-Signature')||'');
 const packet=JSON.parse(body);if(Math.abs(Date.now()-Date.parse(packet.generatedAt))>60000)throw Error('PREMIUM_SYNC_DATE_INVALID');
 if(packet.key){
  if(!replicableSnapshot(packet.key)||!packet.entry)throw Error('PREMIUM_SYNC_KEY_INVALID');
  const prior=await readSnapshot<any>(packet.key,true),marker=await readSnapshot<any>('premium-replica:'+packet.key);
  if((marker?.data?.sourceUpdatedAt||0)<packet.entry.updatedAt&&(!prior?.dataDate||packet.entry.dataDate>=prior.dataDate)){
   assertSnapshotIntegrity(packet.key,packet.entry.data,packet.entry.dataDate,prior);assertPublication(packet.key,packet.entry.data,packet.entry.dataDate,prior);
   if(packet.key.startsWith('etf:holdings:')){if(!packet.fund||packet.fund.etfCode!==packet.entry.data.etfCode)throw Error('PREMIUM_SYNC_ETF_IDENTITY');await publishEtfReports(packet.fund,[packet.entry.data.previous,packet.entry.data.current].filter(Boolean));await (env as any).DB.prepare("UPDATE etf_refresh_status SET completeness='complete',reason=NULL,checked_at=? WHERE etf_code=?").bind(new Date().toISOString(),packet.fund.etfCode).run();await readEtf(packet.fund.kind);}
   else{await writeSnapshot(packet.key,packet.entry.data,packet.entry.dataDate);if(packet.key.startsWith('institutional-history:market:')&&packet.entry.data.status==='READY')await persistInstitutionalMarketDay(packet.entry.data.market,packet.entry.data.tradeDate);}
   await writeSnapshot('premium-replica:'+packet.key,{sourceUpdatedAt:packet.entry.updatedAt,sourceDate:packet.entry.dataDate,stale:packet.entry.dataDate<latestCompletedDate(),lastSuccessAt:Date.now()},null);
  }
 }
 return {status:'replicated',watermark:packet.watermark,key:packet.key||null,nextCursor:packet.nextCursor,effectiveTradeDate:packet.effectiveTradeDate};
}
