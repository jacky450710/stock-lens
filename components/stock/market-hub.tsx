"use client";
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
import { stockSummary } from "@/lib/stock-client-cache";

const fmt = (v: number) => (v / 1000).toLocaleString("zh-TW", {maximumFractionDigits:3});
let anomalyCache: { data: any; at: number } | null = null;
let anomalyPending: Promise<any> | null = null;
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
    [rankingSnapshot, setRankingSnapshot] = useState<any>(null),
    [rankingError, setRankingError] = useState(""),
    [starFlow, setStarFlow] = useState<any>(null),
    [heatmap, setHeatmap] = useState<any>(null),
    [error, setError] = useState(""),
    [watch, setWatch] = useState<string[]>([]),
    [refreshing, setRefreshing] = useState(false),
    [historyLoading, setHistoryLoading] = useState(false);
  const loading = useRef(false),
    historyBusy = useRef(false),
    starPending = useRef<Promise<void> | null>(null),
    starReadAt = useRef(0),
    starFlowRef = useRef<any>(null),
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
      if (savedStar?.historyComplete && savedStar?.rows?.length && savedStar?.sectorFrames?.length >= 10)
        { setStarFlow(savedStar); starFlowRef.current = savedStar; }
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
  async function request(path: string) {
    const token = await accessToken(),
      r = await fetch(path, {
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
      j = await r.json();
    if (!r.ok) throw Error(j.error || "籌碼資料暫時無法取得");
    return j;
  }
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
      if (!force && j.cacheStatus === "snapshot") {
        request("/api/market-flow?background=1")
          .then(async (fresh) => {
            saveSummary(fresh);
            await loadHeatmap(true);
          })
          .catch(() => {});
      }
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
  async function loadRanking(force=false) {
    if (!force && rankingSnapshot?.tradeDate && rankingSnapshot.tradeDate === flowRef.current?.institutionalDate) return;
    try {
      const snapshot=await request(`/api/institutional-anomaly${force?'?refresh=1':''}`);
      if(!snapshot.tradeDate||!Array.isArray(snapshot.dailyRows)||!Array.isArray(snapshot.records))throw Error('法人排行榜快照不完整');
      setRankingSnapshot(snapshot);
      setRankingError('');
    } catch(e:any) {
      setRankingSnapshot(null);
      setRankingError(e.message||'最新法人資料暫時無法核對');
    }
  }
  async function loadHeatmap(force = false) {
    try {
      const j = await request(
        `/api/market-heatmap${force ? "?rebuild=1" : ""}`,
      );
      setHeatmap(j);
      try {
        localStorage.setItem(
          "stock-lens-market-heatmap-v34-classification-v3",
          JSON.stringify(j),
        );
      } catch {}
      // The market-flow refresh owns this derived snapshot's refresh.
      // Rebuild only when a newer flow is already present.
      if (!force && flowRef.current?.date > j.dataDate) void loadHeatmap(true);
    } catch {}
  }
  function loadStarMap(): Promise<void> {
    if (starPending.current) return starPending.current;
    if (starFlowRef.current?.date && (!flowRef.current?.date || starFlowRef.current.date >= flowRef.current.date) && Date.now() - starReadAt.current < 300_000) return Promise.resolve();
    const task = (async () => { try {
      const j = await request('/api/star-map');
      if (!j.historyComplete || !j.rows?.length || !j.sectorFrames?.length) return;
      setStarFlow(j); starFlowRef.current = j; starReadAt.current = Date.now();
      try { localStorage.setItem('stock-lens-star-map-complete-v1', JSON.stringify(j)); } catch {}
      if (flowRef.current?.date && j.date >= flowRef.current.date) return;
      request('/api/star-map?background=1').then(fresh=>{
        if(fresh.historyComplete && fresh.rows?.length && fresh.sectorFrames?.length && fresh.date>=j.date){
          setStarFlow(fresh); starFlowRef.current = fresh;
          try { localStorage.setItem('stock-lens-star-map-complete-v1', JSON.stringify(fresh)); } catch {}
        }
      }).catch(()=>{});
    } catch {
      // Keep the last complete star map until the history snapshot is ready.
    } })().finally(() => { starPending.current = null; });
    starPending.current = task;
    return task;
  }
  async function loadHistory(force = false) {
    if (historyBusy.current || (!force && flowRef.current?.historyComplete))
      return;
    historyBusy.current = true;
    setHistoryLoading(true);
    try {
      const j = await request(
          `/api/market-flow?mode=history${force ? "&refresh=1" : ""}`,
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
          "stock-lens-market-history-v35-anomaly-v2",
          JSON.stringify(j),
        );
      } catch {}
      if (!force && j.cacheStatus === "snapshot") {
        request("/api/market-flow?mode=history&background=1")
          .then((fresh) => {
            const now = flowRef.current,
              merged = {
                ...fresh,
                rows: now?.rows || fresh.rows,
                date: now?.date || fresh.date,
                fetchedAt: now?.fetchedAt || fresh.fetchedAt,
              };
            setFlow(merged);
            flowRef.current = merged;
            try {
              localStorage.setItem(
              "stock-lens-market-history-v35-anomaly-v2",
                JSON.stringify(fresh),
              );
            } catch {}
          })
          .catch(() => {});
      }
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
      const stockRefresh = onRefreshStock?.();
      try {
        // The heatmap is derived from the market-flow snapshot. Refresh the
        // official TWSE/TPEx source first so it can never rebuild from the
        // previous trading day's snapshot during a forced refresh.
        const sourceUpdated = await load(true);
        if (sourceUpdated) await loadHeatmap(true);
        if (tab === "waterfall") await loadHistory(true);
        if (tab === "ranking") await loadRanking(true);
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
      if (!starFlowRef.current || (flowRef.current?.date && starFlowRef.current.date < flowRef.current.date) || Date.now() - starReadAt.current >= 300_000) void loadStarMap();
      if (!starFlow) void loadHistory(false);
    }
    if (tab === "ranking") void loadRanking(false);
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
                {refreshing ? "更新中…" : "↻ 強制重新整理"}
              </button>
              {flow && (
                <small>
                  資料日 {flow.date}
                  {flow.status==='official_data_pending'&&<> · {flow.requestedDate} 官方行情待發布</>}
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
            date={starFlow.date}
            source={starFlow.source}
            fetchedAt={starFlow.snapshotUpdatedAt || starFlow.fetchedAt}
            historyLoading={historyLoading}
            onPick={onAnalyze}
          />
        )}{" "}
        {tab === "ranking" && (
          <Ranking
            rows={rankingSnapshot?.dailyRows || []}
            snapshot={rankingSnapshot}
            error={rankingError}
            historyDays={0}
            onRefresh={()=>loadRanking(true)}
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
  snapshot,
  error,
  historyDays,
  onRefresh,
  onPick,
}: {
  rows: any[];
  snapshot: any;
  error: string;
  historyDays: number;
  onRefresh: () => Promise<void>;
  onPick: (id: string) => void;
}) {
  const [rankingView, setRankingView] = useState("institution");
  const [anomalyView, setAnomalyView] = useState<"institutional" | "trust">("institutional");
  const [anomalyDirection, setAnomalyDirection] = useState<"buy" | "sell">("buy");
  const [anomalyDataset,setAnomalyDataset]=useState<any>(() => {
    const hit=anomalyCache;
    return hit && hit.data?.dataDate === snapshot?.tradeDate ? hit.data : null;
  });
  const [anomalyError,setAnomalyError]=useState('');
  const [anomalyLoading,setAnomalyLoading]=useState(false);
  async function loadAnomalyDataset(force=false){
    const hit=anomalyCache;
    if (!force && hit && hit.data?.dataDate === snapshot?.tradeDate && Date.now() - hit.at < 300_000) {
      setAnomalyDataset(hit.data); setAnomalyLoading(false); return;
    }
    setAnomalyLoading(true);
    try {
      if (!anomalyPending) anomalyPending = (async () => {
        const response=await fetch('/api/institutional-anomaly?mode=phase10c',{cache:'no-store'});
        const next=await response.json();
        if(!response.ok||next.status!=='READY'||next.dataDate!==next.priceDataDate||
          !['abnormalBuy','abnormalSell','trustBuy','trustSell'].every(key=>Array.isArray(next[key])))
          throw Error('今日異常籌碼資料尚未驗證');
        return next;
      })().finally(()=>{anomalyPending=null});
      const next=await anomalyPending;
      if (next.dataDate !== snapshot?.tradeDate) throw Error('今日異常籌碼日期尚未一致');
      anomalyCache={data:next,at:Date.now()};
      setAnomalyDataset(next);setAnomalyError('');
    } catch(e:any){setAnomalyDataset(null);setAnomalyError(e.message||'今日異常籌碼資料尚未驗證')}
    finally{setAnomalyLoading(false)}
  }
  useEffect(()=>{if(snapshot?.tradeDate)void loadAnomalyDataset()},[snapshot?.tradeDate]);
  const [kind, setKind] = useState<
    "total" | "foreign" | "trust" | "dealer" | "combo"
  >("total");
  const [combo, setCombo] = useState<
    "sameBuy" | "sameSell" | "streakBuy" | "streakSell"
  >("sameBuy");
  useEffect(()=>{if(historyDays<5&&combo.startsWith('streak'))setCombo('sameBuy')},[historyDays,combo]);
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
      <div className="ranking-summary">法人資料日：<b>{snapshot?.tradeDate || '未取得'}</b>
        {snapshot?.checkedAt && <span> · 最後檢查：{new Date(snapshot.checkedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</span>}
      </div>
      {error && <div className="rank-empty" role="alert">{error}</div>}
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
        <EtfRanking onPick={onPick} />
      ) : rankingView === "anomaly" ? (
        <AnomalyRanking
          dataset={anomalyDataset}
          error={anomalyError}
          loading={anomalyLoading}
          onRefresh={()=>loadAnomalyDataset(true)}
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
                    ...(historyDays>=5 ? [["streakBuy", "連買"],["streakSell", "連賣"]] as const : []),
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
                    {r.id} · {r.market}
                    {r.changePct == null
                      ? "漲跌未取得"
                      : ` · ${r.changePct >= 0 ? "+" : ""}${r.changePct.toFixed(2)}%`}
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
                      {fmt(r.foreign)} 張
                    </b>
                    <b className={r.trust >= 0 ? "red" : "green"}>
                      投 {r.trust >= 0 ? "+" : ""}
                      {fmt(r.trust)} 張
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
          {!sorted.length && !error && (
            <div className="rank-empty">
              {snapshot ? `目前沒有符合「${labels[combo]}」條件的個股。` : '正在核對最新法人單日資料…'}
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

function AnomalyRanking({kind, direction, onKind, onDirection, onPick, dataset, error, loading, onRefresh}: any) {
  const ranked = kind==='trust'
    ? (direction==='buy' ? dataset?.trustBuy??[] : dataset?.trustSell??[])
    : (direction==='buy' ? dataset?.abnormalBuy??[] : dataset?.abnormalSell??[]);
  const visibleIds=ranked.slice(0,3).map((r:any)=>r.symbol).join(',');
  useEffect(()=>{const timer=window.setTimeout(()=>{for(const id of visibleIds.split(',').filter(Boolean))void stockSummary(id).catch(()=>{})},200);return()=>clearTimeout(timer)},[visibleIds]);
  return <>
    <div className="rank-tabs rank-tabs-scroll" role="group" aria-label="異常籌碼分類">
      {[['institutional', '法人異常'], ['trust', '投信異常']].map(([id, title]) => <button key={id} aria-pressed={kind === id} onClick={() => onKind(id)}>{title}</button>)}
    </div>
    <div className="combo-tabs" role="group" aria-label="異常方向">
      <button aria-pressed={direction === 'buy'} onClick={() => onDirection('buy')}>異常買超</button>
      <button aria-pressed={direction === 'sell'} onClick={() => onDirection('sell')}>異常賣超</button>
    </div>
    <button disabled={loading} onClick={onRefresh}>{loading ? '更新中…' : '↻ 更新法人異常資料'}</button>
    <div className="ranking-summary"><b>法人日：{dataset?.dataDate || '未取得'}</b>
      <span>行情日：{dataset?.priceDataDate || '未取得'} · 買超 {dataset?.buyCount ?? '—'} 檔 · 賣超 {dataset?.sellCount ?? '—'} 檔</span>
    </div>
    {!dataset && !error && <div className="rank-empty" role="status">正在核對最新法人資料…</div>}
    {error && <div className="rank-empty" role="alert">{error}</div>}
    <div className="rank-table anomaly-table">{ranked.map((row: any, index: number) => <button key={`${row.symbol}:${row.institutionalDataDate}`} onClick={() => onPick(row.symbol)}>
      <em>{index + 1}</em><span><b>{row.name}</b><small>{row.symbol} · {kind==='trust'?'投信觀察':'三大法人'} · {row.priceDataDate}</small>
        <strong className={row.direction === 'buy' ? 'red' : 'green'}>{row.direction === 'buy' ? '▲' : '▼'} 法人異常{row.direction === 'buy' ? '買超' : '賣超'}</strong>
        <small>合計 {signed(row.totalNet)} 股 · 外 {signed(row.foreignNet)} / 投 {signed(row.trustNet)} / 自 {signed(row.dealerNet)} 股</small>
        <small>收盤 {signed(row.close,2)} 元 · 漲跌 {signed(row.changePercent,2)}% · 成交 {signed(row.turnoverValue)} 元</small>
        <small>估算法人淨額 {signed(row.institutionalEstimatedAmount)} 元 · 參與率 {signed(row.participationRatio,2)}%</small>
        <small>訊號：{row.institutionalSignals.join('、')}{row.etfSignals.length?` · ${row.etfSignals.join('、')}`:''}</small>
        <small>依據：{row.reasons.join('；')}</small>
        <small>法人資料日 {row.institutionalDataDate} · 行情日 {row.priceDataDate}</small>
      </span><div className="combo-values"><b>{signed(row.signalStrength.absoluteParticipationPct,2)}%</b><small>同日參與率強度</small></div>
    </button>)}</div>
    {!loading && !error && dataset && !ranked.length && <div className="rank-empty">目前沒有符合此法人與方向的異常訊號。</div>}
  </>;
}
