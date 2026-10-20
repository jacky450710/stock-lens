import {checksum} from '@/lib/premium-batch-writer';
import {derivedMarketInput} from '@/lib/derived-market-input';
import {completeOfficialPrices} from '@/lib/official-daily';
import {readClassifiedFlow} from '@/lib/classified-flow-cache';
import { memberToken, supabaseFailure } from "@/lib/supabase-server";
import {
  CLASSIFICATION_VERSION,
  classifyStock,
  themeEvidence,
} from "@/lib/market-themes";
import { marketSourceProxy } from "@/lib/market-source-proxy";
import { parseTpex, parseTwseT86 } from "@/lib/institutional";
import { readSnapshot, writeSnapshot,snapshotKeys } from "@/lib/server-snapshot";
import { buildSectorSnapshots } from "@/lib/sector-snapshot";
import { MARKET_RECORD_VERSION } from "@/lib/canonical-market";
import { parseTpexDaily, parseTwseMiIndex } from "@/lib/market-daily";
import { anomalyRowsFromReplay } from "@/lib/institutional-anomaly";
import {readAnomalySummary} from '@/lib/institutional-anomaly-snapshot';
import { latestValidTradingDay } from "@/lib/latest-trading-day";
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
  previousTradeDate: string | null;
  source: string | null;
  changeUnavailable: boolean;
  change: number | null;
  changePct: number | null;
  volume: number | null;
  turnover: number | null;
  foreignStreak: number;
  trustStreak: number;
};
type InvestorDay = { foreign: number; trust: number };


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
export async function refreshMarketFlowFromSnapshots(mode:'summary'|'history'='summary',options:{publish?:boolean;snapshotReader?:(key:string)=>Promise<any>;keysReader?:(prefix:string,limit:number)=>Promise<string[]>}={}){
 const readPublished=options.snapshotReader||readSnapshot,readKeys=options.keysReader||snapshotKeys;
 if(mode==='history')throw Error('LEGACY_HISTORICAL_REPLAY_DISABLED');
 const snapshotKey=`market-flow:${mode}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1:leaders-v2`;
    const priceKeys=await readKeys('official-price-day:',1000),institutionKeys=await readKeys('institutional-history:market:',1000);
    const latest=async(prefix:string)=>{const keys=(prefix.startsWith('official')?priceKeys:institutionKeys).filter(k=>k.startsWith(prefix)).sort().reverse();for(const key of keys){const snap=await readPublished(key);if(snap?.data?.rows?.length)return {...snap.data,_derivedProvenance:{key,dataDate:snap.dataDate||null,generationSha256:snap.generation?await checksum(snap.generation):null}};}return null;};
    const [twInput,tpInput,twInstitution,tpInstitution]=await Promise.all([latest('official-price-day:TWSE:'),latest('official-price-day:TPEx:'),latest('institutional-history:market:TWSE:'),latest('institutional-history:market:TPEx:')]);
    const twSelection=derivedMarketInput(twInput,'TWSE'),tpSelection=derivedMarketInput(tpInput,'TPEx');
    const twDaily=twInput?{...twInput,rows:twSelection.rows}:null,tpDaily=tpInput?{...tpInput,rows:tpSelection.rows}:null;
    if(!twDaily&&!tpDaily)throw Error('TRUSTED_MARKET_NOT_READY');
    const marketDate=[twDaily?.tradeDate,tpDaily?.tradeDate].filter(Boolean).sort().at(-1),latestInstitutional={date:[twInstitution?.tradeDate,tpInstitution?.tradeDate].filter(Boolean).sort().at(-1)||null};
    const sourceDate=twInstitution?.tradeDate?.replaceAll('-','')||'',twCompanies:any[]=[],tpexCompanies:any[]=[],t86={data:twInstitution?.rows||[]};
    const twPm = new Map((twDaily?.rows||[]).map((p) => [p.symbol, p]));
    const twCm = new Map(
      (Array.isArray(twCompanies) ? twCompanies : []).map((c: any) => [
        String(c["公司代號"] || "").trim(),
        c,
      ]),
    );
    const parsedTpexPrices = tpDaily?.rows||[];
    const tpexPm = new Map(parsedTpexPrices.map((p) => [p.symbol, p]));
    const tpexCm = new Map(
      (Array.isArray(tpexCompanies) ? tpexCompanies : []).map((c: any) => [
        String(c["公司代號"] || c.SecuritiesCompanyCode || "").trim(),
        c,
      ]),
    );
    const rawDays:any[]=[];
    for(const key of institutionKeys.filter(k=>k.startsWith('institutional-history:market:TWSE:')).sort().reverse()){
     const saved=(await readPublished(key))?.data;if(saved?.status==='READY'&&saved.rows?.length)rawDays.push({date:saved.tradeDate.replaceAll('-',''),rows:saved.rows});
     if(rawDays.length>=(mode==='history'?20:1))break;
    }
    const history=rawDays.map(d=>new Map<string,InvestorDay>(d.rows.map((r:any)=>[r.id,{foreign:r.foreign,trust:r.trust}]))),historyDates=rawDays.map(d=>d.date);
    // Market coverage must not depend on whether today's T86 was published.
    // Join the latest independently dated institutional rows onto prices; an
    // absent institution stays null, never a fabricated zero flow.
    const twInstitutions=new Map((twInstitution?.rows||[]).map((r:any)=>[r.id,r]));
    const twResolved=(twDaily?.rows||[]).map((p:any)=>twInstitutions.get(p.symbol)||{id:p.symbol,name:p.name,date:null,foreign:null,trust:null,dealer:null,total:null});
    const twRows: FlowRow[] = twResolved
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
          institutionalDate:r.date,
          open: p?.open ?? null,
          high: p?.high ?? null,
          low: p?.low ?? null,
          close,
          previousClose: p?.previousClose ?? null,
          previousTradeDate: p?.previousTradeDate ?? null,
          source: p?.source || null,
          changeUnavailable: p?.previousClose == null,
          change,
          changePct: p?.changePercent ?? null,
          volume: p?.volume ?? null,
          turnover: p?.turnoverValue ?? null,
          foreignStreak: streak(history, r.id, "foreign"),
          trustStreak: streak(history, r.id, "trust"),
        };
      })
      .filter(
        (r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id),
      );
    const tpInstitutions=new Map((tpInstitution?.rows||[]).map((r:any)=>[r.id,r]));
    const tpexNorm = (tpDaily?.rows||[]).map((p:any)=>tpInstitutions.get(p.symbol)||{id:p.symbol,name:p.name,date:null,foreign:null,trust:null,dealer:null,total:null});
    const tpexRows: FlowRow[] = tpexNorm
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
          institutionalDate:r.date,
          open: p?.open ?? null,
          high: p?.high ?? null,
          low: p?.low ?? null,
          close,
          previousClose: p?.previousClose ?? null,
          previousTradeDate: p?.previousTradeDate ?? null,
          source: p?.source || null,
          changeUnavailable: p?.previousClose == null,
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
    const replay:any[]=[];
    for(const day of rawDays.slice(0,mode==="history"?20:1).reverse()){
      const date=`${day.date.slice(0,4)}-${day.date.slice(4,6)}-${day.date.slice(6,8)}`;
      const prices=(await readPublished("official-price-day:TWSE:"+date))?.data?.rows||[];
      const twPm=new Map<string,any>(prices.map((p:any)=>[p.symbol,p]));
      replay.push({
        date: `${day.date.slice(0, 4)}-${day.date.slice(4, 6)}-${day.date.slice(6, 8)}`,
        rows: day.rows.filter((r:any)=>/^[1-9]\d{3}$/.test(r.id))
          .map((r) => {
            const c: any = twCm.get(r.id),
              p: any = twPm.get(r.id),
              x = classifyStock(r.id, c),
              industry =
                x.subSector === "待分類"
                  ? "其他／待分類"
                  : `${x.theme}／${x.subSector}`,
              close = p?.tradeDate===r.date?p.close:null;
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
              changePct: p?.tradeDate===r.date?p.changePercent:null,
              volume: p?.tradeDate===r.date?p.volume:null,
              turnover: p?.tradeDate===r.date?p.turnoverValue:null,
            };
          })
          .filter(
            (r) => /^\d{4,6}$/.test(r.id) && !/^0/.test(r.id),
          ),
      });
    }
    // Add TPEx to the latest replay frame. Historical TPEx snapshots are not fabricated when the public latest-snapshot API does not provide date-range history.
    if (replay.length && tpexRows.length && replay.at(-1)?.date===tpInstitution?.tradeDate) {
      const latest = replay.at(-1)!;
      latest.rows = [...latest.rows, ...tpexRows];
    }
    const sectorFrames = mode === "history" ? buildSectorSnapshots(replay) : [];
    const anomalySnapshot=mode==='history'?await readAnomalySummary():null;
    const anomalies = anomalySnapshot?.rows||[];
    const tpexDate =
      tpexNorm
        .map((x) => x.date)
        .filter(Boolean)
        .sort()
        .at(-1) || null;
    const data = {
      replay,
      leadersVersion:2,
      inputEvidence:[twSelection.evidence,tpSelection.evidence],
      classificationVersion:CLASSIFICATION_VERSION,
      twseInstitutionalDate:twInstitution?.tradeDate||null,
      sectorFrames,
      date: marketDate,
      marketDate,
      completeness:twDaily?.tradeDate===marketDate&&tpDaily?.tradeDate===marketDate&&[twInput,tpInput].every(p=>!['partial','unavailable','invalid'].includes(p.completeness))?'complete':'partial',
      marketCoverage:{TWSE:twDaily?.tradeDate||null,TPEx:tpDaily?.tradeDate||null},
      institutionalDate: latestInstitutional.date,
      checkedAt: new Date().toISOString(),
      tpexDate,
      rows: leaders,
      count: rows.length,
      twseCount: twRows.length,
      tpexCount: tpexRows.length,
      historyDays: history.length,
      historyDates,
      historyComplete:
        mode === "history" &&
        new Set(replay.filter((f:any)=>f.rows.filter((r:any)=>r.close>0&&r.volume>=0&&r.turnover>0).length>=100).map((f:any)=>f.date)).size>=10,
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
    if(options.publish===false)return {snapshotKey,data};
    const previous=await readPublished(snapshotKey,true);
    if(mode==='history'&&previous?.data?.historyComplete&&!data.historyComplete)return Response.json({...previous.data,historyRefreshPending:true},{headers:{'X-History-Retained':'1'}});
    await writeSnapshot(snapshotKey, data, data.date);
    if (mode === "history") await writeStarMap(data);
    return Response.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
 }
export async function GET(req:Request){try{
 await memberToken(req);const mode=new URL(req.url).searchParams.get('mode')==='history'?'history':'summary';
 const stored=await readClassifiedFlow(mode);
 if(!stored?.data?.rows?.length)return Response.json({error:'最近可信行情正在補齊',updatePending:true},{status:503,headers:{'Cache-Control':'no-store'}});
 return Response.json({...stored.data,cacheStatus:'snapshot',snapshotUpdatedAt:new Date(stored.updatedAt).toISOString(),updatePending:new URL(req.url).searchParams.has('refresh')},{headers:{'Cache-Control':'private, max-age=10, stale-while-revalidate=60'}});
 }catch(e){return supabaseFailure(e)}}
