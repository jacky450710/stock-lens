import {withLockedApi} from '@/lib/locked-request-access';
import { memberToken } from '@/lib/supabase-server';
import { readClassifiedFlow } from '@/lib/classified-flow-cache';
import { readStarMap, writeStarMap } from '@/lib/star-map-snapshot';
import { readSnapshot } from '@/lib/server-snapshot';
import { CLASSIFICATION_VERSION } from '@/lib/market-themes';
import { MARKET_RECORD_VERSION } from '@/lib/canonical-market';

async function GETImpl(req: Request) {
  try {
    await memberToken(req);
    const started = performance.now();
    const stored = await readStarMap();
    const readMs = performance.now() - started;
    if (stored) return Response.json({ ...stored.data, cacheStatus: 'snapshot' }, {
      headers: { 'Server-Timing': `snapshot;dur=${readMs.toFixed(1)}`, 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' },
    });
    // One-time migration from the existing complete history snapshot. Never publish a partial frame.
    const history = await readSnapshot<any>(`market-flow:history:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1:leaders-v2`)
      || await readClassifiedFlow('history');
    const complete = await writeStarMap(history?.data);
    if (!complete) return Response.json({ error: '完整星圖快照尚未產生' }, { status: 503 });
    return Response.json({ ...complete, cacheStatus: 'snapshot' }, {
      headers: { 'Server-Timing': `snapshot;dur=${readMs.toFixed(1)}, migration;dur=${(performance.now() - started - readMs).toFixed(1)}`, 'Cache-Control': 'public, max-age=30, stale-while-revalidate=300' },
    });
  } catch (error) {
    console.error('Star map snapshot read failed', error);
    return Response.json({ error: '完整星圖快照暫時無法讀取' }, { status: 503 });
  }
}

export const GET=withLockedApi(GETImpl);
