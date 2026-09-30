import {memberToken,supabaseFailure} from '@/lib/supabase-server';
import {readSnapshot} from '@/lib/server-snapshot';
import {runDailyMarketIngestion,currentMarketTarget,HEATMAP_KEY} from '@/lib/market-ingestion-runtime';
export async function GET(req:Request){
 try{
  await memberToken(req);
  const p=new URL(req.url).searchParams;
  // Flow refresh already publishes this projection atomically. rebuild only reads it.
  const ingestion=(p.get('refresh')==='1'||p.get('background')==='1')&&p.get('rebuild')!=='1'
   ?await runDailyMarketIngestion(currentMarketTarget()):null;
  const stored=await readSnapshot<any>(HEATMAP_KEY);
  if(!stored?.data?.stocks?.length)return Response.json({error:'尚無最近有效成交資料快照',ingestion},{status:503});
  return Response.json({...stored.data,ingestion,cacheStatus:'snapshot',snapshotUpdatedAt:new Date(stored.updatedAt).toISOString()},
   {headers:{'Cache-Control':'no-store'}});
 }catch(error){return supabaseFailure(error)}
}
