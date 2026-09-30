import {memberToken,supabaseFailure} from '@/lib/supabase-server';
import {readClassifiedFlow} from '@/lib/classified-flow-cache';
import {resumeStagedMarketPromotion,runDailyMarketIngestion,currentMarketTarget,marketIngestionStatus} from '@/lib/market-ingestion-runtime';
export async function refreshMarketFlow(req:Request){
 try{
  await memberToken(req);
  const p=new URL(req.url).searchParams,target=p.get('targetDate')||currentMarketTarget();
  if(req.method==='POST'&&p.get('action')==='promote-staging')return Response.json(await resumeStagedMarketPromotion(target),{headers:{'Cache-Control':'no-store'}});
  if(p.get('diagnostic')==='ingestion-v2')return Response.json(await marketIngestionStatus(target),{headers:{'Cache-Control':'no-store'}});
  const refresh=p.get('refresh')==='1'||p.get('background')==='1';
  const ingestion=refresh?await runDailyMarketIngestion(target):null;
  const stored=await readClassifiedFlow(p.get('mode')==='history'?'history':'summary');
  if(!stored?.data?.rows?.length)return Response.json({error:'尚無最近有效成交資料快照',ingestion},{status:503});
  return Response.json({...stored.data,ingestion,cacheStatus:'snapshot',snapshotUpdatedAt:new Date(stored.updatedAt).toISOString()},
   {headers:{'Cache-Control':'no-store'}});
 }catch(error){return supabaseFailure(error)}
}
export const GET=refreshMarketFlow;

export const POST=refreshMarketFlow;
