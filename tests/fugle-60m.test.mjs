import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {loadTS} from './load-ts.mjs';
import {loadRuntime, runtime} from './v2-runtime.mjs';

const f = await loadTS('lib/fugle-60m.ts');
const canonical = await loadTS('lib/intraday-candles.ts');
const analysis = await loadTS('lib/cdp-resonance.ts');
const now = new Date('2026-10-16T09:00:00Z');
// Explicit local layout/contract fixtures. These are NOT observed Fugle prices,
// a trading calendar, or evidence that the production API/key is usable.
function payload(symbol = '2330', market = '上市', price = 100) {
  const data = [];
  for (let day = 0; day < 43; day++) {
    const date = new Date(Date.parse('2026-09-01T00:00:00Z') + day * 86400_000);
    if ([0, 6].includes(date.getUTCDay())) continue;
    for (let hour = 9; hour < 14; hour++) data.push({
      date: `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00:00.000+08:00`,
      open: String(price), high: price + .1, low: price - .1, close: price, volume: '12',
    });
  }
  return {symbol, exchange: market === '上市' ? 'TWSE' : 'TPEx', market: market === '上市' ? 'TSE' : 'OTC',
    type: 'EQUITY', timeframe: '60', sort: 'desc', data: data.reverse()};
}
const normalize = p => f.normalizeFugle60m(p, '2330', '上市', now);

for (const [symbol, market, price] of [['2330', '上市', 100], ['2454', '上市', 100],
  ['2317', '上市', 100], ['0050', '上市', 100], ['2409', '上市', 9.85],
  ['2327', '上市', 100], ['6488', '上櫃', 100]]) {
  test(`contract fixture ${symbol}: symbol/market, sorted OHLCV, unchanged MA20/MA60 and F1 consumer`, () => {
    const s = f.normalizeFugle60m(payload(symbol, market, price), symbol, market, now);
    assert.equal(s.source, 'fugle');
    assert.equal(s.symbol, symbol);
    assert.equal(s.market, market);
    assert.ok(s.bars.length >= 60);
    assert.equal(s.bars[0].close, price);
    assert.equal(s.bars[0].volume, 12000);
    assert.ok(s.bars.every((b, i) => !i || b.startTime > s.bars[i - 1].startTime));
    const m = analysis.hourlyIndicators(s.bars);
    assert.ok(Math.abs(m.ma.MA20.at(-1) - price) < 1e-9);
    assert.ok(Math.abs(m.ma.MA60.at(-1) - price) < 1e-9);
    const ref = {symbol, sourceTradeDate: '2026-10-12', applicableTradeDate: '2026-10-13',
      ohlc: {high: price + 1, low: price - 1, close: price},
      levels: {AL: price - 2, NL: price - 1, CDP: price, NH: price + 1, AH: price + 2},
      calculationVersion: 'existing-cdp-hl2c-v1'};
    const result = analysis.buildCdpResonance(ref, s, now);
    assert.notEqual(result.status, 'unavailable');
    assert.ok(result.availableMa.includes('MA60'));
  });
}
test('09:00 start, no midday break, real short 13:00–13:30 bar; no invented inputs', () => {
  const s = normalize(payload());
  assert.equal(s.bars[0].startTime, '2026-09-01T01:00:00.000Z');
  assert.equal(s.bars[3].startTime, '2026-09-01T04:00:00.000Z');
  assert.equal(s.bars[4].endTime, '2026-09-01T05:30:00.000Z');
  assert.equal(s.bars[4].inputCount, 1);
  assert.equal(s.bars[4].expectedCount, 1);
});
test('absent timestamps and zero-volume observations remain truthful, without filling', () => {
  const p = payload(); p.data.splice(10, 1); p.data[0].volume = 0;
  const s = normalize(p);
  assert.equal(s.bars.length, p.data.length);
  assert.equal(s.bars.at(-1).volume, 0);
});
for (const [label, mutate] of [
  ['wrong symbol', p => p.symbol = '2303'],
  ['wrong market', p => p.exchange = 'TPEx'],
  ['unsupported instrument/volume unit', p => p.type = 'INDEX'],
  ['wrong timeframe', p => p.timeframe = 'D'],
  ['empty', p => p.data = []],
  ['insufficient (<60)', p => p.data = p.data.slice(0, 59)],
  ['duplicate instant across offsets', p => p.data.push({...p.data[0], date: new Date(p.data[0].date).toISOString()})],
  ['no timezone', p => p.data[0].date = '2026-10-13T13:00:00'],
  ['invalid calendar date', p => p.data[0].date = '2026-02-31T09:00:00+08:00'],
  ['closing timestamp not a canonical start', p => p.data[0].date = '2026-10-13T13:30:00+08:00'],
  ['after hours', p => p.data[0].date = '2026-10-13T14:00:00+08:00'],
  ['weekend', p => p.data[0].date = '2026-10-11T09:00:00+08:00'],
  ['future/incomplete historical bar', p => p.data[0].date = '2026-10-19T09:00:00+08:00'],
  ['non-finite OHLC', p => p.data[0].open = Infinity],
  ['null number', p => p.data[0].volume = null],
  ['high below close', p => p.data[0].high = 90],
  ['low above open', p => p.data[0].low = 110],
  ['negative volume', p => p.data[0].volume = -1],
]) test(`reject ${label}`, () => {const p = payload(); mutate(p); assert.throws(() => normalize(p));});

