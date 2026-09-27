import { CLASSIFICATION_VERSION } from './market-themes.ts';
import { MARKET_RECORD_VERSION, type CanonicalMarketRecord } from './canonical-market.ts';
import { readSnapshot } from './server-snapshot.ts';
import { readAnomalyIntelligenceV1 } from './anomaly-intelligence-reader.ts';
import { buildAnomalyRankingV1 } from './anomaly-intelligence-ranking-v1.ts';

/** Read only existing canonical snapshots and Phase 10A signals; no history or new snapshot. */
export async function readAnomalyRankingV1() {
  const intelligence = await readAnomalyIntelligenceV1();
  const key = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
  const priceSnapshot = await readSnapshot<{ stocks: CanonicalMarketRecord[]; dataDate: string }>(key);
  if (!priceSnapshot?.data?.stocks?.length || priceSnapshot.dataDate !== priceSnapshot.data.dataDate)
    throw Error('Latest canonical price snapshot unavailable');
  return buildAnomalyRankingV1(intelligence, priceSnapshot.data.stocks, priceSnapshot.data.dataDate);
}
