import { marketSnapshotFresh } from '@/lib/latest-trading-day';
import { GET as marketFlowGET } from '@/app/api/market-flow/route';
import { memberToken } from '@/lib/supabase-server';
import { readClassifiedFlow } from '@/lib/classified-flow-cache';
import { readStarMap, writeStarMap } from '@/lib/star-map-snapshot';
import { readSnapshot } from '@/lib/server-snapshot';
import { CLASSIFICATION_VERSION } from '@/lib/market-themes';
import { MARKET_RECORD_VERSION } from '@/lib/canonical-market';

export async function GET(req: Request) {
  try {
    await memberToken(req);
    const started = performance.now();
    const stored = await readStarMap();
    const readMs = performance.now() - started;
    if(new URL(req.url).searchParams.get('cached')==='1')return Response.json(stored?{...stored.data,cacheStatus:'snapshot'}:{status:'BUILDING',rows:[]},{status:stored?200:202,headers:{'Cache-Control':'no-store'}});
    if (stored && marketSnapshotFresh(stored.data) && new URL(req.url).searchParams.get('refresh') !== '1') return Response.json({ ...stored.data, cacheStatus: 'snapshot' }, {
      headers: { 'Server-Timing': `snapshot;dur=${readMs.toFixed(1)}`, 'Cache-Control': 'no-store' },
    });
    // One-time migration from the existing complete history snapshot. Never publish a partial frame.
    let history = await readSnapshot<any>(`market-flow:history:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`)
      || await readClassifiedFlow('history');
    if (!history?.data?.historyComplete || !marketSnapshotFresh(history?.data) || new URL(req.url).searchParams.get('refresh') === '1') {
      const url = new URL('/api/market-flow?mode=history',req.url);
      if(new URL(req.url).searchParams.get('refresh')==='1')url.searchParams.set('refresh','1');
      const result = await marketFlowGET(new Request(url,{headers:req.headers}));
      if (!result.ok) return result;
      history = {data:await result.json()} as any;
    }
    const complete = await writeStarMap(history?.data);
    if (!complete) return Response.json({ error: '官方歷史資料建置中', status:'BUILDING', historyDays:history?.data?.historyDays || 0 }, { status: 202, headers:{'Cache-Control':'no-store'} });
    return Response.json({ ...complete, cacheStatus: 'snapshot' }, {
      headers: { 'Server-Timing': `snapshot;dur=${readMs.toFixed(1)}, migration;dur=${(performance.now() - started - readMs).toFixed(1)}`, 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Star map snapshot read failed', error);
    return Response.json({ error: '完整星圖快照暫時無法讀取' }, { status: 503 });
  }
}
