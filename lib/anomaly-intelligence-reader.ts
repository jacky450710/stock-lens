import { GET as etfFlow } from '../app/api/etf-flow/route.ts';
import { CLASSIFICATION_VERSION } from './market-themes.ts';
import { MARKET_RECORD_VERSION, type CanonicalMarketRecord } from './canonical-market.ts';
import { readSnapshot } from './server-snapshot.ts';
import { resonanceFromCanonicalResponses } from './etf-resonance-view.ts';
import type { EtfData } from './etf-view.ts';
import { calculateAnomalyIntelligenceV1, type CanonicalInstitutionalDaily } from './anomaly-intelligence-v1.ts';

/** Read the existing official daily inputs. No backfill, history scoring or new holdings adapter. */
export async function readAnomalyIntelligenceV1(
  supplied?: { data: CanonicalInstitutionalDaily; dataDate: string | null },
  origin = 'https://stock-lens-unlocked-jacky.jacky450710.chatgpt.site',
  timing?: Record<string,number>,
) {
  const dailyStarted=performance.now();
  const snapshot = supplied ?? await readSnapshot<CanonicalInstitutionalDaily>('institutional-ranking:canonical-daily:v1');
  if(timing)timing.canonicalDailyRead=performance.now()-dailyStarted;
  const institutional = snapshot?.data;
  if (!institutional || snapshot?.dataDate !== institutional.tradeDate ||
    institutional.institutionalDataDate !== institutional.tradeDate || !institutional.dailyRows?.length)
    throw Error('Latest canonical institutional daily unavailable');
  const priceKey = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
  const inputStarted=performance.now();
  const [priceSnapshot, etfResults] = await Promise.all([
    readSnapshot<{ stocks: CanonicalMarketRecord[]; dataDate: string }>(priceKey).then(value=>{
      if(timing)timing.canonicalPriceRead=performance.now()-inputStarted;
      return value;
    }),
    Promise.allSettled(['0050', '0056', '00878', '00981A'].map(async symbol => {
      const response = await etfFlow(new Request(`${origin}/api/etf-flow?symbol=${symbol}`));
      if (!response.ok) throw Error(`Canonical ETF ${symbol} unavailable`);
      return await response.json() as EtfData;
    })).then(value=>{
      if(timing)timing.canonicalEtfReads=performance.now()-inputStarted;
      return value;
    }),
  ]);
  if(timing)timing.priceAndEtfReads=performance.now()-inputStarted;
  let etf = null;
  if (etfResults.every(result => result.status === 'fulfilled')) {
    try { etf = resonanceFromCanonicalResponses(etfResults.map(result => (result as PromiseFulfilledResult<EtfData>).value)); }
    catch { /* Only ETF signals are withheld when either full snapshot or date cohort fails. */ }
  }
  const prices = priceSnapshot?.data?.stocks?.filter(row => row.tradeDate === priceSnapshot.data.dataDate) ?? [];
  const signalStarted=performance.now();
  const rows = calculateAnomalyIntelligenceV1(institutional, prices, etf);
  if(timing)timing.phase10aSignals=performance.now()-signalStarted;
  return {
    version: 'anomaly-intelligence-v1',
    institutionalDataDate: institutional.tradeDate,
    priceDataDate: priceSnapshot?.data?.dataDate ?? null,
    etfPreviousDate: etf?.comparisonFrom ?? null,
    etfCurrentDate: etf?.comparisonTo ?? null,
    institutionalSource: 'institutional-ranking:canonical-daily:v1.dailyRows',
    priceSource: priceKey,
    etfSource: etf ? 'Phase 9 canonical ETF resonance' : 'UNVERIFIED',
    // The old anomaly-ranking records are deliberately not an input.
    rows,
  };
}
