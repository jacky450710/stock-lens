import {parseTpexDaily,parseTpexDatedDaily,parseTpexOfficialCsv,parseTpexOfficialHtml,parseTwseMiIndex} from "./market-daily";
const sourceHeaders = {
  Accept: "application/json,text/plain,*/*",
  "Accept-Language": "zh-TW,zh;q=0.9",
  "User-Agent": "Mozilla/5.0 (compatible; StockLens/1.0)",
  Referer: "https://www.twse.com.tw/",
};
const tpexPriceHeaders = {
  ...sourceHeaders,
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://www.tpex.org.tw/zh-tw/mainboard/trading/info/stock-pricing.html",
};
async function json(url: string, timeout = 18000) {
  const r = await fetch(url, {
    cache: "no-store",
    headers: url.includes('/tpex_mainboard_daily_close_quotes') ? tpexPriceHeaders : sourceHeaders,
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
export async function fetchTpexDailyClose(marketDate: string, report:(message:string)=>void=()=>{}) {
  try {
    const response=await fetch("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",{cache:"no-store",redirect:"manual",headers:tpexPriceHeaders,signal:AbortSignal.timeout(15000)});
    report(`OpenAPI HTTP ${response.status} location=${response.headers.get('location')}`);
    if(!response.ok||response.url.includes('/errors'))throw Error(`OpenAPI HTTP ${response.status}`);
    const rows = parseTpexDaily(await response.json());
    if (rows.length > 100 && rows.every(row => row.tradeDate === marketDate)) return rows;
    report(`OpenAPI invalid rows/date: ${rows.length}/${rows.at(0)?.tradeDate}`);
  } catch (error) {
    report(error instanceof Error ? error.message : String(error));
  }
  // Both exports come from TPEx. The CSV is the resource linked by dataset 11371;
  // it is a different response format, not an independent network origin.
  // Each parser must find 資料日期 in the actual response, never in the request.
  const rocDate=`${Number(marketDate.slice(0,4))-1911}/${marketDate.slice(5,7)}/${marketDate.slice(8,10)}`;
  const reportBase='https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php';
  for(const output of ['htm','data'] as const){
    const url=`${reportBase}?l=zh-tw&o=${output}&d=${encodeURIComponent(rocDate)}&se=EW&s=0,asc,0`;
    try {
      const response=await fetch(url,{cache:'no-store',redirect:'manual',headers:{
        ...tpexPriceHeaders,Accept:output==='htm'?'text/html,*/*':'text/csv,text/plain,*/*',
        Referer:'https://www.tpex.org.tw/zh-tw/mainboard/trading/info/pricing.html',
      },signal:AbortSignal.timeout(15000)});
      const meta=`HTTP ${response.status}, final=${response.url}, type=${response.headers.get('content-type')}, location=${response.headers.get('location')}`;
      report(`${output}: ${meta}`);
      if(!response.ok)throw Error(meta);
      const body=await response.text();
      const rows=output==='htm'?parseTpexOfficialHtml(body):parseTpexOfficialCsv(body);
      const unique=new Set(rows.map(row=>row.symbol)).size;
      const valid=rows.length>100&&unique===rows.length&&rows.every(row=>row.tradeDate===marketDate);
      console.info('TPEx official daily close',output,meta,`requested=${marketDate}, rows=${rows.length}, unique=${unique}, responseDate=${rows.at(0)?.tradeDate||null}, valid=${valid}`);
      if(valid)return rows;
      throw Error(`${meta}, parser rows=${rows.length}, unique=${unique}, responseDate=${rows.at(0)?.tradeDate||null}, body=${body.slice(0,120)}`);
    }catch(error){report(`${output}: ${error instanceof Error?error.message:String(error)}`);}
  }
  const roc = Number(marketDate.slice(0, 4)) - 1911;
  const requested = `${roc}/${marketDate.slice(5, 7)}/${marketDate.slice(8, 10)}`;
  const url = `https://www.tpex.org.tw/web/stock/aftertrading/daily_close_quotes/stk_quote_result.php?l=zh-tw&d=${encodeURIComponent(requested)}&o=json`;
  try {
    const response = await fetch(url, { cache: "no-store", headers: {
      ...tpexPriceHeaders, Accept: "application/json,text/plain,*/*",
      Referer: "https://www.tpex.org.tw/zh-tw/mainboard/trading/info/pricing.html",
    }, signal: AbortSignal.timeout(20000) });
    const body = await response.text();
    if (!response.ok) throw Error(`HTTP ${response.status}, final=${response.url}, type=${response.headers.get("content-type")}, body=${body.slice(0, 160)}`);
    const rows = parseTpexDatedDaily(JSON.parse(body));
    if (rows.length <= 100 || rows.some(row => row.tradeDate !== marketDate) ||
        new Set(rows.map(row => row.symbol)).size !== rows.length)
      throw Error(`日期或完整性未通過：${rows.length} 筆，${rows.at(0)?.tradeDate || "無日期"}`);
    return rows;
  } catch (error) {
    report(`legacy dated: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}