test('publication gate preserves old Yahoo fine-input proof and requires real direct-candle metadata', () => {
  const s = normalize(payload());
  for (const bad of [{...s, providerMetadata: undefined}, {...s, intervalMinutes: 30},
    {...s, bars: [{...s.bars[0], inputCount: 12, expectedCount: 12}]}]) assert.throws(() => canonical.assertIntradayPublication(bad, undefined, now));
  const old = {...s, source: 'Yahoo fixture', intervalMinutes: 5,
    bars: s.bars.map(b => ({...b, source: 'Yahoo fixture', inputCount: b.startTime.includes('T05:') ? 6 : 12,
      expectedCount: b.startTime.includes('T05:') ? 6 : 12}))};
  assert.doesNotThrow(() => canonical.assertIntradayPublication(old, undefined, now));
  assert.throws(() => canonical.assertIntradayPublication({...old, bars: [{...old.bars[0], expectedCount: 1, inputCount: 1}]}, undefined, now));
  assert.throws(() => canonical.assertIntradayPublication(s, {...s, dataDate: '2026-10-15'}, now), /REGRESSION/);
});
test('10m active cache, 1h closed cache, 16:30 boundary invalidation, future timestamp rejected', () => {
  const s = normalize(payload());
  const cached = fetchedAt => ({...s, fetchedAt});
  assert.equal(f.fugleCacheFresh(cached('2026-10-16T02:00:00Z'), Date.parse('2026-10-16T02:09:00Z')), true);
  assert.equal(f.fugleCacheFresh(cached('2026-10-16T02:00:00Z'), Date.parse('2026-10-16T02:11:00Z')), false);
  assert.equal(f.fugleCacheFresh(cached('2026-10-16T09:00:00Z'), Date.parse('2026-10-16T09:59:00Z')), true);
  assert.equal(f.fugleCacheFresh(cached('2026-10-16T08:29:00Z'), Date.parse('2026-10-16T08:30:01Z')), false);
  assert.equal(f.fugleCacheFresh(cached('2026-10-16T09:00:00Z'), Date.parse('2026-10-16T08:59:00Z')), false);
});
test('request only historical 60m; server header, no adjusted/daily/paid API or query secret', async () => {
  let called = 0;
  const r = await f.requestFugle60m({symbol: '2330', market: '上市', key: 'UNIT-KEY', now,
    fetcher: async (url, init) => {
      called++; assert.equal(url.origin, 'https://api.fugle.tw');
      assert.equal(url.pathname, '/marketdata/v1.0/stock/historical/candles/2330');
      assert.equal(url.searchParams.get('timeframe'), '60');
      assert.equal(url.searchParams.has('adjusted'), false);
      assert.equal(url.href.includes('UNIT-KEY'), false);
      assert.equal(init.headers['X-API-KEY'], 'UNIT-KEY');
      assert.equal(init.redirect, 'manual');
      assert.ok(init.signal instanceof AbortSignal);
      return Response.json(payload());
    }});
  assert.equal(r.ok, true); assert.equal(called, 1);
});
for (const status of [401, 403, 404, 429, 400]) test(`HTTP ${status}: no automatic retry; fallback result`, async () => {
  let calls = 0;
  const r = await f.requestFugle60m({key: 'UNIT-KEY', symbol: '2330', market: '上市', now,
    fetcher: async () => {calls++; return new Response('', {status, headers: {'Retry-After': '1200'}});},
    sleep: async () => assert.fail('must not retry')});
  assert.equal(calls, 1); assert.equal(r.ok, false);
  if (status === 429) assert.equal(r.event, 'fugle_60m_rate_limited');
  if (status === 429) assert.ok(Date.parse(r.retry.nextRetryAt) - now.getTime() >= 1200_000);
  if (status === 401 || status === 403) assert.equal(r.event, 'fugle_60m_auth_error');
});
test('timeout / 5xx have one bounded retry; exhausted failures use fallback', async () => {
  for (const timeout of [false, true]) {
    let calls = 0, sleeps = 0;
    const r = await f.requestFugle60m({key: 'UNIT-KEY', symbol: '2330', market: '上市', now,
      fetcher: async () => {calls++; if (timeout) throw new DOMException('fixture', 'TimeoutError'); return new Response('', {status: 503});},
      sleep: async ms => {sleeps++; assert.equal(ms, f.FUGLE_60M.retryDelayMs);}});
    assert.equal(r.ok, false); assert.equal(calls, 2); assert.equal(sleeps, 1);
    if (timeout) assert.equal(r.event, 'fugle_60m_timeout');
  }
});
test('temporary 5xx can recover on the single retry', async () => {
  let calls = 0;
  const r = await f.requestFugle60m({key: 'UNIT-KEY', symbol: '2330', market: '上市', now,
    fetcher: async () => ++calls === 1 ? new Response('', {status: 503}) : Response.json(payload()), sleep: async () => {}});
  assert.equal(r.ok, true); assert.equal(calls, 2);
});
test('network failures are distinguished from confirmed timeouts without leaking exception text', async () => {
  const r = await f.requestFugle60m({key: 'LOCAL-SECRET', symbol: '2330', market: '上市', now,
    fetcher: async () => {throw new TypeError('fixture may echo LOCAL-SECRET');}, sleep: async () => {}});
  assert.equal(r.ok, false); assert.equal(r.reason, 'FUGLE_NETWORK_ERROR');
  assert.equal(r.event, 'fugle_60m_fallback_used');
  assert.equal(JSON.stringify(r).includes('LOCAL-SECRET'), false);
});
test('empty / invalid JSON / insufficient bars are not retried or accepted', async () => {
  for (const body of [JSON.stringify({...payload(), data: []}), '{invalid', JSON.stringify({...payload(), data: payload().data.slice(0, 59)})]) {
    let calls = 0;
    const r = await f.requestFugle60m({key: 'UNIT-KEY', symbol: '2330', market: '上市', now,
      fetcher: async () => {calls++; return new Response(body);}, sleep: async () => assert.fail()});
    assert.equal(r.ok, false); assert.equal(calls, 1);
  }
});
test('missing key / local quota budget performs zero outbound requests', async () => {
  for (const key of ['', 'UNIT-KEY']) {
    const r = await f.requestFugle60m({key, symbol: '2330', market: '上市', now, reserve: () => false,
      fetcher: async () => assert.fail('no fetch permitted')});
    assert.equal(r.ok, false);
  }
});

