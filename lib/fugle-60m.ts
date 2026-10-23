import {assertIntradayPublication, INTRADAY_ZONE, type HourBar} from './intraday-candles';
import {intradayRetry} from './intraday-source-policy';

/** REST candles only. No SDK, quotes, indicators, adjusted prices or aggregation. */
export const FUGLE_60M = {
  endpoint: 'https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/',
  minimumCompletedBars: 60,
  historyDays: 45,
  timeoutMs: 3000,
  retryDelayMs: 1250,
  intradayCacheMs: 10 * 60_000,
  closedCacheMs: 60 * 60_000,
  requestsPerMinute: 40, // Local per-isolate budget; does not prove plan entitlement.
} as const;

export type FugleEvent = 'fugle_60m_success' | 'fugle_60m_empty' |
  'fugle_60m_rate_limited' | 'fugle_60m_auth_error' | 'fugle_60m_timeout' |
  'fugle_60m_schema_invalid' | 'fugle_60m_fallback_used';
type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('FUGLE_SCHEMA_INVALID');
  return value as RecordValue;
};
const number = (value: unknown) => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value))) throw Error('FUGLE_NUMBER_INVALID');
  const result = Number(value);
  if (!Number.isFinite(result)) throw Error('FUGLE_NUMBER_INVALID');
  return result;
};
const taipei = (time: number) => new Date(time + 8 * 3600_000);

/** v1 candles are start-stamped. Reject unknown alignment instead of shifting it.
 * Whole-lot stock/ETF minute volume is in lots; canonical HourBar volume is shares.
 * One provider candle is one input, NOT twelve invented five-minute observations.
 */
export function normalizeFugleCandles(payload: unknown, symbol: string, market: string, now = new Date(), interval:15|60=60) {
  const p = object(payload), exchange = market === '上市' ? 'TWSE' : market === '上櫃' ? 'TPEX' : '';
  if (!/^\d{4,6}$/.test(symbol) || !exchange || p.symbol !== symbol ||
      String(p.exchange).toUpperCase() !== exchange || p.timeframe !== String(interval) ||
      (p.type !== undefined && p.type !== 'EQUITY') ||
      (p.market !== undefined && p.market !== (market === '上市' ? 'TSE' : 'OTC'))) throw Error('FUGLE_IDENTITY_INVALID');
  if (!Array.isArray(p.data) || !p.data.length) throw Error('FUGLE_EMPTY');
  if (p.data.length > 1000) throw Error('FUGLE_RESPONSE_TOO_LARGE');
  const seen = new Set<number>();
  const bars: HourBar[] = p.data.map((value): HourBar => {
    const row = object(value);
    if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(row.date)) throw Error('FUGLE_TIMESTAMP_INVALID');
    if (new Date(row.date.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== row.date.slice(0, 10)) throw Error('FUGLE_TIMESTAMP_INVALID');
    const time = Date.parse(row.date);
    if (!Number.isFinite(time) || seen.has(time)) throw Error('FUGLE_TIMESTAMP_INVALID');
    seen.add(time);
    const local = taipei(time), minute = local.getUTCHours() * 60 + local.getUTCMinutes();
    if ([0, 6].includes(local.getUTCDay()) || local.getUTCSeconds() || local.getUTCMilliseconds() ||
        minute < 540 || minute > 810 || (minute !== 810 && (minute - 540) % interval)) throw Object.assign(Error('FUGLE_SESSION_ALIGNMENT_INVALID'),{validationDetails:{timestamp:row.date,localMinute:minute,interval}});
    const startTime = new Date(time).toISOString(), tradeDate = local.toISOString().slice(0, 10);
    const endTime = new Date(time + Math.min(interval, 810 - minute) * 60_000).toISOString();
    // Historical endpoint publishes completed bars; never infer a live partial bar.
    if (Date.parse(endTime) > now.getTime()) throw Error('FUGLE_HISTORICAL_BAR_INCOMPLETE');
    const volume = number(row.volume) * 1000;
    if (!Number.isSafeInteger(volume) || volume < 0) throw Error('FUGLE_VOLUME_INVALID');
    return {date: startTime, startTime, endTime, tradeDate, timezone: INTRADAY_ZONE,
      symbol, source: 'fugle', open: number(row.open), high: number(row.high),
      low: number(row.low), close: number(row.close), volume,
      ...(minute===810?{sessionKind:'closing-auction' as const}:{}), provisional: false, completeness: 'complete', inputCount: 1, expectedCount: 1};
  }).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const snapshot = {symbol, market, source: 'fugle', timezone: INTRADAY_ZONE,
    intervalMinutes: interval, bars, fetchedAt: now.toISOString(), dataDate: bars.at(-1)!.tradeDate,
    providerMetadata: {endpoint: 'historical/candles', timeframe: String(interval),
      timestampConvention: 'start', inputVolumeUnit: 'lots', volumeUnit: 'shares'},
    validation: {valid: true, complete: true}};
  assertIntradayPublication(snapshot, undefined, now);
  if (bars.length < (interval===15?1:FUGLE_60M.minimumCompletedBars)) throw Error('FUGLE_INSUFFICIENT_DATA');
  return snapshot;
}
export function normalizeFugle60m(payload:unknown,symbol:string,market:string,now=new Date()){return normalizeFugleCandles(payload,symbol,market,now,60);}
export type Fugle60mSnapshot = ReturnType<typeof normalizeFugleCandles>;

