/** Local/private harness only. No route, env access, credentials, cache or D1. */
import {normalizeFugle60m} from '../../lib/fugle-60m';

const ENDPOINT = 'https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/2330';
const MAX_BYTES = 512 * 1024;
const MAX_ROWS = 1000;
const TIMEOUT_MS = 5000;
const MAX_CALENDAR_DAYS = 31; // Local resource cap, NOT a claimed Fugle entitlement.
type Transport = (url: URL, init: {method: 'GET'; redirect: 'error'; signal: AbortSignal}) => Promise<Response>;
export type Approval = {
  symbol: '2330'; timeframe: '60'; from: string; to: string;
  officialRangeAndPlanChecked: true;
  evidenceUrl: string; // Public official documentation, never a key or query URL.
};
export type DiagnosticResult = {
  httpStatus: number | null;
  errorCode: string;
  rawBarCount: number;
  validBarCount: number;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  ohlcvValidation: 'not_checked' | 'valid' | 'invalid';
  volumeUnitVerified: false;
  ma60Minimum: {required: 60; met: boolean};
};
const empty = (errorCode: string, httpStatus: number | null = null): DiagnosticResult => ({
  httpStatus, errorCode, rawBarCount: 0, validBarCount: 0,
  firstTimestamp: null, lastTimestamp: null, ohlcvValidation: 'not_checked',
  volumeUnitVerified: false, ma60Minimum: {required: 60, met: false},
});
function dateValue(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const n = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === value ? n : NaN;
}
function approved(value: Approval | undefined, now: Date): value is Approval {
  if (!value || value.symbol !== '2330' || value.timeframe !== '60' || value.officialRangeAndPlanChecked !== true) return false;
  const from = dateValue(value.from), to = dateValue(value.to);
  const today = dateValue(new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10));
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to || to > today || (to - from) / 86400_000 + 1 > MAX_CALENDAR_DAYS) return false;
  // Only an operator assertion/reference; this does not verify the plan itself.
  try {
    const url = new URL(value.evidenceUrl);
    return url.protocol === 'https:' && url.hostname === 'developer.fugle.tw' &&
      !url.username && !url.password && !url.search && !url.hash && url.pathname.startsWith('/docs/');
  } catch {return false;}
}
const numeric = (v: unknown): number => typeof v === 'number' ? v :
  typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN;

function inspect(payload: any, approval: Approval, now: Date): DiagnosticResult {
  const result = empty('FUGLE_RESPONSE_INVALID', 200);
  if (!Array.isArray(payload?.data)) return result;
  result.rawBarCount = payload.data.length;
  if (!payload.data.length) {result.errorCode = 'FUGLE_EMPTY'; return result;}
  if (payload.data.length > MAX_ROWS || payload.symbol !== '2330' || payload.timeframe !== '60' ||
      String(payload.exchange).toUpperCase() !== 'TWSE' ||
      (payload.type !== undefined && payload.type !== 'EQUITY') ||
      (payload.market !== undefined && payload.market !== 'TSE')) return result;
  const seen = new Set<number>(), times: number[] = [];
  for (const row of payload.data) {
    if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(row.date)) continue;
    const time = Date.parse(row.date);
    if (!Number.isFinite(time) || !Number.isFinite(dateValue(row.date.slice(0, 10))) || seen.has(time)) continue;
    seen.add(time);
    const local = new Date(time + 8 * 3600_000), day = local.toISOString().slice(0, 10);
    const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
    if (day < approval.from || day > approval.to || [0, 6].includes(local.getUTCDay()) ||
        local.getUTCSeconds() || local.getUTCMilliseconds() || minute < 540 || minute > 780 || (minute - 540) % 60 ||
        time + Math.min(60, 810 - minute) * 60_000 > now.getTime()) continue;
    const [o, h, l, c, v] = [row.open, row.high, row.low, row.close, row.volume].map(numeric);
    if (![o, h, l, c, v].every(Number.isFinite) || o <= 0 || c <= 0 || l <= 0 ||
        h < Math.max(o, c, l) || l > Math.min(o, c, h) || v < 0) continue;
    times.push(time);
  }
  times.sort((a, b) => a - b);
  result.validBarCount = times.length;
  result.firstTimestamp = times.length ? new Date(times[0]).toISOString() : null;
  result.lastTimestamp = times.length ? new Date(times.at(-1)!).toISOString() : null;
  result.ohlcvValidation = times.length === payload.data.length ? 'valid' : 'invalid';
  result.ma60Minimum.met = times.length >= 60;
  if (result.ohlcvValidation !== 'valid') return result;
  if (!result.ma60Minimum.met) {result.errorCode = 'INSUFFICIENT_60M_HISTORY'; return result;}
  // Reuse the existing full adapter gate, but never publish its assumed unit conversion.
  try {normalizeFugle60m(payload, '2330', '上市', now);}
  catch {result.errorCode = 'FUGLE_ADAPTER_VALIDATION_FAILED'; return result;}
  result.errorCode = 'FUGLE_RESPONSE_VALID_UNITS_UNVERIFIED';
  return result;
}

