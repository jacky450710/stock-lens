import {readClassifiedFlow} from '@/lib/classified-flow-cache';
import { memberToken, supabaseFailure } from "@/lib/supabase-server";
import {
  CLASSIFICATION_VERSION,
  classifyStock,
  themeEvidence,
} from "@/lib/market-themes";
import { marketSourceProxy } from "@/lib/market-source-proxy";
import { parseTpex, parseTwseT86 } from "@/lib/institutional";
import { readSnapshot, writeSnapshot } from "@/lib/server-snapshot";
import { buildSectorSnapshots } from "@/lib/sector-snapshot";
import { MARKET_RECORD_VERSION } from "@/lib/canonical-market";
import { parseTpexDaily, parseTpexDatedDaily, parseTpexOfficialCsv, parseTpexOfficialHtml, parseTwseMiIndex } from "@/lib/market-daily";
import { anomalyRowsFromReplay } from "@/lib/institutional-anomaly";
import {readAnomalySummary} from '@/lib/institutional-anomaly-snapshot';
import { latestValidTradingDay } from "@/lib/latest-trading-day";
import { writeStarMap } from "@/lib/star-map-snapshot";
import { latestInstitutionalDay } from "@/lib/institutional-latest";

type FlowRow = {
  id: string;
  name: string;
  industry: string;
  majorIndustry: string;
  fundTheme: string;
  segment: string;
  primarySector: string;
  theme: string;
  subSector: string;
  tags: string[];
  classificationSource: string;
  classificationConfidence: "High" | "Medium" | "Low";
  lastVerified: string;
  market: string;
  business?: string | null;
  themeSource?: string | null;
  foreign: number;
  trust: number;
  dealer: number;
  total: number;
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  previousClose: number | null;
  change: number | null;
  changePct: number | null;
  volume: number | null;
  turnover: number | null;
  foreignStreak: number;
  trustStreak: number;
};
type InvestorDay = { foreign: number; trust: number };
const cache = new Map<string, { at: number; data: any }>();

