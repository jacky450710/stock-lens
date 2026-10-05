import {closeStatus,taipeiClock,type CloseStatus} from '@/lib/post-close-policy';
import {acquireMarketRefreshLock} from '@/lib/market-refresh-lock';
import catalog from '@/lib/data/stocks.json';
import {writeInstitutionalIndex} from '@/lib/market-institutional-index';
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
const inFlight = new Map<string, Promise<Response>>();
const sessionInFlight = new Map<string, Promise<any>>();
const HISTORY_TARGET = 30;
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
async function json(url: string, timeout = 6000) {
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
      const j = await officialJSON(`https://${host}/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${date}`);
      if (j?.stat === "很抱歉，沒有符合條件的資料!" && !j.data?.length) return {closed:true,rows:[]};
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
      const payload = await officialJSON(
        `https://${host}/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date=${date}`,
      );
      if (payload?.stat === "很抱歉，沒有符合條件的資料!" && !payload.data?.length) return {closed:true,payload:null,rows:[]};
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
type RefreshOptions={targetDate?:string;reuseComplete?:boolean};
async function buildMarketFlow(req: Request, options:RefreshOptions={}) {
  try {
    await memberToken(req);
    const params = new URL(req.url).searchParams,
      force = params.get("refresh") === "1",
      background = params.get("background") === "1",
      mode = params.get("mode") === "history" ? "history" : "summary",
      snapshotKey = `market-flow:${mode}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`;
    const hit = cache.get(snapshotKey);
    if (!options.targetDate && !force && !background && hit && marketSnapshotFresh(hit.data) && (mode !== "history" || hit.data.historyTargetReached === true))
      return Response.json(
        { ...hit.data, cacheStatus: "memory" },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    if (!options.targetDate && !force && !background) {
      const stored = await readClassifiedFlow(mode);
      if (stored?.data?.rows?.length && marketSnapshotFresh(stored.data) && (mode !== "history" || stored.data.historyTargetReached === true)) {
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
    // Metadata is cached daily and runs alongside quotes; names never depend on it.
    const companyTask=(async()=>{
      const stored=await readSnapshot<any>('market:company-metadata:v1');
      if(stored && Date.now()-stored.updatedAt<(stored.data.tw.length||stored.data.tp.length?86400000:300_000))return stored.data;
      const [tw,tp]=await Promise.all([safe(officialJSON('https://openapi.twse.com.tw/v1/opendata/t187ap03_L')),
        safe(officialJSON('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',{kind:'tpex-companies'}))]);
      const data={tw:Array.isArray(tw)?tw:[],tp:Array.isArray(tp)?tp:[]};
      await writeSnapshot('market:company-metadata:v1',data,null);
      return data;
    })();
    const sessionKey = (date: string) => `market-session:official-v1:${date}`;
    async function fetchSessionData(date: string, refresh = false) {
      const iso = `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`;
      const saved = await readSnapshot<any>(sessionKey(iso));
      if(mode==='history'&&options.reuseComplete&&iso===options.targetDate&&(saved?.data?.coverage?.twse||saved?.data?.coverage?.tpex))return saved.data;
      const reuse=options.reuseComplete===true || (!refresh && iso<taipeiDate());
      if (!refresh && saved?.data && ((iso < taipeiDate() && saved.data.coverage?.twse && saved.data.coverage?.tpex) || marketSnapshotFresh(saved.data) || (saved.data.retryAt > Date.now()))) return saved.data;
      const [daily, inst, tpDailyRaw, tpInstRaw] = await Promise.all([
        reuse&&saved?.data?.coverage?.twse ? saved.data.twDaily : safe(fetchTwseDaily(date)),
        reuse&&saved?.data?.coverage?.twse ? saved.data.t86 : safe(fetchT86(date)),
        (reuse&&saved?.data?.coverage?.tpex ? Promise.resolve(saved.data.tpexDaily) : officialTpexRows('prices',date)).catch(error=>{diagnostics.push(String(error));return null}),
        (reuse&&saved?.data?.coverage?.tpex ? Promise.resolve(saved.data.tpexInstitutional) : officialTpexRows('institutional',date)).catch(error=>{diagnostics.push(String(error));return null}),
      ]);
      const tpDaily: any[] = Array.isArray(tpDailyRaw) ? tpDailyRaw : [];
      const tpInst: any[] = Array.isArray(tpInstRaw) ? tpInstRaw : [];
      const result: any = {twDaily: daily, t86: inst, twInstitutional: reuse&&saved?.data?.coverage?.twse ? saved.data.twInstitutional : parseTwseT86(inst), tpexDaily: tpDaily, tpexInstitutional: tpInst};
      result.closures={twse:iso<taipeiDate() && daily.closed===true && inst.closed===true,tpex:iso<taipeiDate() && Array.isArray(tpDailyRaw)&&Array.isArray(tpInstRaw)&&!tpDailyRaw.length&&!tpInstRaw.length};
      let coverage = marketDayCoverage(result, iso);
      const previousCoverage=saved?.data?.date===iso?marketDayCoverage(saved.data,iso):{twse:false,tpex:false};
      result.retainedMarkets=[];
      // An exceptional manual refresh cannot erase a market already verified for this exact date.
      if(!coverage.twse && previousCoverage.twse){result.twDaily=saved!.data.twDaily;result.t86=saved!.data.t86;result.twInstitutional=saved!.data.twInstitutional;result.retainedMarkets.push('TWSE')}
      if(!coverage.tpex && previousCoverage.tpex){result.tpexDaily=saved!.data.tpexDaily;result.tpexInstitutional=saved!.data.tpexInstitutional;result.retainedMarkets.push('TPEx')}
      coverage=marketDayCoverage(result,iso);
      if (!coverage.twse && !coverage.tpex && !result.closures.twse && !result.closures.tpex) throw Error('NO_CONFIRMED_MARKET_SESSION: '+diagnostics.slice(-4).join('; '));
      // Exclude the entire unconfirmed market; preserve truthful coverage and dates.
      if (!coverage.twse) { result.twDaily = {payload:null,rows:[]}; result.t86 = {date,fields:[],data:[]}; result.twInstitutional=[]; }
      if (!coverage.tpex) { result.tpexDaily=[]; result.tpexInstitutional=[]; }
      result.coverage=coverage; result.checkedAt=new Date().toISOString(); result.dateValidation='official-complete-v1'; result.date=iso; result.retryAt=Date.now()+300_000;
      // Persist normalized records once; large raw report tables are not duplicated in D1.
      result.twDaily={payload:{stat:result.twDaily.payload?.stat,date:result.twDaily.payload?.date},rows:(result.twDaily?.rows||[]).map(({raw,...p}:any)=>p)};
      result.t86={date:result.t86.date,stat:result.t86.stat};
      result.tpexDaily=result.tpexDaily.map(({raw,...p}:any)=>p);
      await writeSnapshot(sessionKey(iso), result, iso);
      return result;
    }
    async function fetchSession(date:string,refresh=false) {
      const key=date;
      if(sessionInFlight.has(key))return sessionInFlight.get(key)!;
      const task=fetchSessionData(date,refresh).finally(()=>sessionInFlight.delete(key));
      sessionInFlight.set(key,task);return task;
    }
    const latest = options.targetDate
      ? {date:options.targetDate,data:await fetchSession(options.targetDate.replaceAll('-',''),true)}
      : await latestValidTradingDay(date => fetchSession(date, force || background || mode==='summary'),
        (value, date) => value.date === date && (value.coverage.twse || value.coverage.tpex));
    const [{tw:twCompanies,tp:tpexCompanies}] = await Promise.all([companyTask]);
    const {twDaily, t86, tpexDaily: parsedTpexPrices, tpexInstitutional: tpexNorm} = latest.data;
    const sourceDate = latest.date.replaceAll('-',''), marketDate = latest.date;
    const twPm = new Map<string, any>(twDaily.rows.map((p: any) => [p.symbol, p]));
    const twCm = new Map((Array.isArray(twCompanies) ? twCompanies : []).map((c: any) => [String(c['公司代號'] || '').trim(), c]));
    const tpexPm = new Map<string, any>(parsedTpexPrices.map((p: any) => [p.symbol, p]));
    const tpexCm = new Map((Array.isArray(tpexCompanies) ? tpexCompanies : []).map((c: any) => [String(c['公司代號'] || c.SecuritiesCompanyCode || '').trim(), c]));
    // Read saved dates in parallel. New history is bounded to four parallel sessions.
    // Failed dates remain holes and are retried after a cooldown, never certified holidays.
    const candidates=taipeiTradingCandidates(90).filter(d=>d<marketDate);
    const ledger=new Map<string,any>([[marketDate,latest.data]]);
    const sessions:any[]=[latest.data];
    let historyCursor:string|null=null;
    const priorHistory=mode==='history'?await readSnapshot<any>(snapshotKey):null;
    if(mode==='history'){
      const saved=await Promise.all(candidates.map(d=>readSnapshot<any>(sessionKey(d))));
      for(let i=0;i<candidates.length;i++)if(saved[i]?.data)ledger.set(candidates[i],saved[i]!.data);
      const wanted:string[]=[];
      let confirmed=1;
      for(const iso of candidates){
        const day=ledger.get(iso);
        if(day?.coverage?.twse||day?.coverage?.tpex)confirmed++;
        const recentFailure=day?.retryAt>Date.now();
        if(!day || (!recentFailure && !(day.coverage?.twse&&day.coverage?.tpex) && !(day.closures?.twse&&day.closures?.tpex)))wanted.push(iso);
        if(confirmed>=HISTORY_TARGET && wanted.length===0)break;
        if(wanted.length>=4)break;
      }
      await Promise.all(wanted.map(async iso=>{
        historyCursor=iso;
        try{const day=await fetchSession(iso.replaceAll('-',''));ledger.set(iso,day)}
        catch{const failure={date:iso,status:'RETRY',retryAt:Date.now()+60_000};ledger.set(iso,failure);await writeSnapshot(sessionKey(iso),failure,iso)}
      }));
      for(const iso of candidates){const day=ledger.get(iso);if(day?.coverage?.twse||day?.coverage?.tpex)sessions.push(day);if(sessions.length>=HISTORY_TARGET)break;}
    }
    sessions.sort((a,b)=>b.date.localeCompare(a.date));
    const historyDates=sessions.map(d=>d.date.replaceAll('-',''));
    const history=sessions.map(day=>new Map<string,InvestorDay>((day.twInstitutional||[]).map((r:any)=>[r.id,{foreign:r.total-r.trust-r.dealer,trust:r.trust}])));
    const twRows: FlowRow[] = latest.data.twInstitutional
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
          name: (r.name && r.name!==r.id ? r.name : p?.name && p.name!==r.id ? p.name : catalog.stocks.find(s=>s.id===r.id)?.name) || r.id,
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
          foreign: r.total-r.trust-r.dealer,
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
        (r: FlowRow) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id) && twPm.has(r.id),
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
            r.name && r.name!==r.id ? r.name : p?.name && p.name!==r.id ? p.name : String(c?.["公司簡稱"] || c?.CompanyAbbreviation || catalog.stocks.find(s=>s.id===r.id)?.name || r.id),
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
          foreign: r.total-r.trust-r.dealer,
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
      .filter((r: any) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id) && tpexPm.has(r.id));
    const rows = [...twRows, ...tpexRows],
      leaders = [...rows].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    const pricesBySession=new Map<string,Map<string,any>>(sessions.map(day=>[day.date,new Map([...day.twDaily.rows,...day.tpexDaily].map((p:any)=>[p.symbol,p]))]));
    const replay = [...sessions].reverse().map(day=>({date:day.date,rows:day.twInstitutional.flatMap((r:any)=>{
      const p=pricesBySession.get(day.date)?.get(r.id),c=twCm.get(r.id),x=classifyStock(r.id,c);
      if(!p || !/^[1-9]\d{3}$/.test(r.id))return [];
      return [{id:r.id,name:r.name,industry:`${x.theme}／${x.subSector}`,majorIndustry:x.primarySector,
        fundTheme:x.theme,segment:x.subSector,classificationConfidence:x.classificationConfidence,
        foreign:r.total-r.trust-r.dealer,trust:r.trust,dealer:r.dealer,total:r.total,market:'上市',
        close:p.close,priceDataDate:p.tradeDate,changePct:p.changePercent,volume:p.volume,turnover:p.turnoverValue}];
    })}));
    for (const frame of replay) {
      const day = sessions.find(s => s.date === frame.date);
      for (const r of day?.tpexInstitutional || []) {
        const p = pricesBySession.get(day.date)?.get(r.id), x = classifyStock(r.id, tpexCm.get(r.id));
        if (!p || !/^[1-9]\d{3}$/.test(r.id)) continue;
        frame.rows.push({id:r.id,name:r.name,industry:`${x.theme}／${x.subSector}`,majorIndustry:x.primarySector,
          fundTheme:x.theme,segment:x.subSector,classificationConfidence:x.classificationConfidence,
          foreign:r.total-r.trust-r.dealer,trust:r.trust,dealer:r.dealer,total:r.total,market:'上櫃',priceDataDate:p.tradeDate,
          close:p.close,changePct:p.changePercent,volume:p.volume,turnover:p.turnoverValue} as any);
      }
    }
    const sectorFrames = mode === "history" ? buildSectorSnapshots(replay) : [];
    const calendars=await writeInstitutionalIndex(sessions,ledger);
    const unchanged=priorHistory?.data?.sessionRevision===JSON.stringify(sessions.map(d=>[d.date,d.checkedAt]));
    const anomalySnapshot=mode==='history'?(unchanged ? await readAnomalySummary() : await writeMarketRanking(sessions, leaders,calendars)):null;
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
      officialRevision:latest.data.checkedAt,
      retainedMarkets:latest.data.retainedMarkets||[],
      sourceDiagnostics: [...new Set(diagnostics)],
      warnings: [!latest.data.coverage.twse ? 'TWSE 官方資料未取得；未納入本次市場資料。' : '', !latest.data.coverage.tpex ? 'TPEx 官方資料未取得；本次只顯示已驗證的 TWSE 資料。' : '',...(latest.data.retainedMarkets||[]).map((market:string)=>`${market} 本次查詢未完成，保留同一交易日已驗證資料。`)].filter(Boolean),
      count: rows.length,
      twseCount: twRows.length,
      tpexCount: tpexRows.length,
      historyDays: sessions.length,
      historyTarget: HISTORY_TARGET,
      historyCoverage:{twse:calendars.TWSE?.length||0,tpex:calendars.TPEx?.length||0},
      historyTargetReached:(!latest.data.coverage.twse || (calendars.TWSE?.length||0)>=HISTORY_TARGET) && (!latest.data.coverage.tpex || (calendars.TPEx?.length||0)>=HISTORY_TARGET),
      sessionRevision:JSON.stringify(sessions.map(d=>[d.date,d.checkedAt])),
      historyCursor,
      historyDates,
      historyComplete:
        mode === "history" &&
        sessions.length >= 1,
      anomalies,
      anomalyCoverage: {
        requiredSessions: 21,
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
    if(data.date===taipeiClock().date){
      const previous=await readSnapshot<CloseStatus>('market-refresh:close-status:v1');
      const status=closeStatus(data.marketCoverage);
      await writeSnapshot('market-refresh:close-status:v1',{...(previous?.data?.date===data.date?previous.data:{}),...status,checkedAt:data.checkedAt,snapshotUpdatedAt:data.fetchedAt,officialRevision:data.officialRevision,historyReady:mode==='history'&&data.historyTargetReached===true},data.date);
    }
    return Response.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return supabaseFailure(e);
  }
}

export async function refreshMarketSnapshot(req:Request,options:RefreshOptions={}) {
  const mode=new URL(req.url).searchParams.get('mode')==='history'?'history':'summary';
  // All refresh modes share a lock; concurrent readers keep seeing the last snapshot.
  const key=mode+':'+(options.targetDate||'latest')+':'+(options.reuseComplete?'reuse':'force');
  const existing=inFlight.get(key);
  if(existing && !options.targetDate)return (await existing).clone();
  const task=(async()=>{
    let lease;
    try{lease=await acquireMarketRefreshLock()}catch(error){console.error('Market refresh lock unavailable',String(error));return Response.json({error:'更新鎖暫時無法取得，保留最近有效快照'},{status:503,headers:{'Cache-Control':'no-store'}})}
    if(!lease){
      const saved=await readClassifiedFlow(mode);
      return Response.json(saved?.data?.rows?.length?{...saved.data,refreshInProgress:true}:{status:'BUILDING',refreshInProgress:true},{status:saved?.data?.rows?.length?200:202,headers:{'Cache-Control':'no-store'}});
    }
    const heartbeat=setInterval(()=>{void lease.renew().catch(e=>console.error('Market lease renewal failed',String(e)))},60_000);
    const started=performance.now();
    try {
      const r=await buildMarketFlow(req,options),body=await r.json();
      return Response.json(body,{status:r.status,headers:{...Object.fromEntries(r.headers),'Server-Timing':`market;dur=${(performance.now()-started).toFixed(1)}`}});
    } finally {clearInterval(heartbeat);await lease.release();}
  })().finally(()=>{if(inFlight.get(key)===task)inFlight.delete(key)});
  inFlight.set(key,task);return (await task).clone();
}
export async function GET(req:Request) {
  await memberToken(req);
  const p=new URL(req.url).searchParams,mode=p.get('mode')==='history'?'history':'summary';
  if(p.get('cached')==='1') {
    const saved=await readClassifiedFlow(mode);
    if(saved?.data?.rows?.length)return Response.json({...saved.data,cacheStatus:'snapshot',needsRevalidation:!marketSnapshotFresh(saved.data),historyTarget:HISTORY_TARGET},{headers:{'Cache-Control':'no-store'}});
    // Cold reads never fan out to official APIs. The schedule bootstraps D1.
    return Response.json({status:'BUILDING',rows:[],message:'等待排程建立官方市場快照'},{status:202,headers:{'Cache-Control':'no-store'}});
  }
  return refreshMarketSnapshot(req);
}
