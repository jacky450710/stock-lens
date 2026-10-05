import {sessionFinancialRevision} from '@/lib/market-financial-revision';
import {closeStatus,taipeiClock,type CloseStatus} from '@/lib/post-close-policy';
import {publishOfficialQuotes,writeDatasetStatus,readLatestOfficialQuotes,readDatasetStatus} from '@/lib/market-quote-snapshot';
import {readMarketPeriod} from '@/lib/market-period-view';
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
import { readSnapshot, writeSnapshot, snapshotKeys } from "@/lib/server-snapshot";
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
type SharedMarketResult={body:string;status:number;headers:[string,string][]};
const inFlight = new Map<string, Promise<SharedMarketResult>>();
const marketResponse=(r:SharedMarketResult)=>new Response(r.body,{status:r.status,headers:r.headers});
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
type RefreshOptions={targetDate?:string;reuseComplete?:boolean;historyBatchSize?:number};
async function buildMarketFlow(req: Request, options:RefreshOptions={}) {
  try {
    await memberToken(req);
    // A queued history job may have read its date before the close refresh won
    // the shared lease. Re-anchor under that lease; never republish an older day.
    if(options.targetDate&&options.reuseComplete){
      const current=await readClassifiedFlow('summary');
      if(current?.data?.date>options.targetDate)options={...options,targetDate:current.data.date};
    }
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
    async function fetchSessionData(date: string, refresh = false, markets:string[]=['twse','tpex']) {
      const iso = `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`;
      const saved = await readSnapshot<any>(sessionKey(iso));
      if(mode==='history'&&options.reuseComplete&&iso===options.targetDate&&(saved?.data?.coverage?.twse||saved?.data?.coverage?.tpex))return saved.data;
      const requested=(market:string)=>markets.includes(market);
      const closed=(await readSnapshot<any>(`market-session-closure:v1:${iso}`))?.data?.closures||saved?.data?.closures||{};
      if(!refresh && saved?.data?.dateValidation==='official-complete-v1' && markets.every(m=>saved.data.coverage?.[m]||closed[m]))return saved.data;
      const reuse=options.reuseComplete===true || (!refresh && iso<taipeiDate());
      const twReuse=reuse&&saved?.data?.coverage?.twse,tpReuse=reuse&&saved?.data?.coverage?.tpex;
      const dailyTask=Promise.resolve(twReuse ? saved!.data.twDaily : requested('twse')?safe(fetchTwseDaily(date)):{payload:null,rows:[]}).then(async value=>{
        if(requested('twse')&&!twReuse)await publishOfficialQuotes('twse',iso,value.rows||[],refresh);return value;
      });
      const tpDailyTask=(tpReuse?Promise.resolve(saved!.data.tpexDaily):requested('tpex')?officialTpexRows('prices',date):Promise.resolve(null)).catch(error=>{diagnostics.push(String(error));return null}).then(async value=>{
        if(requested('tpex')&&!tpReuse)await publishOfficialQuotes('tpex',iso,Array.isArray(value)?value:[],refresh);return value;
      });
      const [daily, inst, tpDailyRaw, tpInstRaw] = await Promise.all([
        dailyTask,
        reuse&&saved?.data?.coverage?.twse ? saved.data.t86 : requested('twse')?safe(fetchT86(date)):{date,stat:null},
        tpDailyTask,
        (reuse&&saved?.data?.coverage?.tpex ? Promise.resolve(saved.data.tpexInstitutional) : requested('tpex')?officialTpexRows('institutional',date):Promise.resolve(null)).catch(error=>{diagnostics.push(String(error));return null}),
      ]);
      const tpDaily: any[] = Array.isArray(tpDailyRaw) ? tpDailyRaw : [];
      const tpInst: any[] = Array.isArray(tpInstRaw) ? tpInstRaw : [];
      const result: any = {twDaily: daily, t86: inst, twInstitutional: reuse&&saved?.data?.coverage?.twse ? saved.data.twInstitutional : parseTwseT86(inst), tpexDaily: tpDaily, tpexInstitutional: tpInst};
      result.closures={twse:!!closed.twse || (iso<taipeiDate() && daily.closed===true && inst.closed===true),tpex:!!closed.tpex || (iso<taipeiDate() && requested('tpex') && Array.isArray(tpDailyRaw)&&Array.isArray(tpInstRaw)&&!tpDailyRaw.length&&!tpInstRaw.length)};
      let coverage = marketDayCoverage(result, iso);
      if(iso===taipeiTradingCandidates(90)[0])await Promise.all([
        requested('twse')?writeDatasetStatus('twse',iso,daily.rows||[],result.twInstitutional,!!coverage.twse,coverage.twse?[]:['TWSE 尚未回傳同日完整行情與法人報告'],inst?.closed===true):Promise.resolve(),
        requested('tpex')?writeDatasetStatus('tpex',iso,tpDaily,tpInst,!!coverage.tpex,coverage.tpex?[]:diagnostics.filter(d=>/tpex|proxy/i.test(d)),Array.isArray(tpInstRaw)&&tpInstRaw.length===0):Promise.resolve(),
      ]);
      const previousCoverage=saved?.data?.date===iso?marketDayCoverage(saved.data,iso):{twse:false,tpex:false};
      result.retainedMarkets=[];
      // An exceptional manual refresh cannot erase a market already verified for this exact date.
      if(!coverage.twse && previousCoverage.twse){result.twDaily=saved!.data.twDaily;result.t86=saved!.data.t86;result.twInstitutional=saved!.data.twInstitutional;result.retainedMarkets.push('TWSE')}
      if(!coverage.tpex && previousCoverage.tpex){result.tpexDaily=saved!.data.tpexDaily;result.tpexInstitutional=saved!.data.tpexInstitutional;result.retainedMarkets.push('TPEx')}
      coverage=marketDayCoverage(result,iso);
      await Promise.all(markets.filter(m=>!coverage[m as keyof typeof coverage]&&!result.closures[m]).map(m=>writeSnapshot(`market-session-attempt:v1:${m}:${iso}`,{date:iso,market:m,retryAt:Date.now()+300_000,error:diagnostics.slice(-4).join('; ')},null)));
      if(result.closures.twse||result.closures.tpex)await writeSnapshot(`market-session-closure:v1:${iso}`,{date:iso,closures:result.closures},null);
      if (!coverage.twse && !coverage.tpex && !result.closures.twse && !result.closures.tpex) throw Error('NO_CONFIRMED_MARKET_SESSION: '+diagnostics.slice(-4).join('; '));
      // Exclude the entire unconfirmed market; preserve truthful coverage and dates.
      if (!coverage.twse) { result.twDaily = {payload:null,rows:[]}; result.t86 = {date,fields:[],data:[]}; result.twInstitutional=[]; }
      if (!coverage.tpex) { result.tpexDaily=[]; result.tpexInstitutional=[]; }
      result.coverage=coverage; result.checkedAt=new Date().toISOString(); result.dateValidation='official-complete-v1'; result.date=iso; result.retryAt=Date.now()+300_000;
      // Persist normalized records once; large raw report tables are not duplicated in D1.
      result.twDaily={payload:{stat:result.twDaily.payload?.stat,date:result.twDaily.payload?.date},rows:(result.twDaily?.rows||[]).map(({raw,...p}:any)=>p)};
      result.t86={date:result.t86.date,stat:result.t86.stat};
      result.tpexDaily=result.tpexDaily.map(({raw,...p}:any)=>p);
      if(!coverage.twse&&!coverage.tpex)return result; // Holiday proof is separate from trading sessions.
      if(!refresh && saved?.data?.dateValidation==='official-complete-v1' && previousCoverage.twse===coverage.twse && previousCoverage.tpex===coverage.tpex)return saved.data;
      result.financialRevision=await sessionFinancialRevision(result);
      if(saved?.data?.date===iso && !result.retainedMarkets.length && (saved.data.financialRevision||await sessionFinancialRevision(saved.data))===result.financialRevision)return {...saved.data,lastOfficialCheckAt:result.checkedAt,unchanged:true};
      await writeSnapshot(sessionKey(iso), result, iso);
      return result;
    }
    async function fetchSession(date:string,refresh=false,markets?:string[]) {
      const key=date+':'+(markets?.join(',')||'both');
      if(sessionInFlight.has(key))return sessionInFlight.get(key)!;
      const task=fetchSessionData(date,refresh,markets).finally(()=>sessionInFlight.delete(key));
      sessionInFlight.set(key,task);return task;
    }
    const latest = options.targetDate
      ? {date:options.targetDate,data:await fetchSession(options.targetDate.replaceAll('-',''),true)}
      : await latestValidTradingDay(date => fetchSession(date, date===taipeiTradingCandidates(90)[0]?.replaceAll('-','')&&(force || background || mode==='summary')),
        (value, date) => value.date === date && (value.coverage.twse || value.coverage.tpex));
    const [{tw:twCompanies,tp:tpexCompanies}] = await Promise.all([companyTask]);
    if(mode==='summary'&&latest.data.unchanged){
      const prior=await readClassifiedFlow('summary');
      if(prior?.data?.officialRevision===latest.data.checkedAt&&!prior.data.retainedMarkets?.length){
        return Response.json({...prior.data,checkedAt:latest.data.lastOfficialCheckAt,sourceDiagnostics:[...new Set(diagnostics)],cacheStatus:'official-unchanged'},{headers:{'Cache-Control':'no-store'}});
      }
    }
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
      const existing=new Set((await Promise.all(['market-session:official-v1:','market-session-closure:v1:','market-session-attempt:v1:'].map(prefix=>snapshotKeys(prefix)))).flat());
      const readExisting=(key:string)=>existing.has(key)?readSnapshot<any>(key):Promise.resolve(null);
      const saved=await Promise.all(candidates.map(async date=>{
        const [session,closure,twAttempt,tpAttempt]=await Promise.all([
          readExisting(sessionKey(date)),readExisting(`market-session-closure:v1:${date}`),
          readExisting(`market-session-attempt:v1:twse:${date}`),readExisting(`market-session-attempt:v1:tpex:${date}`)]);
        return {date,day:session?.data,closures:closure?.data?.closures||session?.data?.closures||{},attempts:{twse:twAttempt?.data,tpex:tpAttempt?.data}};
      }));
      for(const item of saved)if(item.day||item.closures.twse||item.closures.tpex)ledger.set(item.date,{...item.day,date:item.date,closures:item.closures});
      const wanted=new Map<string,string[]>(),batchSize=options.historyBatchSize||4;
      // Fill each available exchange independently. A blocked TPEx never consumes
      // every batch retrying dates whose TWSE session has already succeeded.
      for(const market of ['twse','tpex']){
        if(!latest.data.coverage[market])continue;
        let confirmed=1;
        for(const item of saved){
          if(item.day?.coverage?.[market]){confirmed++;if(confirmed>=HISTORY_TARGET)break;continue;}
          if(item.closures[market]||item.attempts[market]?.retryAt>Date.now())continue;
          if(!wanted.has(item.date)&&wanted.size>=batchSize)continue;
          wanted.set(item.date,[...(wanted.get(item.date)||[]),market]);
        }
      }
      await Promise.all([...wanted].map(async([iso,markets])=>{
        historyCursor=iso;
        try{const day=await fetchSession(iso.replaceAll('-',''),false,markets);ledger.set(iso,day)}
        catch{ /* Failed attempts are checkpointed separately, never fake daily rows. */ }
      }));
      const selectedCounts={twse:latest.data.coverage.twse?1:0,tpex:latest.data.coverage.tpex?1:0};
      for(const iso of candidates){
        const day=ledger.get(iso);
        if(['twse','tpex'].some(m=>day?.coverage?.[m] && selectedCounts[m as keyof typeof selectedCounts]<HISTORY_TARGET)){
          sessions.push(day);
          for(const m of ['twse','tpex'] as const)if(day.coverage[m])selectedCounts[m]++;
        }
      }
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
      storedHistoryDays:sessions.length,
      historyDays: Math.max(calendars.TWSE?.length||0,calendars.TPEx?.length||0),
      historyAvailability:{twse:calendars.TWSE?.length||0,tpex:calendars.TPEx?.length||0},
      historyTradingDates:{twse:calendars.TWSE||[],tpex:calendars.TPEx||[]},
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
  if(existing && !options.targetDate)return marketResponse(await existing);
  const task=(async()=>{
    let lease;
    try{lease=await acquireMarketRefreshLock()}catch(error){console.error('Market refresh lock unavailable',String(error));return Response.json({error:'更新鎖暫時無法取得，保留最近有效快照'},{status:503,headers:{'Cache-Control':'no-store'}})}
    if(!lease){
      const [saved,datasetStatus,quotes]=await Promise.all([readClassifiedFlow(mode),readDatasetStatus(),readLatestOfficialQuotes()]);
      return Response.json({...saved?.data,status:'REFRESH_LOCKED',refreshInProgress:true,datasetStatus,quoteDate:quotes?.date||null,message:'其他更新工作正在執行，保留有效快照'}, {status:saved?.data?.rows?.length?200:202,headers:{'Cache-Control':'no-store'}});
    }
    const heartbeat=setInterval(()=>{void lease.renew().catch(e=>console.error('Market lease renewal failed',String(e)))},60_000);
    const started=performance.now();
    try {
      const r=await buildMarketFlow(req,options),body=await r.json();
      const [quotes,datasetStatus]=await Promise.all([readLatestOfficialQuotes(),readDatasetStatus(options.targetDate)]);
      const quoteAvailable=!!quotes?.rows?.length&&quotes.date===datasetStatus.requestedDate&&[datasetStatus.twse,datasetStatus.tpex].some(s=>s.quotes.status==='COMPLETE');
      if(r.ok&&!options.reuseComplete&&new URL(req.url).searchParams.get('refresh')==='1'&&!(body.cacheStatus==='official-unchanged'&&body.historyTargetReached===true)){
        const state=await readSnapshot<any>('market-history:backfill-status:v1');
        if(state?.data)await writeSnapshot('market-history:backfill-status:v1',{...state.data,nextRunAt:0},body.date||null);
      }
      const refreshStatus=body.date===datasetStatus.requestedDate&&[datasetStatus.twse,datasetStatus.tpex].some(s=>s.complete)?'MARKET_READY':quoteAvailable?'QUOTES_READY':r.ok?'RETAINED':'FAILED';
      return Response.json({...body,refreshStatus,quoteDate:quotes?.date||null,quoteRevision:quotes?.quoteRevision||null,quoteCoverage:quotes?.marketCoverage||{twse:false,tpex:false},datasetStatus,
        ...(!r.ok&&quoteAvailable?{status:'QUOTES_READY',quoteOnly:true,rows:[],error:undefined,institutionalError:body.error,message:'行情已更新、法人待官方發布'}:{})},
        {status:!r.ok&&quoteAvailable?200:r.status,headers:{...Object.fromEntries(r.headers),'Server-Timing':`market;dur=${(performance.now()-started).toFixed(1)}`}});
    } finally {clearInterval(heartbeat);await lease.release();}
  })().then(async response=>({body:await response.text(),status:response.status,headers:[...response.headers.entries()]} as SharedMarketResult)).finally(()=>{if(inFlight.get(key)===task)inFlight.delete(key)});
  inFlight.set(key,task);return marketResponse(await task);
}
export async function GET(req:Request) {
  await memberToken(req);
  const p=new URL(req.url).searchParams,mode=p.get('mode')==='history'?'history':'summary';
  if(p.has('period')){
    const period=Number(p.get('period')),kind=p.get('investor')||'total',date=p.get('date')||undefined;
    if(![1,5,10,20].includes(period)||!['total','foreign','trust','dealer'].includes(kind)||(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date)))return Response.json({error:'Invalid period parameters'},{status:400});
    const view=await readMarketPeriod(period,kind as any,date);return Response.json(view||{status:'BUILDING',period,points:[],sectors:[]},{status:view?200:202,headers:{'Cache-Control':'no-store'}});
  }
  if(p.get('cached')==='1') {
    if(p.get('quotes')==='1'){const quotes=await readLatestOfficialQuotes();return Response.json(quotes||{status:'BUILDING',rows:[]},{status:quotes?200:202,headers:{'Cache-Control':'no-store'}})}
    const [saved,quotes,datasetStatus]=await Promise.all([readClassifiedFlow(mode),readLatestOfficialQuotes(),readDatasetStatus()]);
    const datasets={quoteDate:quotes?.date||null,quoteRevision:quotes?.quoteRevision||null,quoteCoverage:quotes?.marketCoverage||{twse:false,tpex:false},datasetStatus};
    if(saved?.data?.rows?.length)return Response.json({...saved.data,...datasets,cacheStatus:'snapshot',needsRevalidation:!marketSnapshotFresh(saved.data),historyTarget:HISTORY_TARGET},{headers:{'Cache-Control':'no-store'}});
    // The Worker schedules initialization in waitUntil; this read never waits for it.
    return Response.json({status:quotes?'QUOTES_READY':'BUILDING',quoteOnly:!!quotes,rows:[],...datasets,message:quotes?'行情已更新、法人資料尚未完整':'正在背景建立首份官方市場快照'},{status:quotes?200:202,headers:{'Cache-Control':'no-store'}});
  }
  return refreshMarketSnapshot(req);
}