const n = (v: unknown) => {
  const s = String(v ?? "")
    .replaceAll(",", "")
    .trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : 0;
};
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
async function fetchT86(date: string) {
  let last: unknown;
  for (const host of ["www.twse.com.tw", "wwwc.twse.com.tw"])
    try {
      const j = await json(
        `https://${host}/rwd/zh/fund/T86?response=json&selectType=ALL&date=${date}`,
      );
      if (j?.stat === "OK" && Array.isArray(j.data) && j.data.length) return j;
      last = Error(String(j?.stat || "資料為空"));
    } catch (e) {
      last = e;
    }
  try {
    const j = await marketSourceProxy({ kind: "t86", date });
    if (j?.stat === "OK" && Array.isArray(j.data) && j.data.length) return j;
  } catch (e) {
    last = e;
  }
  throw last || Error("法人資料無回應");
}
async function fetchTwseDaily(date: string) {
  let last: unknown;
  for (const host of ["www.twse.com.tw", "wwwc.twse.com.tw"]) {
    try {
      const payload = await json(
        `https://${host}/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date=${date}`,
      );
      const rows = parseTwseMiIndex(payload, date);
      if (rows.length) return { payload, rows };
      last = Error("TWSE 指定交易日行情為空");
    } catch (error) {
      last = error;
    }
  }
  throw last || Error("TWSE 指定交易日行情無回應");
}
async function fetchTpexPrices(marketDate: string) {
  try {
    const rows = parseTpexDaily(await json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes", 15000));
    if (rows.length > 100 && rows.every(row => row.tradeDate === marketDate)) return rows;
    console.warn("TPEx latest OpenAPI date/count mismatch", marketDate, rows.length, rows.at(0)?.tradeDate);
  } catch (error) {
    console.warn("TPEx latest OpenAPI unavailable", error instanceof Error ? error.message : String(error));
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
      if(!response.ok)throw Error(meta);
      const body=await response.text();
      const rows=output==='htm'?parseTpexOfficialHtml(body):parseTpexOfficialCsv(body);
      const unique=new Set(rows.map(row=>row.symbol)).size;
      const valid=rows.length>100&&unique===rows.length&&rows.every(row=>row.tradeDate===marketDate);
      console.info('TPEx official daily close',output,meta,`requested=${marketDate}, rows=${rows.length}, unique=${unique}, responseDate=${rows.at(0)?.tradeDate||null}, valid=${valid}`);
      if(valid)return rows;
      throw Error(`${meta}, parser rows=${rows.length}, unique=${unique}, responseDate=${rows.at(0)?.tradeDate||null}, body=${body.slice(0,120)}`);
    }catch(error){console.warn('TPEx official daily close unavailable',output,url,error instanceof Error?error.message:String(error));}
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
    console.error("TPEx dated official close quotes unavailable", url, error instanceof Error ? error.message : String(error));
    return [];
  }
}
function taipeiDate(offset = 0) {
  const d = new Date(Date.now() + 8 * 3600000 - offset * 86400000);
  return d.toISOString().slice(0, 10);
}
function offsetDate(compact: string, offset: number) {
  const iso = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`,
    d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}
function investorMap(data: any[][]) {
  return new Map(
    data.map((r) => [
      String(r[0]).trim(),
      { foreign: n(r[4]), trust: n(r[10]) },
    ]),
  );
}
function streak(
  days: Map<string, InvestorDay>[],
  id: string,
  key: keyof InvestorDay,
) {
  const first = days[0]?.get(id)?.[key] || 0,
    sign = Math.sign(first);
  if (!sign) return 0;
  let count = 0;
  for (const day of days) {
    const value = day.get(id)?.[key] || 0;
    if (Math.sign(value) !== sign) break;
    count++;
  }
  return count * sign;
}
export async function refreshMarketFlow(req: Request) {
  try {
    await memberToken(req);
    const params = new URL(req.url).searchParams,
      force = params.get("refresh") === "1",
      background = params.get("background") === "1",
      mode = params.get("mode") === "history" ? "history" : "summary",
      snapshotKey = `market-flow:${mode}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;
    const hit = cache.get(snapshotKey);
    if (!force && !background && hit && Date.now() - hit.at < 300_000)
      return Response.json(
        { ...hit.data, cacheStatus: "memory" },
        {
          headers: {
            "Cache-Control": "public, max-age=30, stale-while-revalidate=300",
          },
        },
      );
    if (!force && !background) {
      const stored = await readClassifiedFlow(mode);
      if (stored?.data?.rows?.length) {
        cache.set(snapshotKey, { at: stored.updatedAt, data: stored.data });
        return Response.json(
          {
            ...stored.data,
            cacheStatus: "snapshot",
            snapshotUpdatedAt: new Date(stored.updatedAt).toISOString(),
          },
          {
            headers: {
              "Cache-Control": "public, max-age=30, stale-while-revalidate=300",
            },
          },
        );
      }
    }
    const latestMarket=await latestValidTradingDay(fetchTwseDaily,(value,requested)=>value.rows.length>100&&value.rows.every((row:any)=>row.tradeDate===requested));
    const requestedDate=taipeiDate(),pending=latestMarket.date<requestedDate&&new Date(Date.now()+8*3600000).getUTCDay()>0&&new Date(Date.now()+8*3600000).getUTCDay()<6;
    // The next trading day may be pending even while the last available
    // session is still receiving official corrections. Rebuild that session
    // from its live payload; never re-label an older snapshot with checkedAt.
    const [latestInstitutional,latestTpexInstitutional]=await Promise.all([latestInstitutionalDay('TWSE',force),latestInstitutionalDay('TPEx',force)]);
    if(!latestInstitutional||!latestTpexInstitutional||latestInstitutional.date!==latestTpexInstitutional.date){
      const previous=await readClassifiedFlow(mode);
      if(previous?.data?.rows?.length)return Response.json({...previous.data,cacheStatus:'official_data_pending',latestOfficialInstitutionalDate:latestInstitutional?.date||null,latestOfficialTpexInstitutionalDate:latestTpexInstitutional?.date||null},{headers:{'Cache-Control':'no-store'}});
      throw Error('兩市場最新完整法人資料尚未同步');
    }
    // Reuse the just-validated official T86 payload. A second request during
    // the same refresh often hits upstream throttling after discovery succeeds.
    const t86:any=latestInstitutional.raw ?? await fetchT86(latestInstitutional.date.replaceAll('-','')),
      sourceDate=String(t86.date||latestInstitutional.date.replaceAll('-','')),
      marketDate=latestMarket.date,
      twDaily=latestMarket.data;
    const [twCompanies, tpexInstRaw, parsedTpexPrices, tpexCompanies] =
      await Promise.all([
        json("https://openapi.twse.com.tw/v1/opendata/t187ap03_L").catch(
          () => [],
        ),
        json(
          "https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading",
        ).catch(() => []),
        fetchTpexPrices(marketDate),
        json("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O").catch(
          () => [],
        ),
      ]);
    const twPm = new Map(twDaily.rows.map((p) => [p.symbol, p]));
    const twCm = new Map(
      (Array.isArray(twCompanies) ? twCompanies : []).map((c: any) => [
        String(c["公司代號"] || "").trim(),
        c,
      ]),
    );
    const tpexPriceDate=parsedTpexPrices.map(p=>p.tradeDate).filter(Boolean).sort().at(-1)||null;
    if(mode==='summary'&&(!tpexPriceDate||tpexPriceDate<marketDate)){
      const previous=await readClassifiedFlow('summary');
      if(previous?.data?.rows?.length)return Response.json({...previous.data,status:'official_data_pending',requestedDate:marketDate,latestOfficialDate:tpexPriceDate,sourceLatestDate:String(latestMarket.data.payload?.date||marketDate),parsedLatestDate:marketDate,tpexSourceLatestDate:tpexPriceDate,checkedAt:new Date().toISOString(),cacheStatus:'official_data_pending'},{headers:{'Cache-Control':'no-store'}});
    }
    const tpexPm = new Map(parsedTpexPrices.map((p) => [p.symbol, p]));
    const tpexCm = new Map(
      (Array.isArray(tpexCompanies) ? tpexCompanies : []).map((c: any) => [
        String(c["公司代號"] || c.SecuritiesCompanyCode || "").trim(),
        c,
      ]),
    );
    const historyRaw =
      mode === "history"
        ? await Promise.all(
            Array.from({ length: 34 }, async (_, i) => {
              const date = offsetDate(sourceDate, i + 1);
              try {
                const j = await fetchT86(date.replaceAll("-", ""));
                return {
                  date: String(j.date || date.replaceAll("-", "")),
                  rows: j.data,
                };
              } catch {
                return null;
              }
            }),
          )
        : [];
    const availableHistory = historyRaw.filter(
      (d): d is { date: string; rows: any[][] } => Boolean(d),
    );
    const rawDays = [
        { date: sourceDate, rows: t86.data },
        ...availableHistory,
      ].slice(0, 22),
      history = rawDays.map((d) => investorMap(d.rows)),
      historyDates = rawDays.map((d) => d.date);
    const twRows: FlowRow[] = parseTwseT86(t86)
      .map((r) => {
        const p: any = twPm.get(r.id),
          c: any = twCm.get(r.id),
          close = p?.close ?? null,
          change = p?.change ?? null,
          x = classifyStock(r.id, c),
          industry =
            x.subSector === "待分類"
              ? "其他／待分類"
              : `${x.theme}／${x.subSector}`;
        return {
          id: r.id,
          name: r.name,
          industry,
          majorIndustry: x.primarySector,
          fundTheme: x.theme,
          segment: x.subSector,
          primarySector: x.primarySector,
          theme: x.theme,
          subSector: x.subSector,
          tags: x.tags,
          classificationSource: x.classificationSource,
          classificationConfidence: x.classificationConfidence,
          lastVerified: x.lastVerified,
          market: "上市",
          business: c?.["主要經營業務"] || null,
          themeSource: themeEvidence[r.id]?.source || null,
          foreign: r.foreign,
          trust: r.trust,
          dealer: r.dealer,
          total: r.total,
          tradeDate: p?.tradeDate || "",
          open: p?.open ?? null,
          high: p?.high ?? null,
          low: p?.low ?? null,
          close,
          previousClose: p?.previousClose ?? null,
          change,
          changePct: p?.changePercent ?? null,
          volume: p?.volume ?? null,
          turnover: p?.turnoverValue ?? null,
          foreignStreak: streak(history, r.id, "foreign"),
          trustStreak: streak(history, r.id, "trust"),
        };
      })
      .filter(
        (r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id) && twCm.has(r.id),
      );
    const tpexNorm = parseTpex(tpexInstRaw).filter(r=>r.date===latestInstitutional.date);
    const completeTpex=tpexNorm.length>=100?tpexNorm:latestTpexInstitutional.rows;
    const tpexRows: FlowRow[] = completeTpex
      .map((r) => {
        const p: any = tpexPm.get(r.id),
          c: any = tpexCm.get(r.id),
          close = p?.close ?? null,
          change = p?.change ?? null,
          x = classifyStock(r.id, c),
          industry =
            x.subSector === "待分類"
              ? "其他／待分類"
              : `${x.theme}／${x.subSector}`;
        return {
          id: r.id,
          name:
            r.name || String(c?.["公司簡稱"] || c?.CompanyAbbreviation || r.id),
          industry,
          majorIndustry: x.primarySector,
          fundTheme: x.theme,
          segment: x.subSector,
          primarySector: x.primarySector,
          theme: x.theme,
          subSector: x.subSector,
          tags: x.tags,
          classificationSource: x.classificationSource,
          classificationConfidence: x.classificationConfidence,
          lastVerified: x.lastVerified,
          market: "上櫃",
          business: c?.["主要經營業務"] || c?.BusinessScope || null,
          themeSource: themeEvidence[r.id]?.source || null,
          foreign: r.foreign,
          trust: r.trust,
          dealer: r.dealer,
          total: r.total,
          tradeDate: p?.tradeDate || "",
          open: p?.open ?? null,
          high: p?.high ?? null,
          low: p?.low ?? null,
          close,
          previousClose: p?.previousClose ?? null,
          change,
          changePct: p?.changePercent ?? null,
          volume: p?.volume ?? null,
          turnover: p?.turnoverValue ?? null,
          foreignStreak: 0,
          trustStreak: 0,
        };
      })
      .filter((r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id));
    const rows = [...twRows, ...tpexRows],
      leaders = [...rows].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    const replay = rawDays
      .slice(0, mode === "history" ? 20 : 1)
      .reverse()
      .map((day) => ({
        date: `${day.date.slice(0, 4)}-${day.date.slice(4, 6)}-${day.date.slice(6, 8)}`,
        rows: parseTwseT86({ ...t86, date: day.date, data: day.rows })
          .map((r) => {
            const c: any = twCm.get(r.id),
              p: any = twPm.get(r.id),
              x = classifyStock(r.id, c),
              industry =
                x.subSector === "待分類"
                  ? "其他／待分類"
                  : `${x.theme}／${x.subSector}`,
              close = p?.close ?? null;
            return {
              id: r.id,
              name: r.name,
              industry,
              majorIndustry: x.primarySector,
              fundTheme: x.theme,
              segment: x.subSector,
              classificationConfidence: x.classificationConfidence,
              foreign: r.foreign,
              trust: r.trust,
              dealer: r.dealer,
              total: r.total,
              close,
              changePct: p?.changePercent ?? null,
              volume: p?.volume ?? null,
              turnover: p?.turnoverValue ?? null,
            };
          })
          .filter(
            (r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id) && twCm.has(r.id),
          ),
      }));
    // Add TPEx to the latest replay frame. Historical TPEx snapshots are not fabricated when the public latest-snapshot API does not provide date-range history.
    if (replay.length && tpexRows.length) {
      const latest = replay.at(-1)!;
      latest.rows = [...latest.rows, ...tpexRows];
    }
    const sectorFrames = mode === "history" ? buildSectorSnapshots(replay) : [];
    const anomalySnapshot=mode==='history'?await readAnomalySummary():null;
    const anomalies = anomalySnapshot?.rows||[];
    const tpexDate =
      completeTpex
        .map((x) => x.date)
        .filter(Boolean)
        .sort()
        .at(-1) || null;
    const data = {
      replay: mode === "history" ? replay.slice(-1) : replay,
      sectorFrames,
      date: marketDate,
      marketDate,
      institutionalDate: latestInstitutional.date,
      checkedAt: new Date().toISOString(),
      status: pending?'official_data_pending':'ready',
      requestedDate,
      latestOfficialDate:marketDate,
      sourceLatestDate:String(latestMarket.data.payload?.date||marketDate),
      parsedLatestDate:marketDate,
      tpexSourceLatestDate:tpexPriceDate,
      tpexDate,
      rows: mode === "history" ? leaders.slice(0, 1) : leaders,
      count: rows.length,
      twseCount: twRows.length,
      tpexCount: tpexRows.length,
      historyDays: history.length,
      historyDates,
      historyComplete:
        mode === "history" &&
        new Set(sectorFrames.map((f) => f.date)).size >= 10,
      anomalies,
      anomalyCoverage: {
        requiredSessions: 20,
        quoteDate: marketDate,
        institutionalDate: anomalySnapshot?.tradeDate || null,
        eligible: anomalies.length,
        twse: anomalies.filter((row:any) => row.market === "上市" && row.anomaly.institutionalAnomalyScore!==null).length,
        tpex: anomalies.filter((row:any) => row.market === "上櫃" && row.anomaly.institutionalAnomalyScore!==null).length,
        unavailableReason:
          mode !== "history"
            ? "請載入歷史法人資料後計算"
            : anomalies.length
              ? null
              : "目前資料不足，無法計算異常分數",
      },
      source:
        "TWSE T86＋TPEx 三大法人 OpenAPI／兩市場每日收盤與公司公開營業項目",
      fetchedAt: new Date().toISOString(),
      rawFetchedAt: new Date().toISOString(),
      cacheVersion: MARKET_RECORD_VERSION,
      marketDebug: ["2344", "7769", "2330", "2408", "2454", "2303"].map(
        (symbol) => {
          const parsed = twPm.get(symbol);
          return {
            symbol,
            market: "上市",
            endpoint: `TWSE MI_INDEX?date=${sourceDate}&type=ALLBUT0999`,
            raw: parsed?.raw || null,
            parsed: parsed || null,
          };
        },
      ),
      cacheStatus: "refreshed",
    };
    cache.set(snapshotKey, { at: Date.now(), data });
    await writeSnapshot(snapshotKey, data, data.date);
    if (mode === "history") await writeStarMap(data);
    return Response.json(data, {
      headers: {
        "Cache-Control": force
          ? "no-store"
          : "public, max-age=30, stale-while-revalidate=300",
      },
    });
  } catch (e) {
    return supabaseFailure(e);
  }
}
export async function GET(req:Request){return refreshMarketFlow(req)}
