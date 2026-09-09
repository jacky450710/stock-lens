"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChartNoAxesColumnIncreasing,
  GitBranch,
  House,
  Star,
} from "lucide-react";
import { EtfRanking } from "./etf-ranking";
import { FundFlowMap } from "./fund-flow-map";
import { MarketHeatmap } from "./market-heatmap";
import { accessToken } from "@/lib/supabase-client";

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
}: {
  data: any;
  onAnalyze: (id: string) => void;
  activeTab: string;
  onTabChange: (tab: string) => void;
}) {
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
          localStorage.getItem("stock-lens-market-flow-v22-market-v4") || "null",
        ),
        history = JSON.parse(
          localStorage.getItem("stock-lens-market-history-v22-market-v4") || "null",
        ),
        savedHeatmap = JSON.parse(
          localStorage.getItem("stock-lens-market-heatmap-v22") || "null",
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
          Number(localStorage.getItem("stock-lens-market-flow-at-v22-market-v4")) || 0;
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
      localStorage.setItem("stock-lens-market-flow-v22-market-v4", JSON.stringify(j));
      localStorage.setItem(
        "stock-lens-market-flow-at-v22-market-v4",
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
          "stock-lens-market-heatmap-v22",
          JSON.stringify(j),
        );
      } catch {}
      if (!force && j.cacheStatus === "snapshot")
        request("/api/market-heatmap?background=1")
          .then((fresh) => {
            setHeatmap(fresh);
            try {
              localStorage.setItem(
                "stock-lens-market-heatmap-v22",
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
          "stock-lens-market-history-v22-market-v4",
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
                "stock-lens-market-history-v22-market-v4",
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
    setRefreshing(true);
    void (async () => {
      try {
        // The heatmap is derived from the market-flow snapshot. Refresh the
        // official TWSE/TPEx source first so it can never rebuild from the
        // previous trading day's snapshot during a forced refresh.
        const sourceUpdated = await load(true);
        if (sourceUpdated) await loadHeatmap(true);
        if (tab === "waterfall") await loadHistory(true);
      } finally {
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
    if (tab === "waterfall") loadHistory(false);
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
      <nav className="mobile-dock" aria-label="主要功能">
        {tabs.map(([id, label, Icon]) => (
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
  historyDays,
  onPick,
}: {
  rows: any[];
  historyDays: number;
  onPick: (id: string) => void;
}) {
  const [rankingView, setRankingView] = useState("institution");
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
          aria-pressed={rankingView === "etf"}
          onClick={() => setRankingView("etf")}
        >
          ETF 個股動向
        </button>
      </div>
      {rankingView === "etf" ? (
        <EtfRanking />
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
