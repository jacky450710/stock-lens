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
import { parseTpexDaily, parseTwseMiIndex } from "@/lib/market-daily";
import { anomalyRowsFromReplay } from "@/lib/institutional-anomaly";
import {readAnomalySummary} from '@/lib/institutional-anomaly-snapshot';
import { marketDayCoverage, taipeiTradingCandidates, marketSnapshotFresh, latestValidTradingDay } from "@/lib/latest-trading-day";
import { officialJSON, officialTpexRows } from "@/lib/official-market-source";
import { writeMarketRanking } from "@/lib/market-ranking-bootstrap";
import { writeStarMap } from "@/lib/star-map-snapshot";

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
async function json(url: string, timeout = 18000) {
  const r = await fetch(url, {
    cache: "no-store",
    headers: sourceHeaders,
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
        `https://${host}/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${date}`,
      );
      if (j?.stat === "OK" && String(j.date) === date.replaceAll("-", "") && Array.isArray(j.data) && j.data.length) return j;
      last = Error(String(j?.stat || "資料為空"));
    } catch (e) {
      last = e;
    }
  try {
    const j = await marketSourceProxy({ kind: "t86", date });
    if (j?.stat === "OK" && String(j.date) === date.replaceAll("-", "") && Array.isArray(j.data) && j.data.length) return j;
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
      if (rows.length > 100) return { payload, rows };
      last = Error("TWSE 指定交易日行情為空");
    } catch (error) {
      last = error;
    }
  }
  throw last || Error("TWSE 指定交易日行情無回應");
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
export async function GET(req: Request) {
  try {
    await memberToken(req);
    const params = new URL(req.url).searchParams,
      force = params.get("refresh") === "1",
      background = params.get("background") === "1",
      mode = params.get("mode") === "history" ? "history" : "summary",
      snapshotKey = `market-flow:${mode}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;
    const hit = cache.get(snapshotKey);
    if (!force && !background && hit && marketSnapshotFresh(hit.data) && (mode !== "history" || hit.data.historyDays >= 21))
      return Response.json(
        { ...hit.data, cacheStatus: "memory" },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    if (!force && !background) {
      const stored = await readClassifiedFlow(mode);
      if (stored?.data?.rows?.length && marketSnapshotFresh(stored.data) && (mode !== "history" || stored.data.historyDays >= 21)) {
        cache.set(snapshotKey, { at: stored.updatedAt, data: stored.data });
        return Response.json(
          {
            ...stored.data,
            cacheStatus: "snapshot",
            snapshotUpdatedAt: new Date(stored.updatedAt).toISOString(),
          },
          {
            headers: {
              "Cache-Control": "no-store",
            },
          },
        );
      }
    }
    const diagnostics: string[] = [];
    const safe = async (request: Promise<any>) => { try { return await request; } catch (error) {
      diagnostics.push(error instanceof Error ? error.message : 'SOURCE_FAILED'); return [];
    }};
    const [twCompanies, tpexCompanies] = await Promise.all([
      safe(json("https://openapi.twse.com.tw/v1/opendata/t187ap03_L")),
      safe(officialJSON("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O", {kind:'tpex-companies'})),
    ]);
    const sessionKey = (date: string) => `market-session:official-v1:${date}`;
    async function fetchSession(date: string, refresh = false) {
      const iso = `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`;
      const saved = await readSnapshot<any>(sessionKey(iso));
      if (!refresh && saved?.data && ((iso < taipeiDate() && saved.data.coverage?.twse && saved.data.coverage?.tpex) || marketSnapshotFresh(saved.data))) return saved.data;
      const [daily, inst, tpDailyRaw, tpInstRaw] = await Promise.all([
        safe(fetchTwseDaily(date)), safe(fetchT86(date)),
        safe(officialTpexRows('prices',date)),
        safe(officialTpexRows('institutional',date)),
      ]);
      const tpDaily: any[] = Array.isArray(tpDailyRaw) ? tpDailyRaw : [];
      const tpInst: any[] = Array.isArray(tpInstRaw) ? tpInstRaw : [];
      const result: any = {twDaily: daily, t86: inst, twInstitutional: parseTwseT86(inst), tpexDaily: tpDaily, tpexInstitutional: tpInst};
      const coverage = marketDayCoverage(result, iso);
      if (!coverage.twse && !coverage.tpex) throw Error('NO_CONFIRMED_MARKET_SESSION: '+diagnostics.slice(-4).join('; '));
      // Exclude the entire unconfirmed market; preserve truthful coverage and dates.
      if (!coverage.twse) { result.twDaily = {payload:null,rows:[]}; result.t86 = {date,fields:[],data:[]}; result.twInstitutional=[]; }
      if (!coverage.tpex) { result.tpexDaily=[]; result.tpexInstitutional=[]; }
      result.coverage=coverage; result.checkedAt=new Date().toISOString(); result.dateValidation='official-complete-v1'; result.date=iso;
      await writeSnapshot(sessionKey(iso), result, iso);
      return result;
    }
    const latest = await latestValidTradingDay(date => fetchSession(date, force || background),
      (value, date) => value.date === date && (value.coverage.twse || value.coverage.tpex));
    const {twDaily, t86, tpexDaily: parsedTpexPrices, tpexInstitutional: tpexNorm} = latest.data;
    const sourceDate = latest.date.replaceAll('-',''), marketDate = latest.date;
    const twPm = new Map<string, any>(twDaily.rows.map((p: any) => [p.symbol, p]));
    const twCm = new Map((Array.isArray(twCompanies) ? twCompanies : []).map((c: any) => [String(c['公司代號'] || '').trim(), c]));
    const tpexPm = new Map<string, any>(parsedTpexPrices.map((p: any) => [p.symbol, p]));
    const tpexCm = new Map((Array.isArray(tpexCompanies) ? tpexCompanies : []).map((c: any) => [String(c['公司代號'] || c.SecuritiesCompanyCode || '').trim(), c]));
    // Incremental cold-start history: at most four new sessions per request.
    // Immutable official dated sessions are persisted in D1 and resumed next time.
    const priorHistory = mode === 'history' ? await readSnapshot<any>(snapshotKey) : null;
    const resumeBefore = priorHistory?.data?.date === marketDate ? priorHistory.data.historyCursor : null;
    let historyCursor: string | null = resumeBefore || null;
    const sessions: any[] = [latest.data];
    if (mode === 'history') {
      let attempted = 0;
      for (const iso of taipeiTradingCandidates(45).filter(d => d < marketDate)) {
        if (sessions.length >= 21) break;
        const saved = await readSnapshot<any>(sessionKey(iso));
        if (saved?.data) { sessions.push(saved.data); continue; }
        if (resumeBefore && iso >= resumeBefore) continue;
        if (attempted >= 4) break;
        attempted++; historyCursor=iso;
        try { sessions.push(await fetchSession(iso.replaceAll('-',''))); } catch {}
      }
    }
    sessions.sort((a,b) => b.date.localeCompare(a.date));
    const availableHistory = sessions.slice(1).map(day => ({date:day.date.replaceAll('-',''),rows:day.t86.data}));
    const rawDays = [
        { date: sourceDate, rows: t86.data },
        ...availableHistory,
      ].slice(0, 22),
      history = rawDays.map((d) => investorMap(d.rows)),
      historyDates = rawDays.map((d) => d.date);
    const twRows: FlowRow[] = parseTwseT86(t86)
      .map((r: any) => {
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
        (r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id) && twPm.has(r.id),
      );
    const tpexRows: FlowRow[] = tpexNorm
      .map((r: any) => {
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
      .filter((r: any) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id));
    const rows = [...twRows, ...tpexRows],
      leaders = [...rows].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    const replay = rawDays
      .slice(0, mode === "history" ? 21 : 1)
      .reverse()
      .map((day) => ({
        date: `${day.date.slice(0, 4)}-${day.date.slice(4, 6)}-${day.date.slice(6, 8)}`,
        rows: parseTwseT86({ ...t86, date: day.date, data: day.rows })
          .map((r: any) => {
            const c: any = twCm.get(r.id),
              p: any = sessions.find(s => s.date.replaceAll('-','') === day.date)?.twDaily.rows.find((p: any) => p.symbol === r.id),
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
              market: '上市',
              priceDataDate: p?.tradeDate || null,
              changePct: p?.changePercent ?? null,
              volume: p?.volume ?? null,
              turnover: p?.turnoverValue ?? null,
            };
          })
          .filter(
            (r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id) && Boolean(sessions.find(s => s.date.replaceAll('-','') === day.date)?.twDaily.rows.some((p: any) => p.symbol === r.id)),
          ),
      }));
    for (const frame of replay) {
      const day = sessions.find(s => s.date === frame.date);
      for (const r of day?.tpexInstitutional || []) {
        const p = day.tpexDaily.find((p: any) => p.symbol === r.id), x = classifyStock(r.id, tpexCm.get(r.id));
        if (!p || !/^[1-9]\d{3}$/.test(r.id)) continue;
        frame.rows.push({id:r.id,name:r.name,industry:`${x.theme}／${x.subSector}`,majorIndustry:x.primarySector,
          fundTheme:x.theme,segment:x.subSector,classificationConfidence:x.classificationConfidence,
          foreign:r.foreign,trust:r.trust,dealer:r.dealer,total:r.total,market:'上櫃',priceDataDate:p.tradeDate,
          close:p.close,changePct:p.changePercent,volume:p.volume,turnover:p.turnoverValue} as any);
      }
    }
    const sectorFrames = mode === "history" ? buildSectorSnapshots(replay) : [];
    const anomalySnapshot=mode==='history'?await writeMarketRanking(sessions, leaders):null;
    const anomalies = anomalySnapshot?.rows||[];
    const tpexDate =
      tpexNorm
        .map((x: any) => x.date)
        .filter(Boolean)
        .sort()
        .at(-1) || null;
    const data = {
      replay: mode === "history" ? replay.slice(-1) : replay,
      sectorFrames,
      date: marketDate,
      marketDate,
      dateValidation: "official-complete-v1",
      institutionalDate: latest.date,
      checkedAt: latest.data.checkedAt,
      tpexDate,
      rows: leaders,
      marketCoverage: latest.data.coverage,
      sourceDiagnostics: [...new Set(diagnostics)],
      warnings: [!latest.data.coverage.twse ? 'TWSE 官方資料未取得；未納入本次市場資料。' : '', !latest.data.coverage.tpex ? 'TPEx 官方資料未取得；本次只顯示已驗證的 TWSE 資料。' : ''].filter(Boolean),
      count: rows.length,
      twseCount: twRows.length,
      tpexCount: tpexRows.length,
      historyDays: sessions.length,
      historyCursor,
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
      source: latest.data.coverage.twse && latest.data.coverage.tpex
        ? "TWSE＋TPEx 官方同日每日收盤與法人資料"
        : latest.data.coverage.twse ? "TWSE 官方同日每日收盤與法人資料（TPEx 未取得）" : "TPEx 官方同日每日收盤與法人資料（TWSE 未取得）",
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
    if (twRows.length < 100 && tpexRows.length < 100) throw Error("完整市場資料不足，保留前次快照");
    await writeSnapshot(snapshotKey, data, data.date);
    if (mode === "history") await writeSnapshot(`market-flow:summary:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`, {...data, replay:replay.slice(-1), sectorFrames:[]}, data.date);
    cache.set(snapshotKey, { at: Date.now(), data });
    if (mode === "history") await writeStarMap(data);
    return Response.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return supabaseFailure(e);
  }
}
