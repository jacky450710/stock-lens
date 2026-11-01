'use client';
import {formatInstitutionalShares,formatInstitutionalLotValue} from '@/lib/institutional-units';
import {safeFlowTime,flowStatusLine} from '@/lib/flow-presentation';
import {requestNativeMarketUpdate,nativeUpdateMessage,NATIVE_UPDATE_STATUS,NATIVE_PUBLICATION_CHANGED} from '@/lib/native-market-refresh-client';
import {ViewportDock} from './viewport-dock';
import {stockQuery} from '@/lib/stock-client-cache';
import {incompleteMarketData} from '@/lib/institutional-cache-policy';

import {anomalyDescription,anomalyTooltip,scoreTooltip} from '@/lib/anomaly-display';
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChartNoAxesColumnIncreasing,
  GitBranch,
  House,
  Star,
  UserRound,
} from "lucide-react";
import { EtfRanking } from "./etf-ranking";
import { FundFlowMap } from "./fund-flow-map";
import { MarketHeatmap } from "./market-heatmap";
import { accessToken } from "@/lib/supabase-client";
import { selectAnomalyRanking } from "@/lib/anomaly-ranking";
import {chineseStockName} from '@/lib/stock-display';
import { stockSummary } from "@/lib/stock-client-cache";

const fmt = (v: number) => formatInstitutionalLotValue(v / 1000);
const tabs = [
  ["today", "今日", House],
  ["waterfall", "資金流向", GitBranch],
  ["ranking", "籌碼排行榜", ChartNoAxesColumnIncreasing],
  ["watch", "自選", Star],
] as const;

