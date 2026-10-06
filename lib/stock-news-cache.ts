import {env} from 'cloudflare:workers';
import {stockNews,selectNews,newsContext} from './stock-news';
import {readSnapshot,writeSnapshot} from './server-snapshot';
const pending=new Map<string,Promise<any>>();
const ttl=()=>Math.max(30,Math.min(60,Number((env as any).NEWS_CACHE_TTL_MINUTES)||45))*60_000;
export async function readStockNews(symbol:string){
 const snapshot=await readSnapshot<any>(`stock-news:${symbol}`),data=snapshot?.data,context=newsContext(symbol);
 const needsRefresh=!data||!Number.isFinite(Date.parse(data.checkedAt||''))||Date.now()-Date.parse(data.checkedAt||'')>(data.refreshFailed?5*60_000:ttl());
 const news=selectNews(data?.news||[],symbol,context.companyName);
 return {...data,symbol,companyName:context.companyName,news,status:data?(data.refreshFailed||Date.now()-Date.parse(data.updatedAt||'')>ttl()?'stale':'ready'):'building',stale:!!data&&(data.refreshFailed||Date.now()-Date.parse(data.updatedAt||'')>ttl()),needsRefresh,snapshotUpdatedAt:data?.updatedAt||null};
}
export function refreshStockNews(symbol:string,force=false):Promise<any>{
 if(pending.has(symbol))return pending.get(symbol)!;
 const task=(async()=>{
  const previous=await readStockNews(symbol);if(!force&&!previous.needsRefresh)return previous;
  const result=await stockNews(symbol,previous.companyName),checkedAt=new Date().toISOString(),failed=result.sources.some(s=>s.status==='unavailable'),succeeded=result.sources.some(s=>s.status==='ready');
  const preserve=!succeeded||!result.news.length&&failed&&previous.news.length>0;
  const news=preserve?previous.news:selectNews([...result.news,...(failed?previous.news:[])],symbol,previous.companyName);
  const data={symbol,companyName:previous.companyName,news,sources:result.sources,query:result.query,industryKeywords:result.industryKeywords,checkedAt,updatedAt:preserve?previous.snapshotUpdatedAt:checkedAt,refreshFailed:preserve||!succeeded,errorReason:preserve||!succeeded?'NEWS_PROVIDER_FAILED':null};
  await writeSnapshot(`stock-news:${symbol}`,data,news.map(n=>n.publishedAt).filter(Boolean).sort().at(-1)?.slice(0,10)||null);
  return readStockNews(symbol);
 })().finally(()=>pending.delete(symbol));pending.set(symbol,task);return task;
}
