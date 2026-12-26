import {SOURCE_PAGES_REVISION} from '../lib/source-pages-build';
import {marketEdgeCache,withMarketEdgeAdmission} from '../lib/market-edge-cache';
import {tdccSymbolFromUrl} from '../lib/tdcc-holdings';
import {secureResponse} from './response-policy';

const snapshots = new Set([
  '/api/today-dashboard','/api/today-market-summary','/api/market-flow','/api/market-heatmap',
  '/api/youtube-analysis','/api/search','/api/stock','/api/stock-news','/api/institutional',
  '/api/intraday','/api/quote','/api/stock-summary','/api/peer-pe','/api/etf-flow',
  '/api/star-map','/api/institutional-anomaly','/api/tdcc','/api/tdcc-summary',
]);

const publicParams = new Set([
  'adjusted','anchor','before','contract','cursor','dataset','date','dates','etf','extend',
  'financialMarket','generation','history','id','kind','lean','market','meta','mode','months',
  'period','published','q','recordHistory','resonance','revenueHistory','roots','screen','secondary',
  'symbol','timeframe','view','window','interval','range','limit','periods','days','query',
]);

function publicRead(request: Request, url: URL) {
  if (request.method !== 'GET' || !snapshots.has(url.pathname) || url.search.length > 512) return false;
  for (const name of request.headers.keys()) {
    if (['authorization','cookie','range','proxy-authorization','cf-access-jwt-assertion'].includes(name)
      || name.startsWith('x-market-reader-')) return false;
  }
  const screen=url.searchParams.get('screen');
  if (url.pathname === '/api/today-dashboard' && (screen==='ma-cross-market'||screen==='hot-history-market')) {
    return url.search === '?screen='+screen;
  }
  if (url.pathname === '/api/tdcc-summary') return !url.search;
  if (url.pathname === '/api/tdcc') return tdccSymbolFromUrl(url) !== null;
  const seen = new Set<string>();
  for (const [key,value] of url.searchParams) {
    if (seen.has(key)) return false;
    seen.add(key);
    if (key === 'protocol' && url.pathname === '/api/market-heatmap' && value === 'heatmap-v26') continue;
    if (!publicParams.has(key)) return false;
  }
  return true;
}

function diagnostic(response: Response, status: 'HIT'|'MISS'|'BYPASS') {
  response.headers.set('X-Edge-Cache', status);
  return response;
}

// A Worker stream belongs to its originating HTTP request. Only share the
// completion of a public fill. Waiters open their own stream from Cache API.
const fills = new Map<string, Promise<void>>();

/** Only admitted, anonymous Source GETs can access this cache. */
export async function readSnapshot(request: Request, url: URL, ctx: {waitUntil(p: Promise<unknown>): void}, read: () => Promise<Response>) {
  const eligible = publicRead(request,url);
  const schedule = typeof ctx?.waitUntil === 'function' ? (p: Promise<unknown>) => ctx.waitUntil(p) : undefined;
  return withMarketEdgeAdmission(eligible, schedule, async () => {
    if (!eligible) return diagnostic(secureResponse(request,await read()),'BYPASS');
    const seconds = ['/api/tdcc','/api/tdcc-summary'].includes(url.pathname) ? 3600 : url.pathname === '/api/search' && !url.search ? 300 : 60;
    const cache = schedule ? marketEdgeCache() : undefined;
    // Cache API uses the GET key with no client headers. Keep the route and
    // query intact so a symbol, date or generation can never match another.
    const key = new Request(url.origin+'/__public-snapshot-v2/'+SOURCE_PAGES_REVISION+url.pathname+url.search);
    if (!cache || !schedule) return diagnostic(secureResponse(request,await read(),seconds),'BYPASS');
    const lookup = () => cache.match(key).catch(()=>undefined);
    const hit = await lookup();
    if (hit) return diagnostic(secureResponse(request,hit,seconds),'HIT');
    const pending = fills.get(key.url);
    if (pending) {
      await pending;
      const warmed = await lookup();
      if (warmed) return diagnostic(secureResponse(request,warmed,seconds),'HIT');
    }
    const reading = read().then(response=>secureResponse(request,response,seconds));
    const fill = reading.then(result=>{
      if (!result.headers.get('Cache-Control')?.startsWith('public,')) return;
      const copy = result.clone();
      copy.headers.delete('X-Edge-Cache');
      copy.headers.set('Cache-Control','public, max-age='+seconds);
      return cache.put(key,copy);
    }).catch(()=>{}).finally(()=>{
      if (fills.get(key.url)===fill) fills.delete(key.url);
    });
    fills.set(key.url,fill);
    const result = await reading;
    if (!result.headers.get('Cache-Control')?.startsWith('public,')) return diagnostic(result,'BYPASS');
    schedule(fill);
    return diagnostic(result,'MISS');
  });
}
