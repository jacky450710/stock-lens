import {parseTwseMiIndex} from './market-daily';
import type {ParsedDailyMarket} from './market-daily';
import {marketSourceProxy} from './market-source-proxy';
const sourceHeaders = {
  Accept: "application/json,text/plain,*/*",
  "Accept-Language": "zh-TW,zh;q=0.9",
  "User-Agent": "Mozilla/5.0 (compatible; StockLens/1.0)",
  Referer: "https://www.twse.com.tw/",
};
async function json(url: string, timeout = 18000) {
  const r = await fetch(url, {
    cache: "no-store",
    headers: sourceHeaders,
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw Error(`資料來源回應 ${r.status}`);
  return r.json();
}
export async function fetchTwseDailyClose(date: string) {
  let last: unknown;
  for (const host of ["www.twse.com.tw", "wwwc.twse.com.tw"]) {
    try {
      const payload = await json(
        `https://${host}/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date=${date}`,
      );
      if(String(payload?.date||'').replaceAll('-','') !== date) throw Error(`TWSE response date mismatch: ${payload?.date}`);
      const rows = parseTwseMiIndex(payload, date);
      if (rows.length) return { payload, rows };
      last = Error("TWSE 指定交易日行情為空");
    } catch (error) {
      last = error;
    }
  }
  throw last || Error("TWSE 指定交易日行情無回應");
}

/** Sites Workers acquire TPEx through the existing server runtime, never blocked direct URLs. */
export async function fetchTpexDailyClose(marketDate:string,report:(message:string)=>void=()=>{}):Promise<ParsedDailyMarket[]>{
 try{
  const payload=await marketSourceProxy({kind:'tpex-daily-close',date:marketDate},65000);
  for(const attempt of payload.attempts||[])report('backend: '+attempt);
  if(payload.requestedDate!==marketDate||payload.responseDate!==marketDate||!Array.isArray(payload.rows))throw Error('TPEx backend response date/schema mismatch');
  const rows:ParsedDailyMarket[]=payload.rows;
  if(rows.length<=100||new Set(rows.map(r=>r.symbol)).size!==rows.length||rows.some(r=>r.tradeDate!==marketDate))throw Error('TPEx backend date/completeness mismatch');
  report('backend TPEx responseDate='+payload.responseDate+', rows='+rows.length);
  return rows;
 }catch(error){report('backend TPEx: '+String(error));throw error}
}
