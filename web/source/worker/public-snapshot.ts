import {isNewsScreen} from '../lib/nas-institutional-reader';
import {SOURCE_PAGES_REVISION} from '../lib/source-pages-build';
import {secureResponse} from './response-policy';

const snapshots = new Set([
  '/api/today-dashboard','/api/today-market-summary','/api/market-flow','/api/market-heatmap',
  '/api/youtube-analysis','/api/search','/api/stock','/api/stock-news','/api/institutional',
  '/api/intraday','/api/quote','/api/stock-summary','/api/peer-pe','/api/etf-flow',
  '/api/star-map','/api/institutional-anomaly',
]);

// Unknown parameters (in particular refresh, capability, audit and credentials)
// bypass both edge lookup and publication. New routes must opt in explicitly.
const publicParams = new Set([
  'adjusted','anchor','before','contract','cursor','dataset','date','dates','etf','extend',
  'financialMarket','generation','history','id','kind','lean','market','meta','mode','months',
  'period','published','q','recordHistory','resonance','revenueHistory','roots','screen','secondary',
  'symbol','timeframe','view','window','interval','range','limit','periods','days','query',
]);

function publicRead(request:Request, url:URL) {
  if (request.method!=='GET' || !snapshots.has(url.pathname)) return false;
  for (const name of request.headers.keys()) {
    if (['authorization','cookie','range','proxy-authorization','cf-access-jwt-assertion'].includes(name)
      || name.startsWith('x-market-reader-')) return false;
  }
  for (const key of url.searchParams.keys()) {
    if (!publicParams.has(key)) return false;
  }
  return true;
}

// Called only AFTER Source identity, configuration and readonly admission.
// No request headers enter the key. Preserve the full query (symbol, date,
// generation, cursor, etc.) and isolate cached results across releases.
export async function readSnapshot(request:Request, url:URL, ctx:{waitUntil(p:Promise<unknown>):void}, read:()=>Promise<Response>) {
  if (!publicRead(request,url)) return secureResponse(request,await read());
  const seconds = url.pathname==='/api/search' && !url.search ? 300 : 60;
  // Published R2 streams already have a 60s object cache. Avoid a second tee.
  const stream = url.pathname==='/api/youtube-analysis' ||
    (url.pathname==='/api/today-dashboard' && isNewsScreen(url.searchParams.get('screen')||''));
  const cache = stream || typeof ctx?.waitUntil!=='function' ? undefined : (globalThis.caches as CacheStorage & {default?:Cache}|undefined)?.default;
  const key = url.origin+'/__public-snapshot-v1/'+SOURCE_PAGES_REVISION+url.pathname+url.search;
  if (cache) {
    const hit = await cache.match(key).catch(()=>undefined);
    if (hit) return secureResponse(request,hit,seconds);
  }
  const result = secureResponse(request,await read(),seconds);
  if (cache && result.headers.get('Cache-Control')?.startsWith('public,')) {
    // Workers Cache API has no stale-while-revalidate support. Store for the
    // fresh interval only and expose SWR to downstream shared caches.
    const copy = result.clone();
    copy.headers.set('Cache-Control','public, max-age='+seconds);
    ctx.waitUntil(cache.put(key,copy).catch(()=>{}));
  }
  return result;
}
