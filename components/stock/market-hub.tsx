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
import { anomalyCandidates } from "@/lib/institutional-anomaly";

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
}: {
  data: any;
  onAnalyze: (id: string) => void;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onRefreshStock?: () => Promise<void>;
}) {
  const isTrialEmbed = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("trialEmbed") === "1";
  useEffect(()=>{if(!isTrialEmbed)return;const navigate=(event:MessageEvent)=>{if(event.origin==='https://stock-lens-trial-jacky.jacky450710.chatgpt.site'&&event.source===window.parent&&event.data?.type==='stock-lens:navigate'&&tabs.some(t=>t[0]===event.data.tab))onTabChange(event.data.tab)};window.addEventListener('message',navigate);return()=>window.removeEventListener('message',navigate)},[isTrialEmbed,onTabChange]);
  const tab = activeTab,
    [flow, setFlow] = useState<any>(null),
    [heatmap, setHeatmap] = useState<any>(null),
    [error, setError] = useState(""),
    [watch, setWatch] = useState<string[]>([]),
    [refreshing, setRefreshing] = useState(false),
    [historyLoading, setHistoryLoading] = useState(false);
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
          localStorage.getItem("stock-lens-market-flow-v34-classification-v3") || "null",
        ),
        history = JSON.parse(
          localStorage.getItem("stock-lens-market-history-v34-classification-v3") || "null",
        ),
        savedHeatmap = JSON.parse(
          localStorage.getItem("stock-lens-market-heatmap-v34-classification-v3") || "null",
        );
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
      localStorage.setItem("stock-lens-market-flow-v34-classification-v3", JSON.stringify(j));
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
  async function loadHeatmap(force = false) {
    try {
      const j = await request(
        `/api/market-heatmap${force ? "?refresh=1" : ""}`,
      );
      setHeatmap(j);
      try {
        localStorage.setItem(
          "stock-lens-market-heatmap-v34-classification-v3",
          JSON.stringify(j),
        );
      } catch {}
      if (!force && j.cacheStatus === "snapshot")
        request("/api/market-heatmap?background=1")
          .then((fresh) => {
            setHeatmap(fresh);
            try {
              localStorage.setItem(
                "stock-lens-market-heatmap-v34-classification-v3",
                JSON.stringify(fresh),
              );
            } catch {}
          })
          .catch(() => {});
    } catch {}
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
      try {
        localStorage.setItem(
          "stock-lens-market-history-v34-classification-v3",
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
              "stock-lens-market-history-v34-classification-v3",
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
    // Heatmap paints from its compact snapshot first.  The 20-session anomaly
    // result is deliberately fetched after first interaction-ready paint.
    const timer = window.setTimeout(() => void loadHistory(false), 1200);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const refresh = () => refreshFn.current();
    window.addEventListener("stock-lens-force-refresh", refresh);
    return () =>
      window.removeEventListener("stock-lens-force-refresh", refresh);
  }, []);
  useEffect(() => {
    if (tab === "waterfall" || tab === "ranking") loadHistory(false);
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
      <section id="market-hub" className="market-hub">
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
        {!flow && tab !== "today" && tab !== "watch" && (
          <div className="hub-empty">
            <Activity className="spin" />
            正在整理最新法人資料…
          </div>
        )}
        {tab === "waterfall" && flow && (
          <FundFlowMap
            days={flow.replay || []}
            frames={flow.sectorFrames || []}
            rows={rows}
            date={flow.date}
            source={flow.source}
            fetchedAt={flow.fetchedAt}
            historyLoading={historyLoading}
            onPick={onAnalyze}
          />
        )}{" "}
        {tab === "ranking" && flow && (
          <Ranking
            rows={rows}
            anomalies={flow.anomalies || []}
            anomalyCoverage={flow.anomalyCoverage}
            historyDays={flow.historyDays || 1}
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
  const [anomalyView, setAnomalyView] = useState<"institutional" | "trust" | "coBuy" | "coSell">("institutional");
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
          rows={anomalies}
          coverage={anomalyCoverage}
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

function score(value: any) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
const signed = (value: any, digits = 0) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${value >= 0 ? "+" : ""}${value.toLocaleString("zh-TW", { maximumFractionDigits: digits })}`
    : "資料未取得";

function AnomalyRanking({
  rows,
  coverage,
  kind,
  direction,
  onKind,
  onDirection,
  onPick,
}: any) {
  const tabs: Array<[typeof kind, string]> = [
    ["institutional", "法人異常"],
    ["trust", "投信異常"],
    ["coBuy", "土洋同買"],
    ["coSell", "土洋同賣"],
  ];
  const co = kind === "coBuy" || kind === "coSell";
  const targetDirection = kind === "coBuy" ? "buy" : kind === "coSell" ? "sell" : direction;
  const field = kind === "institutional" ? "institutionalAnomalyScore" : kind === "trust" ? "trust" : kind;
  const ranked = [...rows]
    .filter((row) => {
      const a = row.anomaly;
      if (!a) return false;
      if (field === "trust") return anomalyCandidates(a, targetDirection, "trust").length > 0;
      if (field === "institutionalAnomalyScore") {
        return anomalyCandidates(a, targetDirection).length > 0;
      }
      if (kind === "coBuy") return a.coBuyScore !== null && a.foreign.net! > 0 && a.trust.net! > 0 && a.foreign.zScore! >= 0 && a.trust.zScore! >= 0;
      return a.coSellScore !== null && a.foreign.net! < 0 && a.trust.net! < 0 && a.foreign.zScore! <= 0 && a.trust.zScore! <= 0;
    })
    .sort((a, b) => {
      const av = field === "trust" ? score(a.anomaly.trust?.score) : score(a.anomaly[field]);
      const bv = field === "trust" ? score(b.anomaly.trust?.score) : score(b.anomaly[field]);
      return (bv || -1) - (av || -1);
    })
    .slice(0, 30);
  return <>
    <div className="rank-tabs rank-tabs-scroll" role="group" aria-label="異常籌碼分類">
      {tabs.map(([id, label]) => <button key={id} aria-pressed={kind === id} onClick={() => onKind(id)}>{label}</button>)}
    </div>
    {!co && <div className="combo-tabs" role="group" aria-label="異常方向"><button aria-pressed={direction === "buy"} onClick={() => onDirection("buy")}>異常買超</button><button aria-pressed={direction === "sell"} onClick={() => onDirection("sell")}>異常賣超</button></div>}
    <div className="ranking-summary"><b>法人日：{coverage?.institutionalDate || rows[0]?.institutionalDate || "未取得"}</b><span>行情日：{rows[0]?.quoteDate || "未取得"} · 已取得完整 20 日歷史 {coverage?.eligible ?? rows.length} 檔（上市 {coverage?.twse ?? 0}、上櫃 {coverage?.tpex ?? 0}）。</span></div>
    {!rows.length ? <div className="rank-empty">{coverage?.unavailableReason || "法人異常歷史資料建置中，資料不足時不顯示或以 0 補值。"}</div> : <div className="rank-table anomaly-table">{ranked.map((row: any, index: number) => {
      const a = row.anomaly, primary = kind === "trust" ? anomalyCandidates(a, targetDirection, "trust")[0]?.value : kind === "institutional" ? anomalyCandidates(a, targetDirection).sort((x, y) => (y.value.score || 0) - (x.value.score || 0))[0]?.value : null;
      const totalScore = kind === "trust" ? a.trust.score : kind === "institutional" ? primary?.score : a[field];
      const title = kind === "coBuy" ? (totalScore >= 85 ? "🟡🔥 強烈土洋同買" : "🟡 土洋同買") : kind === "coSell" ? (totalScore >= 85 ? "🔴⚠ 強烈土洋同賣" : "🔴 土洋同賣") : kind === "trust" ? (targetDirection === "buy" ? "🔥 投信異常買超" : "⚠ 投信異常賣超") : (targetDirection === "buy" ? "🔥 法人異常買超" : "⚠ 法人異常賣超");
      const continuity = kind === "trust" ? a.trust.continuity5D : primary?.continuity5D;
      const syncDays = Math.min(a.foreign.continuity5D[targetDirection === "buy" ? "buyDays" : "sellDays"], a.trust.continuity5D[targetDirection === "buy" ? "buyDays" : "sellDays"]);
      const primaryName = primary === a.foreign ? "外資" : primary === a.trust ? "投信" : "自營商";
      return <button key={`${row.id}-${kind}-${targetDirection}`} onClick={() => onPick(row.id)}><em>{index + 1}</em><span><b>{row.name}</b><small>{row.id} · {row.changePct === null ? "漲跌未取得" : `${row.changePct >= 0 ? "+" : ""}${row.changePct.toFixed(2)}%`}</small><strong className={targetDirection === "buy" ? "red" : "green"}>{title}</strong><small>今日：{kind === "trust" || kind === "institutional" ? `${primaryName} ${signed(primary?.net)}` : `外 ${signed(a.foreign.net)} · 投 ${signed(a.trust.net)}`}</small><small>{kind === "coBuy" || kind === "coSell" ? `外資 ${a.foreign.score?.toFixed(0) ?? "—"} · 投信 ${a.trust.score?.toFixed(0) ?? "—"} · 同步 ${syncDays} / 5` : `Z ${primary?.zScore?.toFixed(2) ?? "—"}σ · 參與率 ${primary?.participationRate?.toFixed(2) ?? "—"}% · 近5日 ${signed(continuity?.cumulative)}`}</small></span><div className="combo-values"><b>分數 {totalScore?.toFixed(0) ?? "—"}</b><small>{kind === "coBuy" ? "Co-Buy" : kind === "coSell" ? "Co-Sell" : "Anomaly"}</small></div></button>;
    })}</div>}
    {rows.length > 0 && !ranked.length && <div className="rank-empty">目前資料不足以形成此方向的異常訊號。</div>}
  </>;
}