export function fugleCacheFresh(snapshot: unknown, now = Date.now()) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const value = snapshot as Fugle60mSnapshot;
  if (value.source !== 'fugle' || !Number.isFinite(Date.parse(value.fetchedAt)) ||
      !Array.isArray(value.bars) || value.bars.length < (value.intervalMinutes===15?1:FUGLE_60M.minimumCompletedBars)) return false;
  const fetched = Date.parse(value.fetchedAt), local = taipei(now), date = local.toISOString().slice(0, 10);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const businessDay = ![0, 6].includes(local.getUTCDay());
  const ttl = businessDay && minute >= 540 && minute < 990 ? FUGLE_60M.intradayCacheMs : FUGLE_60M.closedCacheMs;
  // The historical dataset is updated by 16:30; a pre-publication cache cannot
  // carry through that boundary, even if its usual TTL has not elapsed.
  const publication = Date.parse(date + 'T16:30:00+08:00');
  return fetched <= now && now - fetched < ttl && !(businessDay && fetched < publication && now >= publication);
}

type Failure = {ok: false; event: FugleEvent; reason: string; validationDetails?:{timestamp:string;localMinute:number;interval:number}; retry: ReturnType<typeof intradayRetry>};
type Result = {ok: true; snapshot: Fugle60mSnapshot} | Failure;
type RequestOptions = {key: string; symbol: string; market: string; now?: Date;
  fetcher?: typeof fetch; sleep?: (ms: number) => Promise<void>; reserve?: () => boolean;
  maxAttempts?: 1 | 2; historyDays?: number; interval?:15|60};

