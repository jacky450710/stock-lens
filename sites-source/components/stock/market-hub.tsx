"use client";
import { useCallback,useEffect, useMemo, useRef, useState } from "react";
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
import { stockSummary } from "@/lib/stock-client-cache";

import {closeStatusLabel,type CloseStatus} from '@/lib/post-close-policy';

import { mergeMarketHistory,sameMarketGeneration } from "@/lib/market-flow-view";

const fmt = (v: number) => Math.round(v / 1000).toLocaleString("zh-TW");
const tabs = [
  ["today", "今日", House],
  ["waterfall", "資金流向", GitBranch],
  ["ranking", "籌碼排行榜", ChartNoAxesColumnIncreasing],
  ["watch", "自選", Star],
] as const;

export function MarketHub({
  data,
  onAnalyze,
  activeTab,
  onTabChange,
  onRefreshStock,
  detailOpen=false,
}: {
  data: any;
  onAnalyze: (id: string) => void;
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
    [closeState, setCloseState] = useState<CloseStatus|null>(null),
    [datasetState,setDatasetState]=useState<any>(null),
    [refreshInProgress,setRefreshInProgress]=useState(false),
    [error, setError] = useState(""),
    [watch, setWatch] = useState<string[]>([]),
    [refreshing, setRefreshing] = useState(false),
    [historyLoading, setHistoryLoading] = useState(false);
  const loading = useRef(false),
    heatmapRef=useRef<any>(null),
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
          localStorage.getItem("stock-lens-market-history-v35-anomaly-v2") || "null",
        ),
        savedHeatmap = JSON.parse(
          localStorage.getItem("stock-lens-market-heatmap-v34-classification-v3") || "null",
        ),
        savedStar = JSON.parse(localStorage.getItem("stock-lens-star-map-complete-v1") || "null");
      if (savedStar?.historyComplete && savedStar?.rows?.length && savedStar?.sectorFrames?.length >= 1)
        setStarFlow(savedStar);
      if (savedHeatmap?.stocks?.length) setHeatmap(savedHeatmap);
      if (saved?.rows?.length) {
        const merged = history?.historyComplete ? mergeMarketHistory(saved, history) : saved;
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
  const pendingRequests=useRef(new Map<string,Promise<any>>());
  function request(path:string):Promise<any>{
    const previous=pendingRequests.current.get(path);if(previous)return previous;
    const task=requestOnce(path).finally(()=>pendingRequests.current.delete(path));pendingRequests.current.set(path,task);return task;
  }
  async function requestOnce(path: string) {
    const token = await accessToken(),
      r = await fetch(path, {
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
      j = await r.json();
    if (!r.ok) throw Error(j.error || "籌碼資料暫時無法取得");
    return j;
  }
  const fetchPeriod=useCallback((period:number,investor:string,date:string)=>request(`/api/market-flow?cached=1&mode=history&period=${period}&investor=${investor}&date=${date}`),[]);
  function saveSummary(j: any, force = false) {
    const old = flowRef.current,
      next = old?.historyComplete && !force ? mergeMarketHistory(j, old) : j;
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
      const j = await request(`/api/market-flow${force ? "?refresh=1" : "?cached=1"}`);
      setRefreshInProgress(!!j.refreshInProgress);
      if(j.datasetStatus)setDatasetState(j.datasetStatus);
      if(!j.rows?.length)return !!j.quoteDate&&!j.refreshInProgress;
      saveSummary(j, force && !j.refreshInProgress);
      if (j.warnings?.length) setError(j.warnings.join(" "));
      return !j.refreshInProgress;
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
  async function loadHeatmap(force = false) {
    try {
      const j = await request(
        `/api/market-heatmap${force ? "?refresh=1&derived=1" : "?cached=1"}`,
      );
      if(!j.stocks?.length)return;
      setHeatmap(j);
      heatmapRef.current=j;
      try {
        localStorage.setItem(
          "stock-lens-market-heatmap-v34-classification-v3",
          JSON.stringify(j),
        );
      } catch {}
    } catch {}
  }
  async function loadStarMap() {
    try {
      const j = await request('/api/star-map?cached=1');
      if (!j.historyComplete || !j.rows?.length || !j.sectorFrames?.length) return;
      setStarFlow(j);
      try { localStorage.setItem('stock-lens-star-map-complete-v1', JSON.stringify(j)); } catch {}
    } catch {
      // Keep the last complete star map until the history snapshot is ready.
    }
  }
  async function loadHistory(force = false) {
    if (historyBusy.current || (!force && flowRef.current?.historyTargetReached === true && flowRef.current?.sectorFrames?.length))
      return;
    historyBusy.current = true;
    setHistoryLoading(true);
    try {
      const j = await request('/api/market-flow?mode=history&cached=1');
      if(!j.rows?.length)return;
      if(j.sectorFrames?.length && j.date===flowRef.current?.date)setStarFlow(j);
      const latest = flowRef.current,
        next = mergeMarketHistory(latest, j);
      setFlow(next);
      flowRef.current = next;
      if (j.historyComplete) void loadStarMap();
      anomalySnapshotCheckedAt=0;
      window.dispatchEvent(new Event('stock-lens-market-data-updated'));
      window.dispatchEvent(new Event('stock-lens-anomaly-updated'));
      try {
        localStorage.setItem(
          "stock-lens-market-history-v35-anomaly-v2",
          JSON.stringify(j),
        );
      } catch {}
    } catch {
    } finally {
      historyBusy.current = false;
      setHistoryLoading(false);
    }
  }
  refreshFn.current = () => {
    if (refreshing) return;
    setRefreshing(true);
    void (async () => {
      try {
        // The heatmap is derived from the market-flow snapshot. Refresh the
        // official TWSE/TPEx source first so it can never rebuild from the
        // previous trading day's snapshot during a forced refresh.
        const sourceUpdated = await load(true);
        if (sourceUpdated) await loadHeatmap(true);
        void request('/api/market-status').then(setCloseState).catch(()=>{});
        if (sourceUpdated) { window.dispatchEvent(new Event('stock-lens-market-data-updated')); void onRefreshStock?.(); }
        void loadHistory(false);
        if (tab === "waterfall") void loadStarMap();
        if (tab === "ranking") { await loadAnomalySnapshot(false); window.dispatchEvent(new Event("stock-lens-anomaly-updated")); }
      } finally {
        setRefreshing(false);
      }
    })();
  };
  useEffect(() => {
    if (initialLoad.current) return;
    initialLoad.current = true;
    void Promise.all([load(false),loadHeatmap(false),loadStarMap()]).then(([ok])=>{if(ok)void loadHistory(false)});
  }, []);
  useEffect(() => {
    const check = async () => { if (document.visibilityState === 'visible') {
      try {
        const status=await request('/api/market-status');setCloseState(status);
        // Poll only small D1 metadata; download full snapshots when their generation changes.
        if(status.datasetStatus)setDatasetState(status.datasetStatus);
        if(flowRef.current && status.snapshotUpdatedAt===flowRef.current.fetchedAt && status.quoteRevision===heatmapRef.current?.quoteRevision && Date.now()-lastCheck.current<300_000)return;
        const ok=await load(false);
        if(ok){void loadHistory(false);void loadStarMap();void loadHeatmap(false);}
      }catch{}
    } };
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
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
  const rows = flow?.rows || [];
  const starView=!flow?.rows?.length?starFlow:sameMarketGeneration(starFlow,flow)?starFlow:flow;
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
            <div className="hub-refresh">
              <button disabled={refreshing} onClick={() => refreshFn.current()}>
                {refreshing ? "檢查官方來源，現有資料可繼續使用" : "↻ 強制重新整理"}
              </button>
              {flow && (
                <small>
                  資料日 {flow.date}
                  <br />
                  更新{" "}
                  {new Date(flow.fetchedAt).toLocaleString("zh-TW", {
                    timeZone: "Asia/Taipei",
                    hour12: false,
                  })}
                </small>
              )}
            </div>
          </div>
        )}
        <div className="market-close-status" role="status">
          {datasetState&&['twse','tpex'].map(m=><small key={m}>{m==='twse'?'TWSE':'TPEx'}：行情 {datasetState[m]?.quotes?.date||'尚未取得'}；法人 {datasetState[m]?.institutional?.date||'待官方發布'} · {datasetState[m]?.message||'等待官方資料'}</small>)}
          <span>資料日 {(tab==='today'?heatmap?.dataDate:flow?.date) || '尚未取得'}</span>
          {(flow?.fetchedAt || heatmap?.fetchedAt) && <span>更新時間 {new Date(flow?.fetchedAt || heatmap.fetchedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}</span>}
          <strong>{closeState ? closeStatusLabel(closeState.status) : '讀取市場狀態'}</strong>
          {closeState?.status==='PARTIAL' && <span>{closeState.coverage.twse?'TWSE 已完成；TPEx 等待官方資料':'TPEx 已完成；TWSE 等待官方資料'}</span>}
          {closeState?.checkedAt && <small>最後檢查 {new Date(closeState.checkedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}</small>}
          {closeState?.nextCheckAt && <small>下次檢查 {new Date(closeState.nextCheckAt).toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}</small>}
          {refreshInProgress && <small>已有更新工作執行中，先顯示有效快照</small>}
          {refreshing && <small>正在檢查官方來源；不會清除目前快照</small>}
        </div>
        {error && (
          <div className="hub-empty">
            {error}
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
            onRefresh={() => refreshFn.current()}
            refreshing={refreshing}
          />
        )}{" "}
        {!starFlow && !flow?.rows?.length && tab === "waterfall" && (
          <div className="hub-empty">
            <Activity className="spin" />
            正在整理最新法人資料…
          </div>
        )}
        {tab === "waterfall" && (starFlow || flow?.rows?.length) && (
          <FundFlowMap
            days={starView?.replay || []}
            frames={starView?.sectorFrames || []}
            rows={starView?.rows || []}
            date={starView?.date}
            source={starView?.source}
            fetchedAt={starView?.fetchedAt}
            historyLoading={historyLoading}
            historyTradingDates={starView?.historyTradingDates}
            periodFetcher={fetchPeriod}
            onPick={onAnalyze}
          />
        )}{" "}
        {tab === "ranking" && (
          <Ranking
            rows={rows}
            anomalies={flow?.anomalies || []}
            anomalyCoverage={flow?.anomalyCoverage}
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
                <button onClick={toggle}>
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
        <div className="hub-source">
          {tab === "today" && heatmap
            ? `${heatmap.source}；共 ${heatmap.count} 檔一般個股，方塊大小僅依成交值。低可信度分類統一列入「其他／待分類」。`
            : flow
              ? `${flow.source}；共解析 ${flow.count} 檔一般個股，已排除 ETF／ETN。未取得資料不填 0；當日未發布時保留最近有效交易日。`
              : "資料以來源最新完整交易日為準。"}
        </div>
      </section>
      <nav className="mobile-dock" style={{gridTemplateColumns:`repeat(${isTrialEmbed?5:4},minmax(0,1fr))`}} aria-label="主要功能">
        {(isTrialEmbed ? [...tabs, ["account", "我的", UserRound] as const] : tabs).map(([id, label, Icon]) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => choose(id)}
          >
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}

function Ranking({
  rows,
  anomalies,
  anomalyCoverage,
  historyDays,
  onPick,
}: {
  rows: any[];
  anomalies: any[];
  anomalyCoverage?: any;
  historyDays: number;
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
                  <b>{r.name}</b>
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
  if (!anomalySnapshotRequest) anomalySnapshotRequest = fetch(`/api/institutional-anomaly${force ? '?refresh=1' : ''}`, {cache: force ? 'no-store' : 'default'})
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
    window.addEventListener('stock-lens-anomaly-updated', update);
    return () => window.removeEventListener('stock-lens-anomaly-updated', update);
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
      <em>{index + 1}</em><span><b>{row.name}</b><small>{row.symbol} · {label}</small>
        <strong className={direction === 'buy' ? 'red' : 'green'}>{direction === 'buy' ? '🔥' : '⚠'} {label}異常{direction === 'buy' ? '買超' : '賣超'}</strong>
        <small>今日：{signed(row.netBuySell)} 股</small>
        <small>Z {signed(row.zScore, 2)}σ · 參與率 {row.participation?.toFixed(2) ?? '—'}%</small>
        <small>近5日 {row.continuity?.buyDays ?? '—'}買 / {row.continuity?.sellDays ?? '—'}賣</small>
      </span><div className="combo-values"><b>分數 {row.anomalyScore.toFixed(0)}</b><small>Anomaly Score</small></div>
    </button>)}</div>
    {!loading && !error && !ranked.length && <div className="rank-empty">{coverage?.eligible ? '目前沒有符合此法人與方向的異常訊號。' : '法人異常歷史資料建置中，目前資料不足，無法計算異常分數。'}</div>}
  </>;
}