async function routeRuntime(vars = {}) {
  const sqlite = runtime(); Object.assign(globalThis.__v2env, {STOCK_LENS_MODE: 'unlocked', FUGLE_API_KEY: 'LOCAL-SECRET', INTRADAY_SOURCE: 'fugle'}, vars);
  const built = await build({entryPoints: ['app/api/intraday/route.ts'], bundle: true, platform: 'node', format: 'esm', write: false,
    plugins: [{name: 'local-runtime', setup(b) {
      b.onResolve({filter: /^cloudflare:workers$/}, () => ({path: 'env', namespace: 'test'}));
      b.onLoad({filter: /.*/, namespace: 'test'}, () => ({contents: 'export const env=globalThis.__v2env; export function waitUntil(p){globalThis.__fugleWait.push(p)}'}));
    }}]});
  globalThis.__fugleWait = [];
  const route = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64') + '#' + crypto.randomUUID());
  const store = await loadRuntime('lib/server-snapshot.ts', true);
  return {route, store, sqlite};
}
function yahoo(symbol = '2330') {
  const timestamp = Array.from({length: 54}, (_, n) => (Date.parse('2026-10-13T09:00:00+08:00') + n * 300000) / 1000);
  const quote = Object.fromEntries(['open', 'high', 'low', 'close', 'volume'].map(k => [k, timestamp.map(() => ({open: 100, high: 101, low: 99, close: 100, volume: 1000})[k])]));
  return {chart: {result: [{meta: {symbol: symbol + '.TW', currency: 'TWD', exchangeTimezoneName: 'Asia/Taipei', dataGranularity: '5m'}, timestamp, indicators: {quote: [quote]}}]}};
}
test('real local D1: Fugle priority despite Yahoo cooldown; dedup; forced refresh respects cache', async () => {
  const {route, store, sqlite} = await routeRuntime(); const original = globalThis.fetch;
  let calls = 0;
  try {
    await store.writeSnapshot('intraday:provider-backoff', {nextRetryAt: new Date(Date.now() + 60000).toISOString()}, null);
    globalThis.fetch = async url => {calls++; assert.match(String(url), /api.fugle.tw/); return Response.json(payload());};
    const responses = await Promise.all(Array.from({length: 3}, () => route.GET(new Request('http://localhost/api/intraday?id=2330'))));
    assert.equal(calls, 1);
    for (const response of responses) {assert.equal(response.status, 200); assert.equal((await response.json()).source, 'fugle');}
    const saved = await store.readSnapshot('intraday60:2330', true);
    assert.equal(saved.data.intervalMinutes, 60); assert.equal(saved.data.bars[0].volume, 12000);
    const cached = await (await route.GET(new Request('http://localhost/api/intraday?id=2330&refresh=1'))).json();
    assert.equal(cached.cacheStatus, 'snapshot'); assert.equal(calls, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM data_snapshots WHERE key='intraday60:2330'").get().n, 1);
  } finally {globalThis.fetch = original; sqlite.close();}
});
for (const status of [401, 429]) test(`real local D1: Fugle HTTP ${status} uses Yahoo fallback and persisted global cooldown`, async () => {
  const {route, store, sqlite} = await routeRuntime(); const original = globalThis.fetch;
  let fugleCalls = 0, yahooCalls = 0;
  try {
    globalThis.fetch = async url => {
      if (String(url).includes('api.fugle.tw')) {fugleCalls++; return new Response('', {status});}
      yahooCalls++; return Response.json(yahoo(String(url).includes('2303') ? '2303' : '2330'));
    };
    const first = await (await route.GET(new Request('http://localhost/api/intraday?id=2330'))).json();
    assert.match(first.source, /Yahoo/); assert.equal(first.bars.length, 5);
    const next = await route.GET(new Request('http://localhost/api/intraday?id=2303'));
    assert.equal(next.status, 200); assert.equal(fugleCalls, 1); assert.equal(yahooCalls, 2);
    assert.ok((await store.readSnapshot('intraday:fugle:provider-backoff', true)).data.nextRetryAt);
  } finally {globalThis.fetch = original; sqlite.close();}
});
test('failure of both sources retains trusted Fugle provenance, marked stale, and no daily substitution', async () => {
  const {route, store, sqlite} = await routeRuntime(); const original = globalThis.fetch;
  try {
    const s = normalize(payload()); s.fetchedAt = '2026-10-13T09:00:00Z';
    await store.writeSnapshot('intraday60:2330', s, s.dataDate);
    globalThis.fetch = async () => new Response('', {status: 429});
    const response = await route.GET(new Request('http://localhost/api/intraday?id=2330&refresh=1'));
    const data = await response.json();
    assert.equal(response.status, 200); assert.equal(data.source, 'fugle');
    assert.equal(data.stale, true); assert.equal(data.refreshFailed, true);
    assert.equal(data.bars.length, s.bars.length);
    assert.equal((await store.readSnapshot('intraday60:2330', true)).data.fetchedAt, s.fetchedAt);
  } finally {globalThis.fetch = original; sqlite.close();}
});
test('Locked server membership check occurs before any Fugle or fallback request', async () => {
  const {route, sqlite} = await routeRuntime({STOCK_LENS_MODE: 'locked'}); const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => assert.fail('must not fetch before authorization');
    assert.equal((await route.GET(new Request('http://localhost/api/intraday?id=2330'))).status, 401);
  } finally {globalThis.fetch = original; sqlite.close();}
});
test('shared UI imports only the canonical gate; secret access remains in server adapter', () => {
  for (const path of ['preview/midnight-f1.tsx', 'components/stock/stock-home.tsx', 'lib/intraday-candles.ts']) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /FUGLE_API_KEY|server-fugle-60m|from ['"].*fugle-60m/);
  }
});

test('missing Fugle credential has no fabricated HTTP 401; network error is not a key/auth failure',async()=>{
 const missing=await f.requestFugle60m({key:'',symbol:'2330',market:'上市',now,fetcher:async()=>assert.fail('must not call provider')});
 assert.equal(missing.ok,false);assert.equal(missing.reason,'FUGLE_NOT_CONFIGURED');assert.equal(missing.retry.httpStatus,null);assert.equal(missing.retry.status,'configuration_missing');
 const failed=await f.requestFugle60m({key:'EXPLICIT TEST ONLY',symbol:'2330',market:'上市',now,fetcher:async()=>{throw new TypeError('simulated network failure');},sleep:async()=>{}});
 assert.equal(failed.ok,false);assert.equal(failed.reason,'FUGLE_NETWORK_ERROR');assert.equal(failed.retry.status,'source_network_error');assert.notEqual(failed.event,'fugle_60m_auth_error');
});