export function MarketHub({
  memberNavigation=false,
  data,
  onAnalyze,
  activeTab,
  onTabChange,
  onRefreshStock,
  detailOpen=false,
}: {
  data: any;
  onAnalyze: (id: string) => void;
  memberNavigation?:boolean;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onRefreshStock?: () => Promise<void>;
  detailOpen?: boolean;
}) {
  const isTrialEmbed = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("trialEmbed") === "1";
  useEffect(()=>{if(!isTrialEmbed)return;const navigate=(event:MessageEvent)=>{if(event.origin==='https://stock-lens-trial-jacky.jacky450710.chatgpt.site'&&event.source===window.parent&&event.data?.type==='stock-lens:navigate'&&tabs.some(t=>t[0]===event.data.tab))onTabChange(event.data.tab)};window.addEventListener('message',navigate);return()=>window.removeEventListener('message',navigate)},[isTrialEmbed,onTabChange]);
  const tab = activeTab,
    [flow, setFlow] = useState<any>(null),
    [starFlow, setStarFlow] = useState<any>(null),
    [heatmap, setHeatmap] = useState<any>(null),
    [error, setError] = useState(""),
    [watch, setWatch] = useState<string[]>([]),
    [refreshing, setRefreshing] = useState(false),
    [historyLoading, setHistoryLoading] = useState(false);
  const [nativeUpdateStatus,setNativeUpdateStatus]=useState('');
  useEffect(()=>{const status=(event:Event)=>setNativeUpdateStatus(nativeUpdateMessage((event as CustomEvent).detail));const published=()=>{void load(false);void loadHeatmap(false);};window.addEventListener(NATIVE_UPDATE_STATUS,status);window.addEventListener(NATIVE_PUBLICATION_CHANGED,published);if(!memberNavigation)void requestNativeMarketUpdate();return()=>{window.removeEventListener(NATIVE_UPDATE_STATUS,status);window.removeEventListener(NATIVE_PUBLICATION_CHANGED,published);};},[memberNavigation]);
  const loading = useRef(false),
    historyBusy = useRef(false),
    lastCheck = useRef(0),
    initialLoad = useRef(false),
    refreshFn = useRef<() => void>(() => {}),
    flowRef = useRef<any>(null);
  useEffect(() => {
    flowRef.current = flow;
  }, [flow]);
  useEffect(() => {
    try {
      setWatch(JSON.parse(localStorage.getItem("stock-lens-watch") || "[]"));
      const saved = JSON.parse(
          localStorage.getItem("stock-lens-market-flow-v35-anomaly-v2") || "null",
        ),
        history = JSON.parse(
          localStorage.getItem("stock-lens-market-history-v36-leaders-v2") || "null",
        ),
        savedHeatmap = JSON.parse(
          localStorage.getItem("stock-lens-market-heatmap-v66-verified-markets") || "null",
        ),
        savedStar = JSON.parse(localStorage.getItem("stock-lens-star-map-complete-v2") || "null");
      if (savedStar?.historyComplete && savedStar?.rows?.length && savedStar?.sectorFrames?.length >= 10)
        setStarFlow(savedStar);
      if (savedHeatmap?.stocks?.length) setHeatmap(savedHeatmap);
      if (saved?.rows?.length) {
        const merged = history?.historyComplete
          ? {
              ...saved,
              ...history,
              rows: saved.rows,
              date: saved.date,
              fetchedAt: saved.fetchedAt,
            }
          : saved;
        setFlow(merged);
        flowRef.current = merged;
        lastCheck.current =
          Number(localStorage.getItem("stock-lens-market-flow-at-v24-freshness-v2")) || 0;
      }
    } catch {}
  }, []);
  useEffect(() => {
    if (!data?.id) return;
    setWatch((old) => old);
  }, [data?.id]);
  async function request(path:string){return stockQuery('market-read:'+path,path,{cache:'no-store'},5000);}
  function saveSummary(j: any) {
    const old = flowRef.current,
      next = old?.historyComplete
        ? {
            ...j,
            replay: old.replay,
            historyComplete: true,
            historyDays: old.historyDays,
            historyDates: old.historyDates,
          }
        : j;
    setFlow(next);
    flowRef.current = next;
    lastCheck.current = Date.now();
    try {
      localStorage.setItem("stock-lens-market-flow-v35-anomaly-v2", JSON.stringify(j));
      localStorage.setItem(
        "stock-lens-market-flow-at-v24-freshness-v2",
        String(lastCheck.current),
      );
    } catch {}
  }
  async function load(force = false): Promise<boolean> {
    if (loading.current) return false;
    loading.current = true;
    setError("");
    try {
      const j = await request(`/api/market-flow${force ? "?refresh=1" : ""}`);
      saveSummary(j);

      return true;
    } catch (e: any) {
      setError(
        flowRef.current
          ? "更新失敗，以下保留最近一次有效資料，請依資料日判讀。"
          : e.message,
      );
      return false;
    } finally {
      loading.current = false;
    }
  }
  const heatmapGeneration=useRef(0);
  async function loadHeatmap(force = false) {
    const generation=++heatmapGeneration.current;
    try {
      const j = await request(
        `/api/market-heatmap${force ? "?refresh=1" : ""}`,
      );
      if(generation!==heatmapGeneration.current)return;
      setHeatmap(j);
      try {
        const key="stock-lens-market-heatmap-v66-verified-markets";
        if(incompleteMarketData(j))localStorage.removeItem(key);
        else localStorage.setItem(key,JSON.stringify(j));
      } catch {}

    } catch {}
  }
  async function loadStarMap() {
    try {
      const j = await request('/api/star-map');
      if (!j.historyComplete || !j.rows?.length || !j.sectorFrames?.length) return;
      setStarFlow(j);
      try { localStorage.setItem('stock-lens-star-map-complete-v2', JSON.stringify(j)); } catch {}
    } catch {
      // Keep the last complete star map until the history snapshot is ready.
    }
  }
  async function loadHistory(force = false) {
    if (historyBusy.current || (!force && flowRef.current?.historyComplete))
      return;
    historyBusy.current = true;
    setHistoryLoading(true);
    try {
      const j = await request(
          '/api/market-flow?mode=history',
        ),
        latest = flowRef.current,
        next = {
          ...j,
          rows: latest?.rows || j.rows,
          date: latest?.date || j.date,
          fetchedAt: latest?.fetchedAt || j.fetchedAt,
        };
      setFlow(next);
      flowRef.current = next;
      if (j.historyComplete) void loadStarMap();
      try {
        localStorage.setItem(
          "stock-lens-market-history-v36-leaders-v2",
          JSON.stringify(j),
        );
      } catch {}

    } catch {
    } finally {
      historyBusy.current = false;
      setHistoryLoading(false);
    }
  }
  useEffect(()=>{let active=true;const timer=setInterval(()=>{if(document.hidden)return;void request('/api/data-status').then(j=>{const date=j.latestEffectiveTradeDate;if(active&&date&&date>(flowRef.current?.date||'')){void load(false);void loadHeatmap(false)}}).catch(()=>{})},15_000);return()=>{active=false;clearInterval(timer)}},[]);
  refreshFn.current = () => {
    if (refreshing) return;
    setRefreshing(true);
    void (async () => {
      const stockRefresh = onRefreshStock?.();
      try {
        // Owner-authorized Source updates use the same bounded native controller.
        if(!memberNavigation)await requestNativeMarketUpdate(true);
        await Promise.all([load(true),loadHeatmap(true)]);
        if (tab === "waterfall") await loadHistory(true);
        if (tab === "ranking") { await loadAnomalySnapshot(true); window.dispatchEvent(new Event("stock-lens-anomaly-updated")); }
      } finally {
        await stockRefresh;
        setRefreshing(false);
      }
    })();
  };
  useEffect(() => {
    if (initialLoad.current) return;
    initialLoad.current = true;
    load(false);
    loadHeatmap(false);
  }, []);
  useEffect(() => {
    const refresh = () => refreshFn.current();
    window.addEventListener("stock-lens-force-refresh", refresh);
    return () =>
      window.removeEventListener("stock-lens-force-refresh", refresh);
  }, []);
  useEffect(() => {
    if (tab === "waterfall") {
      void loadStarMap();
      if (!starFlow) void loadHistory(false);
    }
    if (tab === "ranking") loadHistory(false);
  }, [tab]);
  useEffect(() => {
    let start: number | null = null,
      delta = 0;
    const begin = (e: TouchEvent) => {
      start =
        window.scrollY <= 5 &&
        !(e.target as HTMLElement).closest("button,input,select,[role=slider]")
          ? e.touches[0].clientY
          : null;
      delta = 0;
    };
    const move = (e: TouchEvent) => {
      if (start === null) return;
      delta = e.touches[0].clientY - start;
      if (delta > 12 && window.scrollY <= 5) e.preventDefault();
    };
    const end = () => {
      if (start !== null && delta > 85) refreshFn.current();
      start = null;
      delta = 0;
    };
    const visible = () => {
      if (!document.hidden && Date.now() - lastCheck.current > 300000)
        load(false);
    };
    window.addEventListener("touchstart", begin, { passive: true });
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("touchstart", begin);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  function choose(next: string) {
    if (next === "account") {
      if (isTrialEmbed) window.parent.postMessage({ type: "stock-lens:open-account" }, "https://stock-lens-trial-jacky.jacky450710.chatgpt.site");
      else window.location.href = "/account";
      return;
    }
    onTabChange(next);
    document
      .getElementById("market-hub")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function toggle() {
    if (!data?.id) return;
    const next = watch.includes(data.id)
      ? watch.filter((v) => v !== data.id)
      : [...watch, data.id];
    setWatch(next);
    localStorage.setItem("stock-lens-watch", JSON.stringify(next));
  }
  useEffect(()=>{const handler=(event:Event)=>{if((event as CustomEvent).detail?.id===data?.id)toggle()};window.addEventListener('stock-lens-watch-toggle',handler);return()=>window.removeEventListener('stock-lens-watch-toggle',handler)},[data?.id,watch]);
  const rows = flow?.rows || [];
  return (
    <>
      <section id="market-hub" className="market-hub" hidden={detailOpen && tab !== 'today'}>
        {tab !== "today" && (
          <div className="market-hub-head">
            <div>
              <span>FOLLOW THE FLOWS</span>
              <h2>
                {tab === "today"
                  ? "📊 今日成交值熱力圖"
                  : tab === "waterfall"
                    ? "🪐 資金流向"
                    : tab === "ranking"
                      ? "🏅 籌碼排行榜"
                      : "⭐ 我的自選股"}
              </h2>
            </div>
            <div className="hub-refresh">{nativeUpdateStatus&&<details><summary>查詢狀態</summary><small>{nativeUpdateStatus}</small></details>}
              <button disabled={refreshing} onClick={() => refreshFn.current()}>
                {refreshing ? "更新中…" : memberNavigation?"↻ 重新讀取行情":"↻ 檢查官方更新"}
              </button>
              {flow&&<small>{flowStatusLine(flow.institutionalDate||flow.date,flow.onlineSources||[])}</small>}
            </div>
          </div>
        )}
        {error && (
          <div className="hub-empty">
            <p>部分資料暫未取得，保留可信資料。</p><details><summary>資料詳情</summary>{error}</details>
            <span>可按「強制重新整理」重試</span>
          </div>
        )}
        {tab === "today" && !heatmap && (
          <div className="hub-empty">
            <Activity className="spin" />
            正在讀取最近有效成交資料…
          </div>
        )}
        {tab === "today" && heatmap && (
          <MarketHeatmap
            snapshot={heatmap}
            anomalies={flow?.anomalies || []}
            onPick={onAnalyze}
            onRefresh={() => {if(refreshing)return;setRefreshing(true);void loadHeatmap(true).finally(()=>setRefreshing(false));}}
            refreshing={refreshing}
          />
        )}{" "}
        {!starFlow && tab === "waterfall" && (
          <div className="hub-empty">
            <Activity className="spin" />
            正在整理最新法人資料…
          </div>
        )}
        {tab === "waterfall" && starFlow && (
          <FundFlowMap
            days={starFlow.replay || []}
            frames={starFlow.sectorFrames || []}
            rows={starFlow.rows}
            candidateRows={flow?.rows||[]}
            candidateDate={flow?.institutionalDate||flow?.date||null}
            date={starFlow.date}
            source={starFlow.source}
            fetchedAt={starFlow.fetchedAt}
            historyLoading={historyLoading}
            marketSources={flow?.onlineSources||[]}
            onPick={onAnalyze}
          />
        )}{" "}
        {tab === "ranking" && (
          <Ranking
            rows={rows}
            anomalies={flow?.anomalies || []}
            anomalyCoverage={flow?.anomalyCoverage}
            institutionalDate={flow?.institutionalDate||null}
            historyDays={flow?.historyDays || 1}
            onPick={onAnalyze}
          />
        )}{" "}
        {tab === "watch" && (
          <div className="watch-card">
            <div>
              <h3>{data ? `${data.name} ${data.id}` : "先完成一檔個股分析"}</h3>
              <p>
                {data
                  ? "可把目前個股加入這台裝置的自選清單。"
                  : "回到上方搜尋股號或股名。"}
              </p>
              {data && (
                <button data-stock-watch-button onClick={toggle}>
                  {watch.includes(data.id) ? "★ 移除自選" : "☆ 加入自選"}
                </button>
              )}
            </div>
            <div className="watch-list">
              {watch.length ? (
                watch.map((id) => (
                  <button key={id} onClick={() => onAnalyze(id)}>
                    {id}
                    <span>立即分析 →</span>
                  </button>
                ))
              ) : (
                <p>尚未加入自選股。</p>
              )}
            </div>
          </div>
        )}
        <details className="hub-source"><summary>資料狀態</summary><p>
          {tab === "today" && heatmap
            ? `${heatmap.source}；共 ${heatmap.count} 檔一般個股，方塊大小僅依成交值。低可信度分類統一列入「其他／待分類」。`
            : flow
              ? `${flow.source}；共解析 ${flow.count} 檔一般個股，已排除 ETF／ETN。未取得資料不填 0；當日未發布時保留最近有效交易日。`
              : "資料以來源最新完整交易日為準。"}
        </p></details>
      </section>
      <ViewportDock><nav className="mobile-dock" style={{gridTemplateColumns:`repeat(${isTrialEmbed||memberNavigation?5:4},minmax(0,1fr))`}} aria-label="主要功能">
        {(isTrialEmbed||memberNavigation ? [...tabs, ["account", "我的", UserRound] as const] : tabs).map(([id, label, Icon]) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => choose(id)}
          >
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </nav></ViewportDock>
    </>
  );
}

function Ranking({
  rows,
  anomalies,
  anomalyCoverage,
  historyDays,
  institutionalDate,
  onPick,
}: {
  rows: any[];
  anomalies: any[];
  anomalyCoverage?: any;
  historyDays: number;
  institutionalDate?:string|null;
  onPick: (id: string) => void;
}) {
  const [rankingView, setRankingView] = useState("institution");
  const [anomalyView, setAnomalyView] = useState<"institutional" | "trust">("institutional");
  const [anomalyDirection, setAnomalyDirection] = useState<"buy" | "sell">("buy");
  const [kind, setKind] = useState<
    "total" | "foreign" | "trust" | "dealer" | "combo"
  >("total");
  const [combo, setCombo] = useState<
    "sameBuy" | "sameSell" | "streakBuy" | "streakSell"
  >("sameBuy");
  const labels = {
    sameBuy: "同買",
    sameSell: "同賣",
    streakBuy: "連買",
    streakSell: "連賣",
  };
  let ranked = [...rows];
  if (kind === "combo") {
    ranked = ranked.filter((r) =>
      combo === "sameBuy"
        ? r.foreign > 0 && r.trust > 0
        : combo === "sameSell"
          ? r.foreign < 0 && r.trust < 0
          : combo === "streakBuy"
            ? r.foreignStreak >= 2 && r.trustStreak >= 2
            : r.foreignStreak <= -2 && r.trustStreak <= -2,
    );
    ranked.sort((a, b) =>
      combo === "sameSell" || combo === "streakSell"
        ? a.foreign + a.trust - (b.foreign + b.trust)
        : b.foreign + b.trust - (a.foreign + a.trust),
    );
  } else ranked.sort((a, b) => b[kind] - a[kind]);
  const sorted = ranked.slice(0, 20),
    direction = combo === "sameBuy" || combo === "streakBuy" ? "買超" : "賣超";
  return (
    <div className="rank-wrap">
      <div className="rank-tabs">
        <button
          aria-pressed={rankingView === "institution"}
          onClick={() => setRankingView("institution")}
        >
          法人籌碼
        </button>
        <button
          aria-pressed={rankingView === "anomaly"}
          onClick={() => setRankingView("anomaly")}
        >
          異常籌碼
        </button>
        <button
          aria-pressed={rankingView === "etf"}
          onClick={() => setRankingView("etf")}
        >
          ETF 個股動向
        </button>
      </div>
      {rankingView === "etf" ? (
        <EtfRanking />
      ) : rankingView === "anomaly" ? (
        <AnomalyRanking
          kind={anomalyView}
          direction={anomalyDirection}
          onKind={setAnomalyView}
          onDirection={setAnomalyDirection}
          onPick={onPick}
        />
      ) : (
        <>
          <p className="rank-data-status">法人資料日 {institutionalDate||"未取得"}｜重新讀取不會啟動官方更新。</p>
          <div className="rank-tabs">
            {(
              [
                ["total", "三大法人"],
                ["foreign", "外資"],
                ["trust", "投信"],
                ["dealer", "自營商"],
                ["combo", "外資＋投信"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
              >
                {l}
              </button>
            ))}
          </div>
          {kind === "combo" && (
            <>
              <div
                className="combo-tabs"
                role="group"
                aria-label="外資投信條件"
              >
                {(
                  [
                    ["sameBuy", "同買"],
                    ["sameSell", "同賣"],
                    ["streakBuy", "連買"],
                    ["streakSell", "連賣"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    aria-pressed={combo === k}
                    onClick={() => setCombo(k)}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="ranking-summary">
                📌 目前有 <b>{ranked.length}</b> 檔符合外資與投信「
                {labels[combo]}」條件。
                {combo.startsWith("streak") && (
                  <span>連續天數依最近 {historyDays} 個可取得交易日計算。</span>
                )}
              </div>
            </>
          )}
          <div className="rank-table">
            {sorted.map((r, i) => (
              <button key={r.id} onClick={() => onPick(r.id)}>
                <em>{i + 1}</em>
                <span>
                  <b className="rank-company">{chineseStockName(r.id,r.name)}</b>
                  <small>
                    {r.id} · {r.industry} ·{" "}
                    {r.changePct === null
                      ? "漲跌未取得"
                      : `${r.changePct >= 0 ? "+" : ""}${r.changePct.toFixed(2)}%`}
                  </small>
                  {kind === "combo" && combo.startsWith("streak") && (
                    <small className="streak-note">
                      外資連{direction.slice(0, 1)} {Math.abs(r.foreignStreak)}{" "}
                      日 · 投信連{direction.slice(0, 1)}{" "}
                      {Math.abs(r.trustStreak)} 日
                    </small>
                  )}
                </span>
                {kind === "combo" ? (
                  <div className="combo-values">
                    <b className={r.foreign >= 0 ? "red" : "green"}>
                      外 {r.foreign >= 0 ? "+" : ""}
                      {fmt(r.foreign)}
                    </b>
                    <b className={r.trust >= 0 ? "red" : "green"}>
                      投 {r.trust >= 0 ? "+" : ""}
                      {fmt(r.trust)}
                    </b>
                  </div>
                ) : (
                  <strong className={r[kind] >= 0 ? "red" : "green"}>
                    {r[kind] >= 0 ? "+" : ""}
                    {fmt(r[kind])} 張
                  </strong>
                )}
              </button>
            ))}
          </div>
          {!sorted.length && (
            <div className="rank-empty">
              目前沒有符合「{labels[combo]}」條件的個股。
            </div>
          )}
        </>
      )}
    </div>
  );
}

const signed = (value: any, digits = 0) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${value >= 0 ? "+" : ""}${value.toLocaleString("zh-TW", { maximumFractionDigits: digits })}`
    : "資料未取得";

let anomalySnapshotCache: any = null;
let anomalySnapshotCheckedAt = 0;
let anomalySnapshotRequest: Promise<any> | null = null;
function loadAnomalySnapshot(force = false) {
  if (!force && anomalySnapshotCache && Date.now() - anomalySnapshotCheckedAt < 60_000) return Promise.resolve(anomalySnapshotCache);
  if (!anomalySnapshotRequest) anomalySnapshotRequest = fetch('/api/institutional-anomaly', {cache: force ? 'no-store' : 'default'})
    .then(async response => {
      if (!response.ok) throw new Error('法人異常資料暫時無法取得，請稍後重試');
      const data = await response.json();
      if (!Array.isArray(data.records)) throw new Error('法人異常快照格式不完整');
      anomalySnapshotCache = data;
      anomalySnapshotCheckedAt = Date.now();
      return data;
    }).finally(() => { anomalySnapshotRequest = null; });
  return anomalySnapshotRequest;
}
function AnomalyRanking({kind, direction, onKind, onDirection, onPick}: any) {
  const [snapshot, setSnapshot] = useState<any>(anomalySnapshotCache);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!anomalySnapshotCache);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    loadAnomalySnapshot(retry > 0).then(data => { if (active) setSnapshot(data); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);
  useEffect(() => {
    const update = () => setSnapshot(anomalySnapshotCache);
    const timer=window.setInterval(()=>{loadAnomalySnapshot().then(setSnapshot).catch(()=>{})},60_000);
    window.addEventListener('stock-lens-anomaly-updated', update);
    return () => {window.clearInterval(timer);window.removeEventListener('stock-lens-anomaly-updated', update)};
  }, []);
  const institution = kind === 'trust' ? 'trust' : 'total';
  const ranked = useMemo(() => selectAnomalyRanking(snapshot, institution, direction).slice(0, 30), [snapshot, institution, direction]);
  const visibleIds=ranked.slice(0,3).map((r:any)=>r.symbol).join(',');
  useEffect(()=>{const timer=window.setTimeout(()=>{for(const id of visibleIds.split(',').filter(Boolean))void stockSummary(id).catch(()=>{})},200);return()=>clearTimeout(timer)},[visibleIds]);
  const label = institution === 'trust' ? '投信' : '三大法人';
  const coverage = snapshot?.coverage;
  return <>
    <div className="rank-tabs rank-tabs-scroll" role="group" aria-label="異常籌碼分類">
      {[['institutional', '法人異常'], ['trust', '投信異常']].map(([id, title]) => <button key={id} aria-pressed={kind === id} onClick={() => onKind(id)}>{title}</button>)}
    </div>
    <div className="combo-tabs" role="group" aria-label="異常方向">
      <button aria-pressed={direction === 'buy'} onClick={() => onDirection('buy')}>異常買超</button>
      <button aria-pressed={direction === 'sell'} onClick={() => onDirection('sell')}>異常賣超</button>
    </div>
    <button disabled={loading} onClick={() => setRetry(value => value + 1)}>{loading ? '更新中…' : '↻ 更新法人異常資料'}</button>
    <div className="ranking-summary"><b>法人日：{snapshot?.tradeDate || '未取得'}</b>
      <span>行情日：{snapshot?.priceDataDate || '未取得'} · 快照產生：{snapshot?.generatedAt ? new Date(snapshot.generatedAt).toLocaleString('zh-TW', {timeZone: 'Asia/Taipei'}) : '未取得'} · 可計算 {coverage?.eligible ?? '—'} 檔（上市 {coverage?.twse ?? '—'}、上櫃 {coverage?.tpex ?? '—'}）</span>
    </div>
    {loading && !snapshot && <div className="rank-empty" role="status">正在讀取法人異常快照…</div>}
    {error && <div className="rank-empty" role="alert">{error} <button disabled={loading} onClick={() => setRetry(value => value + 1)}>重試</button></div>}
    <div className="rank-table anomaly-table">{ranked.map((row: any, index: number) => <button key={`${row.symbol}:${row.institution}:${row.tradeDate}`} onClick={() => onPick(row.symbol)}>
      <em>{index + 1}</em><span><b className="rank-company">{row.name}</b><small>{row.symbol} · {label}</small>
        <strong className={direction === 'buy' ? 'red' : 'green'}>{direction === 'buy' ? '🔥' : '⚠'} {label}異常{direction === 'buy' ? '買超' : '賣超'}</strong>
        <small>今日：{formatInstitutionalShares(row.netBuySell)}</small>
        <small title={anomalyTooltip(row.zScore)}>異常程度：{anomalyDescription(row.zScore)} · Z = {signed(row.zScore, 2)} · 參與率 {row.participation?.toFixed(2) ?? '—'}%</small>
        <small>近5日 {row.continuity?.buyDays ?? '—'}買 / {row.continuity?.sellDays ?? '—'}賣</small>
      </span><div className="combo-values"><b title={scoreTooltip}>異常強度 {row.anomalyScore.toFixed(0)}/100</b></div>
    </button>)}</div>
    {!loading && !error && !ranked.length && <div className="rank-empty">{coverage?.eligible ? '目前沒有符合此法人與方向的異常訊號。' : '法人異常歷史資料建置中，目前資料不足，無法計算異常分數。'}</div>}
  </>;
}