/** Server caller supplies the runtime secret. Never import this request path in a client. */
export async function requestFugleCandles(options: RequestOptions): Promise<Result> {
  const {key, symbol, market, now = new Date(), fetcher = fetch,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), reserve = () => true} = options;
  const fail = (event: FugleEvent, reason: string, status: number | null = null, after: string | null = null): Failure =>
    ({ok: false, event, reason, retry: {...intradayRetry(status, after, now.getTime()), source: 'fugle',
      ...(reason==='FUGLE_NOT_CONFIGURED'?{status:'configuration_missing'}:reason==='FUGLE_NETWORK_ERROR'?{status:'source_network_error'}:{})}});
  if (!key.trim()) return fail('fugle_60m_auth_error', 'FUGLE_NOT_CONFIGURED'); // No HTTP request occurred.
  const interval=options.interval??60;if(interval!==15&&interval!==60)return fail('fugle_60m_schema_invalid','FUGLE_REQUEST_OPTIONS_INVALID');
  const days = options.historyDays ?? FUGLE_60M.historyDays, attempts = options.maxAttempts ?? 2;
  if (!Number.isInteger(days) || days < 1 || days > FUGLE_60M.historyDays || ![1,2].includes(attempts))
    return fail('fugle_60m_schema_invalid', 'FUGLE_REQUEST_OPTIONS_INVALID');
  const to = taipei(now.getTime()).toISOString().slice(0, 10);
  const from = taipei(now.getTime() - days * 86400_000).toISOString().slice(0, 10);
  const url = new URL(FUGLE_60M.endpoint + encodeURIComponent(symbol));
  url.search = new URLSearchParams({from, to, timeframe: String(interval), fields: 'open,high,low,close,volume', sort: 'asc'}).toString();
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (!reserve()) return fail('fugle_60m_rate_limited', 'FUGLE_LOCAL_RATE_BUDGET', 429);
    try {
      const response = await fetcher(url, {headers: {'X-API-KEY': key, Accept: 'application/json'},
        // workerd rejects 'error' before any HTTP request. Never follow a
        // redirect with the API key; existing !response.ok rejects all 3xx.
        redirect: 'manual', signal: AbortSignal.timeout(FUGLE_60M.timeoutMs)});
      if (response.status === 401 || response.status === 403) return fail('fugle_60m_auth_error', 'FUGLE_AUTH_ERROR', response.status);
      if (response.status === 429) return fail('fugle_60m_rate_limited', 'FUGLE_RATE_LIMITED', 429, response.headers.get('retry-after'));
      if (response.status === 404) return fail('fugle_60m_empty', 'FUGLE_EMPTY', 404);
      if (response.status >= 500) {
        if (attempt + 1 < attempts) {await response.body?.cancel(); await sleep(FUGLE_60M.retryDelayMs); continue;}
        return fail('fugle_60m_fallback_used', 'FUGLE_SOURCE_UNAVAILABLE', response.status);
      }
      if (!response.ok) return fail('fugle_60m_schema_invalid', 'FUGLE_HTTP_ERROR', response.status);
      try {
        const snapshot = normalizeFugleCandles(await response.json(), symbol, market, now,interval);
        if (snapshot.bars.some(b=>b.tradeDate < from || b.tradeDate > to)) throw Error('FUGLE_DATE_RANGE_INVALID');
        return {ok: true, snapshot};
      }
      catch (error) {
        if (error instanceof Error && /^(AbortError|TimeoutError)$/.test(error.name)) throw error;
        const reason = error instanceof Error && /^FUGLE_/.test(error.message) ? error.message : 'FUGLE_SCHEMA_INVALID';
        const failure=fail(reason === 'FUGLE_EMPTY' ? 'fugle_60m_empty' : 'fugle_60m_schema_invalid', reason, 200);
        const details=(error as any)?.validationDetails;if(details&&/^\d{4}-\d{2}-\d{2}T/.test(details.timestamp)&&Number.isInteger(details.localMinute))failure.validationDetails=details;return failure;
      }
    } catch (error) {
      // Never log a fetch exception or headers: providers may echo credentials.
      if (attempt + 1 < attempts) {await sleep(FUGLE_60M.retryDelayMs); continue;}
      const timeout = error instanceof Error && /^(AbortError|TimeoutError)$/.test(error.name);
      return fail(timeout ? 'fugle_60m_timeout' : 'fugle_60m_fallback_used',
        timeout ? 'FUGLE_REQUEST_TIMEOUT' : 'FUGLE_NETWORK_ERROR');
    }
  }
  return fail('fugle_60m_timeout', 'FUGLE_REQUEST_FAILED');
}

export function requestFugle60m(options:RequestOptions){return requestFugleCandles({...options,interval:60});}
