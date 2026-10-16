import {readSnapshot, writeSnapshot} from './server-snapshot';
import {assertIntradayPublication} from './intraday-candles';
import {hourlyIndicators} from './cdp-resonance';
import {FUGLE_60M, fugleCacheFresh, requestFugle60m, type Fugle60mSnapshot} from './fugle-60m';

const providerKey = 'intraday:fugle:provider-backoff';
const pending = new Map<string, Promise<Fugle60mSnapshot | null>>();
const requests: number[] = [];
function reserve() {
  const now = Date.now();
  while (requests.length && requests[0] <= now - 60_000) requests.shift();
  if (requests.length >= FUGLE_60M.requestsPerMinute) return false;
  requests.push(now);
  return true;
}
const log = (event: string, symbol: string, reason?: string) => console.info(event, {symbol, ...(reason ? {reason} : {})});

/** Reuses the trusted intraday snapshot and existing D1 cooldown storage. */
export async function tryFugle60m(symbol: string, market: string, key?: string): Promise<Fugle60mSnapshot | null> {
  if (pending.has(symbol)) return pending.get(symbol)!;
  if (!key) {log('fugle_60m_fallback_used', symbol, 'FUGLE_NOT_CONFIGURED'); return null;}
  if (pending.size >= 2) {log('fugle_60m_fallback_used', symbol, 'FUGLE_CONCURRENCY_LIMIT'); return null;}
  const task = (async () => {
    const old = await readSnapshot<Fugle60mSnapshot>('intraday60:' + symbol);
    if (old && fugleCacheFresh(old.data)) {
      try {assertIntradayPublication(old.data); return old.data;} catch {/* Fetch a verified replacement. */}
    }
    const states = await Promise.all([readSnapshot<{nextRetryAt: string}>(providerKey, true),
      readSnapshot<{nextRetryAt: string}>('intraday:fugle:retry:' + symbol, true)]);
    if (states.some(s => s && Date.parse(s.data.nextRetryAt) > Date.now())) {
      log('fugle_60m_fallback_used', symbol, 'FUGLE_COOLDOWN'); return null;
    }
    const result = await requestFugle60m({key, symbol, market, reserve});
    if (result.ok) {
      try {
        assertIntradayPublication(result.snapshot, old);
        await writeSnapshot('intraday60:' + symbol, result.snapshot, result.snapshot.dataDate);
        // Safe runtime acceptance evidence: public candles and existing MA math
        // only. Never include the request, runtime environment or credential.
        const bars = result.snapshot.bars, ma60 = hourlyIndicators(bars).ma.MA60.at(-1);
        console.info('fugle_60m_success', {symbol, httpStatus: 200, count: bars.length,
          dataDate: result.snapshot.dataDate, source: 'fugle', cachePublished: true,
          ma60, ma60Valid: typeof ma60 === 'number' && Number.isFinite(ma60),
          firstTimestamp: bars[0].startTime, lastBar: bars.at(-1)});
        return result.snapshot;
      } catch {
        // A newer trusted fallback must not be overwritten by historical Fugle data.
        log('fugle_60m_schema_invalid', symbol, 'FUGLE_PUBLICATION_REJECTED');
        await writeSnapshot('intraday:fugle:retry:' + symbol,
          {nextRetryAt: new Date(Date.now() + FUGLE_60M.intradayCacheMs).toISOString()}, null);
      }
    } else {
      log(result.event, symbol, result.reason);
      const global = result.event === 'fugle_60m_auth_error' || result.event === 'fugle_60m_rate_limited' || result.event === 'fugle_60m_timeout';
      await writeSnapshot(global ? providerKey : 'intraday:fugle:retry:' + symbol, result.retry, null);
    }
    log('fugle_60m_fallback_used', symbol);
    return null;
  })().catch(() => {log('fugle_60m_fallback_used', symbol, 'FUGLE_CACHE_OR_SOURCE_FAILURE'); return null;})
    .finally(() => pending.delete(symbol));
  pending.set(symbol, task);
  return task;
}
