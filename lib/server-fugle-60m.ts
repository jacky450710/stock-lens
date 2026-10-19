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
type FugleFailure = {source:string;status:string;errorCode:string;httpStatus:number|null;nextRetryAt:string|null};
type AttemptOptions = {maxAttempts?:1|2;historyDays?:number;onFailure?:(state:FugleFailure)=>void};
function failure(reason:string,httpStatus:number|null=null,nextRetryAt:string|null=null):FugleFailure {
  const status=httpStatus===401?'fugle_auth_required':httpStatus===403?'fugle_forbidden':httpStatus===429?'fugle_rate_limited':
    reason==='FUGLE_NOT_CONFIGURED'?'fugle_configuration_missing':reason==='FUGLE_REQUEST_TIMEOUT'?'fugle_timeout':
    reason==='FUGLE_NETWORK_ERROR'?'fugle_network_error':reason==='FUGLE_INSUFFICIENT_DATA'?'fugle_insufficient_history':
    /INVALID|REJECTED|EMPTY|INCOMPLETE|REGRESSION|DOWNGRADE|TOO_LARGE/.test(reason)?'fugle_validation_failed':'fugle_unavailable';
  return {source:'fugle',status,errorCode:reason,httpStatus,nextRetryAt};
}

/** Reuses the trusted intraday snapshot and existing D1 cooldown storage. */
export async function tryFugle60m(symbol: string, market: string, key?: string, options:AttemptOptions={}): Promise<Fugle60mSnapshot | null> {
  if (pending.has(symbol)) return pending.get(symbol)!;
  if (!key) {log('fugle_60m_fallback_used', symbol, 'FUGLE_NOT_CONFIGURED'); options.onFailure?.(failure('FUGLE_NOT_CONFIGURED')); return null;}
  if (pending.size >= 2) {log('fugle_60m_fallback_used', symbol, 'FUGLE_CONCURRENCY_LIMIT'); options.onFailure?.(failure('FUGLE_CONCURRENCY_LIMIT')); return null;}
  const task = (async () => {
    const old = await readSnapshot<Fugle60mSnapshot>('intraday60:' + symbol);
    let trustedOld:typeof old=null;
    if (old) try {assertIntradayPublication(old.data);if(old.data.symbol===symbol&&old.data.market===market)trustedOld=old;}catch{}
    if (trustedOld && fugleCacheFresh(trustedOld.data)) return trustedOld.data;
    const states = await Promise.all([readSnapshot<FugleFailure>(providerKey, true),
      readSnapshot<FugleFailure>('intraday:fugle:retry:' + symbol, true)]);
    const cooling = states.find(s => s?.data.nextRetryAt && Date.parse(s.data.nextRetryAt) > Date.now());
    if (cooling) {
      options.onFailure?.(failure(cooling.data.errorCode||'FUGLE_COOLDOWN',cooling.data.httpStatus??null,cooling.data.nextRetryAt));
      log('fugle_60m_fallback_used', symbol, 'FUGLE_COOLDOWN'); return null;
    }
    const result = await requestFugle60m({key, symbol, market, reserve,maxAttempts:options.maxAttempts,historyDays:options.historyDays});
    if (result.ok) {
      try {
        assertIntradayPublication(result.snapshot, trustedOld);
        await writeSnapshot('intraday60:' + symbol, result.snapshot, result.snapshot.dataDate);
        // Safe runtime acceptance evidence: public candles and existing MA math
        // only. Never include the request, runtime environment or credential.
        const bars = result.snapshot.bars, ma60 = hourlyIndicators(bars).ma.MA60.at(-1);
        console.info('fugle_60m_success', {symbol, httpStatus: 200, count: bars.length,
          dataDate: result.snapshot.dataDate, source: 'fugle', cachePublished: true,
          ma60, ma60Valid: typeof ma60 === 'number' && Number.isFinite(ma60),
          firstTimestamp: bars[0].startTime, lastTimestamp: bars.at(-1)?.startTime});
        return result.snapshot;
      } catch {
        // A newer trusted fallback must not be overwritten by historical Fugle data.
        log('fugle_60m_schema_invalid', symbol, 'FUGLE_PUBLICATION_REJECTED');
        options.onFailure?.(failure('FUGLE_PUBLICATION_REJECTED',200));
        await writeSnapshot('intraday:fugle:retry:' + symbol,
          {nextRetryAt: new Date(Date.now() + FUGLE_60M.intradayCacheMs).toISOString()}, null);
      }
    } else {
      log(result.event, symbol, result.reason);
      const state={...result.retry,...failure(result.reason,result.retry.httpStatus,result.retry.nextRetryAt)};
      options.onFailure?.(state);
      const global = result.event === 'fugle_60m_auth_error' || result.event === 'fugle_60m_rate_limited' || result.event === 'fugle_60m_timeout';
      await writeSnapshot(global ? providerKey : 'intraday:fugle:retry:' + symbol, state, null);
    }
    log('fugle_60m_fallback_used', symbol);
    return null;
  })().catch(() => {options.onFailure?.(failure('FUGLE_CACHE_OR_SOURCE_FAILURE'));log('fugle_60m_fallback_used', symbol, 'FUGLE_CACHE_OR_SOURCE_FAILURE'); return null;})
    .finally(() => pending.delete(symbol));
  pending.set(symbol, task);
  return task;
}
