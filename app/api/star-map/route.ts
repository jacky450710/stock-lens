import {memberToken} from '@/lib/supabase-server';
import {readStarMap} from '@/lib/star-map-snapshot';
import {runDailyMarketIngestion,currentMarketTarget} from '@/lib/market-ingestion-runtime';
export async function GET(req:Request){
 try{
  await memberToken(req);const p=new URL(req.url).searchParams;
  const ingestion=p.get('background')==='1'||p.get('refresh')==='1'?await runDailyMarketIngestion(currentMarketTarget()):null;
  const started=performance.now(),stored=await readStarMap();
  if(!stored)return Response.json({error:'完整星圖快照尚未產生',ingestion},{status:503});
  return Response.json({...stored.data,ingestion,cacheStatus:'snapshot',snapshotUpdatedAt:new Date(stored.updatedAt).toISOString()},
   {headers:{'Server-Timing':`snapshot;dur=${(performance.now()-started).toFixed(1)}`,'Cache-Control':'no-store'}});
 }catch(error){console.error('Star map snapshot read failed',error);return Response.json({error:'完整星圖快照暫時無法讀取'},{status:503})}
}