async function readBounded(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!/application\/(?:[\w.-]+\+)?json\b/i.test(response.headers.get('content-type') || '')) throw Error('invalid');
  const length = response.headers.get('content-length');
  if (length && Number(length) > MAX_BYTES) throw Error('large');
  const reader = response.body?.getReader();
  if (!reader) throw Error('empty');
  const stop = () => {void reader.cancel().catch(() => {});};
  signal.addEventListener('abort', stop, {once: true});
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (signal.aborted) throw Error('timeout');
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw Error('large');
      chunks.push(value);
    }
  } catch (e) {void reader.cancel().catch(() => {}); throw e;}
  finally {signal.removeEventListener('abort', stop);}
  const bytes = new Uint8Array(size);
  let cursor = 0;
  for (const chunk of chunks) {bytes.set(chunk, cursor); cursor += chunk.byteLength;}
  return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
}

/**
 * A fresh instance can spend at most one HTTP capability. Default has no transport.
 * A future separately authorized PRIVATE harness must attach auth internally;
 * this module never receives or retrieves the key. Do not mount in a Site route.
 */
export function createFugleOnceDiagnostic(transport?: Transport) {
  let consumed = false;
  return async (approval?: Approval, now = new Date()): Promise<DiagnosticResult> => {
    if (consumed) return empty('DIAGNOSTIC_ALREADY_USED');
    if (!Number.isFinite(now.getTime()) || !approved(approval, now)) return empty('OFFICIAL_RANGE_AND_PLAN_UNVERIFIED');
    if (!transport) return empty('PRIVATE_AUTHENTICATED_TRANSPORT_MISSING');
    consumed = true; // Before the first await: concurrent callers cannot duplicate GET.
    const url = new URL(ENDPOINT);
    url.search = new URLSearchParams({from: approval.from, to: approval.to,
      timeframe: '60', fields: 'open,high,low,close,volume', sort: 'asc'}).toString();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined, httpStatus: number | null = null;
    let response: Response | undefined;
    const timeout = new Promise<DiagnosticResult>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        void response?.body?.cancel().catch(() => {});
        resolve(empty('FUGLE_TIMEOUT', httpStatus));
      }, TIMEOUT_MS);
    });
    const work = (async (): Promise<DiagnosticResult> => {
      try {
        response = await transport(url, {method: 'GET', redirect: 'error', signal: controller.signal});
        if (controller.signal.aborted) {void response.body?.cancel().catch(() => {}); return empty('FUGLE_TIMEOUT');}
        httpStatus = response.status;
        if (response.status !== 200) {
          void response.body?.cancel().catch(() => {});
          return empty(response.status === 401 || response.status === 403 ? 'FUGLE_AUTH_OR_ENTITLEMENT_REJECTED' :
            response.status === 429 ? 'FUGLE_RATE_LIMITED' : 'FUGLE_HTTP_ERROR', response.status);
        }
        try {return inspect(await readBounded(response, controller.signal), approval, now);}
        catch {return empty(controller.signal.aborted ? 'FUGLE_TIMEOUT' : 'FUGLE_RESPONSE_INVALID', httpStatus);}
      } catch {return empty(controller.signal.aborted ? 'FUGLE_TIMEOUT' : 'FUGLE_NETWORK_ERROR', httpStatus);}
    })();
    try {return await Promise.race([work, timeout]);}
    finally {clearTimeout(timer);}
  };
}
