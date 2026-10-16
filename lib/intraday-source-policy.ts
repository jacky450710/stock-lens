// Explicit server source selection; Fugle remains opt-in for future acceptance.
export const INTRADAY_SAFE_HOLD = false;
export const INTRADAY_CACHE_MS = 5 * 60_000;
export function intradaySource(value?:string):'yahoo'|'fugle'{return value==='fugle'?'fugle':'yahoo';}
export const INTRADAY_RETRY_CONFIG={rateLimitMs:15*60_000,transientMs:60_000,maximumMs:60*60_000,concurrency:2};
export function intradayRetry(status:number|null,retryAfter:string|null,now=Date.now()){
 const seconds=retryAfter&&/^\d+$/.test(retryAfter)?Number(retryAfter)*1000:null;
 const headerMs=seconds??(retryAfter?Date.parse(retryAfter)-now:NaN);
 const minimum=status===429?INTRADAY_RETRY_CONFIG.rateLimitMs:INTRADAY_RETRY_CONFIG.transientMs;
 const delay=Math.min(INTRADAY_RETRY_CONFIG.maximumMs,Math.max(minimum,Number.isFinite(headerMs)?headerMs:0));
 return {status:status===429?'source_rate_limited':status===null?'source_timeout':'source_unavailable',httpStatus:status,nextRetryAt:new Date(now+delay).toISOString(),lastAttemptAt:new Date(now).toISOString(),source:'Yahoo Finance 5m OHLCV'};
}
