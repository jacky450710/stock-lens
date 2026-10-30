/** Isolated HTTP comparison only. No runtime flags, credentials, routes or provider changes. */
export type TpexHeaderStrategy = 'legacy' | 'browser-compatible';
export const TPEX_EXPERIMENT_USER_AGENT = 'Mozilla/5.0 (compatible; StockLensV2/2.0; server-side HTTP experiment)';
const paths = new Set([
  '/openapi/v1/tpex_mainboard_quotes',
  '/openapi/v1/tpex_mainboard_daily_close_quotes',
  '/openapi/v1/tpex_3insti_daily_trading',
  '/www/zh-tw/afterTrading/tradingStock',
  '/www/zh-tw/insti/dailyTrade',
]);

/** Explicit dependency injection for isolated comparisons. Nothing enables this from a URL or env. */
export function createTpexHeaderFetch(
  upstream: typeof fetch,
  options: { enabled?: boolean; strategy?: TpexHeaderStrategy } = {},
): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (options.enabled !== true || options.strategy !== 'browser-compatible' ||
        url.origin !== 'https://www.tpex.org.tw' || url.username || url.password || !paths.has(url.pathname)) {
      return upstream(input, init);
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('User-Agent', TPEX_EXPERIMENT_USER_AGENT);
    headers.set('Accept', 'application/json, text/plain;q=0.9, */*;q=0.5');
    headers.set('Accept-Language', 'zh-TW,zh;q=0.9,en;q=0.8');
    // No Referer/Origin/Sec-Fetch identity is invented. Existing caller headers remain intact.
    return upstream(input, { ...init, headers });
  };
}
