import { memberToken } from '@/lib/supabase-server';
import { readClassifiedFlow } from '@/lib/classified-flow-cache';
import { readStarMap, writeStarMap } from '@/lib/star-map-snapshot';
import { readSnapshot } from '@/lib/server-snapshot';
import { CLASSIFICATION_VERSION } from '@/lib/market-themes';
import { MARKET_RECORD_VERSION } from '@/lib/canonical-market';
import { latestInstitutionalDay } from '@/lib/institutional-latest';
import { refreshMarketFlow } from '@/app/api/market-flow/route';

let refreshing: Promise<void>|null = null;
async function revalidate(req:Request){
  if(refreshing)return refreshing;
  refreshing=(async()=>{
    const [twse,tpex,stored]=await Promise.all([latestInstitutionalDay('TWSE'),latestInstitutionalDay('TPEx'),readStarMap()]);
    if(!twse||!tpex||twse.date!==tpex.date||stored?.data?.date>=twse.date)return;
    await refreshMarketFlow(new Request(new URL('/api/market-flow?mode=history&refresh=1',req.url),{headers:req.headers}));
  })().finally(()=>{refreshing=null});
  return refreshing;
}

export async function GET(req: Request) {
  try {
    await memberToken(req);
    if(new URL(req.url).searchParams.get('background')==='1'){
      await revalidate(req);
      const updated=await readStarMap();
      if(!updated)return Response.json({error:'完整星圖快照尚未產生'},{status:503});
      return Response.json({...updated.data,cacheStatus:'snapshot',snapshotUpdatedAt:new Date(updated.updatedAt).toISOString()},{headers:{'Cache-Control':'no-store'}});
    }
    const started = performance.now();
    const stored = await readStarMap();
    const readMs = performance.now() - started;
    if (stored) return Response.json({ ...stored.data, cacheStatus: 'snapshot', snapshotUpdatedAt: new Date(stored.updatedAt).toISOString() }, {
      headers: { 'Server-Timing': `snapshot;dur=${readMs.toFixed(1)}`, 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' },
    });
    // One-time migration from the existing complete history snapshot. Never publish a partial frame.
    const history = await readSnapshot<any>(`market-flow:history:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`)
      || await readClassifiedFlow('history');
    const complete = await writeStarMap(history?.data);
    if (!complete) return Response.json({ error: '完整星圖快照尚未產生' }, { status: 503 });
    const updated = await readStarMap();
    return Response.json({ ...complete, cacheStatus: 'snapshot', snapshotUpdatedAt: updated ? new Date(updated.updatedAt).toISOString() : null }, {
      headers: { 'Server-Timing': `snapshot;dur=${readMs.toFixed(1)}, migration;dur=${(performance.now() - started - readMs).toFixed(1)}`, 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' },
    });
  } catch (error) {
    console.error('Star map snapshot read failed', error);
    return Response.json({ error: '完整星圖快照暫時無法讀取' }, { status: 503 });
  }
}
