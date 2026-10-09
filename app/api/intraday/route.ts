import {waitUntil} from 'cloudflare:workers';
import catalog from '@/lib/data/stocks.json';
import {readSnapshot,writeSnapshot} from '@/lib/server-snapshot';
import {locked} from '@/lib/site-mode';
import {parseYahooIntraday,assertIntradayPublication} from '@/lib/intraday-candles';
const pending=new Map<string,Promise<any>>();
async function refresh(symbol:string,market:string){
 if(pending.has(symbol))return pending.get(symbol)!;
 const task=(async()=>{const suffix=market==='上櫃'?'TWO':'TW';const response=await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}.${suffix}?range=1mo&interval=5m&includePrePost=false`,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('INTRADAY_SOURCE_HTTP_'+response.status);const next=parseYahooIntraday(await response.json(),symbol,market),key='intraday60:'+symbol;
  const old=await readSnapshot(key);assertIntradayPublication(next,old);await writeSnapshot(key,next,next.dataDate);return next;
 })().finally(()=>pending.delete(symbol));pending.set(symbol,task);return task;
}
export async function GET(req:Request){
 const u=new URL(req.url),symbol=u.searchParams.get('id')||'',stock=catalog.stocks.find(s=>s.id===symbol),headers={'Cache-Control':'private, no-store'};
 if(!stock)return Response.json({error:'股號格式錯誤'},{status:400,headers});
 try{
  const stored=await readSnapshot<any>('intraday60:'+symbol);
  if(locked()){const m=await import('@/lib/membership');await m.canReadStock(req,symbol,(await readSnapshot<any>('stock:'+symbol))?.dataDate||stored?.dataDate||null);}
  let trusted:any=null;if(stored)try{assertIntradayPublication(stored.data);trusted=stored.data;}catch{}
  if(trusted&&u.searchParams.get('refresh')!=='1'){
   const needsRefresh=Date.now()-stored!.updatedAt>30_000;
   if(needsRefresh)waitUntil(refresh(symbol,stock.market).catch(()=>{}));
   return Response.json({...trusted,needsRefresh,cacheStatus:'snapshot',stale:needsRefresh},{headers});
  }
  try{return Response.json({...await refresh(symbol,stock.market),stale:false},{headers});}
  catch(e){console.error('intraday_source_unavailable',symbol,e instanceof Error?e.message:'unknown');return Response.json(trusted?{...trusted,stale:true,refreshFailed:true}:{symbol,bars:[],status:'unavailable',error:'目前無可驗證的 60 分鐘分時資料，請稍後重試。'},{status:trusted?200:503,headers});}
 }catch(e){if(locked()){const m=await import('@/lib/membership');if(e instanceof m.AccessError)return m.failure(e);}return Response.json({error:'分時資料暫時無法取得'},{status:503,headers});}
}
