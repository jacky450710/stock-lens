import { parseTpexDaily } from './market-daily';
import { parseTpex } from './institutional';
import { marketSourceProxy } from './market-source-proxy';

// Server-side official requests: CORS does not apply here. Referer must match
// the exchange, rather than forwarding the TWSE referer to TPEx.
export async function officialJSON(url: string, proxy?: Record<string, string>) {
  const endpoint = new URL(url);
  const errors: string[] = [];
  try {
    const response = await fetch(endpoint.toString(), {
      cache: 'no-store', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'Accept-Language': 'zh-TW,zh;q=0.9',
        'User-Agent': 'Mozilla/5.0 (compatible; StockLens/1.0)', Referer: `${endpoint.origin}/` },
    });
    if (!response.ok) throw Error(`HTTP_${response.status}`);
    return await response.json();
  } catch (error) {
    errors.push(`${endpoint.hostname}${endpoint.pathname}: ${error instanceof Error ? error.message : 'SOURCE_FAILED'}`);
  }
  if (proxy) try { return await marketSourceProxy(proxy, 6000); }
  catch (error) { errors.push(`official proxy: ${error instanceof Error ? error.message : 'PROXY_FAILED'}`); }
  throw Error(errors.join('; '));
}

// Date-specific official reports first, then official latest OpenAPI. Every
// fallback must itself prove the requested date; a fallback URL is not evidence.
export async function officialTpexRows(kind: 'prices' | 'institutional', date: string) {
  const iso = `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`;
  const proxyKind = kind === 'prices' ? 'tpex-prices' : 'tpex-institutional';
  const historical = kind === 'prices' ? 'afterTrading/dailyQuotes' : 'insti/dailyTrade';
  const latest = kind === 'prices' ? 'tpex_mainboard_daily_close_quotes' : 'tpex_3insti_daily_trading';
  const errors: string[] = [];
  for (const [url, params] of [
    [`https://www.tpex.org.tw/www/zh-tw/${historical}?date=${iso.replaceAll('-','/')}&response=json${kind === 'prices' ? '&id=' : '&type=Daily'}`,{kind:proxyKind,date:iso}],
    [`https://www.tpex.org.tw/openapi/v1/${latest}`,{kind:proxyKind}],
  ] as const) {
    try {
      const payload = await officialJSON(url, params);
      const rows: any[] = kind === 'prices' ? parseTpexDaily(payload) : parseTpex(payload);
      if (rows.length > 100 && rows.every(r => (r.tradeDate || r.date) === iso)) return rows;
      throw Error(`TPEx ${kind}: incomplete or actual date differs from ${iso}`);
    } catch (error) { errors.push(error instanceof Error ? error.message : 'TPEX_FAILED'); }
  }
  throw Error(errors.join('; '));
}
