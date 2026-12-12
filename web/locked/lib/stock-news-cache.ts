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
  await writeSnapshot(`stock-news:${symbol}`,data,news.map((n:{publishedAt:string|null})=>n.publishedAt).filter(Boolean).sort().at(-1)?.slice(0,10)||null);
  return readStockNews(symbol);
 })().finally(()=>pending.delete(symbol));pending.set(symbol,task);return task;
}

// Pages can refresh public feeds without a publisher or a writable database.
const pagesPending=new Map<string,Promise<any>>();
const recent=new Map<string,{expires:number;data:Awaited<ReturnType<typeof readStockNews>>}>();
export function pagesStockNews(symbol:string){
 const hit=recent.get(symbol);
 if(hit&&hit.expires>Date.now())return Promise.resolve(hit.data);
 const pending=pagesPending.get(symbol);
 if(pending)return pending;
 const task=(async()=>{
  const previous=hit?.data??await readStockNews(symbol);
  if(!hit&&!previous.needsRefresh&&previous.news.length)return previous;
  const result=await stockNews(symbol,previous.companyName);
  const retained=selectNews(previous.news||[],symbol,previous.companyName);
  const failed=result.sources.some(source=>source.status==='unavailable');
  const combined=selectNews([...result.news,...(failed?retained:[])],symbol,previous.companyName);
  const company=combined.filter(item=>item.scope==='stock');
  const news=company.length?company:combined;
  const stale=!result.news.length&&news.length>0;
  const data={...previous,...result,news,stale,status:stale?'stale':failed&&!news.length?'unavailable':'ready',
   snapshotUpdatedAt:stale?previous.snapshotUpdatedAt:new Date().toISOString(),needsRefresh:false};
  if(recent.size>=128)recent.delete(recent.keys().next().value!);
  recent.set(symbol,{expires:Date.now()+(failed||!news.length?300_000:ttl()),data});
  return data;
 })().finally(()=>pagesPending.delete(symbol));
 pagesPending.set(symbol,task);return task;
}
