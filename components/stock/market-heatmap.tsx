"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { primaryAnomalySignal } from "@/lib/institutional-anomaly";

type Stock = {
  symbol: string;
  name: string;
  turnoverValue: number;
  changePercent: number;
  primarySector: string;
  theme: string;
  classificationConfidence: "High" | "Medium" | "Low";
};
type Rect<T> = { item: T; x: number; y: number; width: number; height: number };
type Weighted<T> = { item: T; weight: number };
type Filter = { id: string; label: string; matches: (stock: Stock) => boolean };

export function binaryTreemap<T>(
  items: Weighted<T>[],
  x: number,
  y: number,
  width: number,
  height: number,
): Rect<T>[] {
  if (!items.length || width <= 0 || height <= 0) return [];
  if (items.length === 1) return [{ item: items[0].item, x, y, width, height }];
  const total = items.reduce((s, v) => s + v.weight, 0);
  let sum = 0,
    cut = 1;
  for (let i = 0; i < items.length - 1; i++) {
    sum += items[i].weight;
    if (sum >= total / 2) {
      cut = i + 1;
      break;
    }
  }
  const a = items.slice(0, cut),
    b = items.slice(cut),
    aw = a.reduce((s, v) => s + v.weight, 0),
    ratio = total ? aw / total : 0.5;
  return width >= height
    ? [
        ...binaryTreemap(a, x, y, width * ratio, height),
        ...binaryTreemap(b, x + width * ratio, y, width * (1 - ratio), height),
      ]
    : [
        ...binaryTreemap(a, x, y, width, height * ratio),
        ...binaryTreemap(b, x, y + height * ratio, width, height * (1 - ratio)),
      ];
}
const amount = (v: number) =>
  `${(v / 1e8).toLocaleString("zh-TW", { maximumFractionDigits: v >= 1e10 ? 0 : 1 })}億`;
export const heatmapTileThreshold = (mobile: boolean, marketTurnover: number) => ({
  minTileArea: mobile ? 1300 : 950,
  minTurnoverShare: mobile ? 0.0018 : 0.0008,
  minTurnoverValue: mobile ? 350_000_000 : 180_000_000,
  marketTurnover,
});
export const tone = (v: number) =>
  v <= -5
    ? "down-5"
    : v <= -3
      ? "down-3"
      : v <= -1
        ? "down-1"
        : v < 1
          ? "flat"
          : v < 3
            ? "up-1"
            : v < 5
              ? "up-3"
              : "up-5";
const named = new Set([
  "半導體",
  "AI",
  "電子零組件",
  "PCB與材料",
  "電腦周邊",
  "光通訊",
  "金融",
  "航運物流",
  "生技醫療",
  "電力與能源",
]);
export const heatmapFilters: Filter[] = [
  { id: "all", label: "全部市場", matches: () => true },
  {
    id: "semiconductor",
    label: "半導體",
    matches: (s) => s.primarySector === "半導體",
  },
  {
    id: "ai",
    label: "AI",
    matches: (s) => s.primarySector === "AI" || s.theme.includes("AI"),
  },
  {
    id: "components",
    label: "電子零組件",
    matches: (s) => s.primarySector === "電子零組件",
  },
  { id: "pcb", label: "PCB", matches: (s) => s.primarySector === "PCB與材料" },
  {
    id: "computer",
    label: "電腦週邊",
    matches: (s) => s.primarySector === "電腦周邊",
  },
  {
    id: "optical",
    label: "光通訊",
    matches: (s) => s.primarySector === "光通訊",
  },
  { id: "finance", label: "金融", matches: (s) => s.primarySector === "金融" },
  {
    id: "shipping",
    label: "航運",
    matches: (s) => s.primarySector === "航運物流",
  },
  {
    id: "biotech",
    label: "生技醫療",
    matches: (s) => s.primarySector === "生技醫療",
  },
  {
    id: "power",
    label: "重電／綠能",
    matches: (s) => s.primarySector === "電力與能源",
  },
  {
    id: "other",
    label: "其他／待分類",
    matches: (s) =>
      s.classificationConfidence === "Low" || !named.has(s.primarySector),
  },
];

export function MarketHeatmap({
  snapshot,
  onPick,
  onRefresh,
  refreshing = false,
  anomalies = [],
}: {
  snapshot: any;
  onPick: (id: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  anomalies?: any[];
}) {
  const host = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState(900),
    [mobile, setMobile] = useState(false),
    [expanded, setExpanded] = useState(false),
    [filter, setFilter] = useState("all");
  useEffect(() => {
    const media = matchMedia("(max-width:760px)"),
      sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!host.current) return;
    const obs = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    obs.observe(host.current);
    return () => obs.disconnect();
  }, []);
  const height = mobile ? (expanded ? 920 : 560) : expanded ? 900 : 610,
    limit = mobile ? (expanded ? 140 : 36) : expanded ? 260 : 50;
  const anomalyBySymbol = useMemo(() => new Map(anomalies.map((row: any) => [String(row.id), primaryAnomalySignal(row.anomaly)])), [anomalies]);
  const groups = useMemo(() => {
    const active = heatmapFilters.find((f) => f.id === filter)!,
      all = ((snapshot?.stocks || []) as Stock[]).filter(active.matches),
      marketTurnover = all.reduce((sum, stock) => sum + stock.turnoverValue, 0),
      threshold = heatmapTileThreshold(mobile, marketTurnover),
      chosen = [...all]
        .sort((a, b) => b.turnoverValue - a.turnoverValue)
        .filter(
          (stock) =>
            stock.turnoverValue >= threshold.minTurnoverValue &&
            stock.turnoverValue / Math.max(1, marketTurnover) >=
              threshold.minTurnoverShare,
        )
        .slice(0, limit),
      map = new Map<string, { stocks: Stock[]; total: number }>();
    for (const s of all) {
      const key =
        s.classificationConfidence === "Low"
          ? "其他／待分類"
          : s.primarySector || "其他／待分類";
      const group = map.get(key) || { stocks: [], total: 0 };
      group.total += s.turnoverValue;
      map.set(key, group);
    }
    for (const s of chosen) {
      const key =
        s.classificationConfidence === "Low"
          ? "其他／待分類"
          : s.primarySector || "其他／待分類";
      const group = map.get(key);
      if (group) group.stocks.push(s);
    }
    return [...map]
      .filter(([, group]) => group.stocks.length > 0)
      .map(([name, group]) => ({
        name,
        stocks: group.stocks,
        // Hidden tiles remain part of the group and market totals; they are only
        // omitted from the mobile rendering pass.
        total: group.total,
      }))
      .sort((a, b) => b.total - a.total);
  }, [snapshot, limit, filter, mobile]);
  const groupRects = useMemo(
    () =>
      binaryTreemap(
        groups.map((g) => ({ item: g, weight: g.total })),
        0,
        0,
        width,
        height,
      ),
    [groups, width, height],
  );
  return (
    <div className="market-heatmap-card">
      <div className="heatmap-title">
        <div>
          <span>MARKET HEATMAP</span>
          <h3>📊 今日成交值熱力圖</h3>
          <p>方塊大小＝成交值｜顏色＝當日漲跌幅</p>
        </div>
        <div>
          <button
            className="heatmap-refresh"
            disabled={refreshing}
            onClick={() =>
              onRefresh?.() ||
              window.dispatchEvent(new Event("stock-lens-force-refresh"))
            }
          >
            {refreshing ? "更新中…" : "↻ 強制重新整理"}
          </button>
          <b>資料日期 {snapshot.dataDate}</b>
          {snapshot.institutionalDate&&snapshot.institutionalDate!==snapshot.dataDate&&<span>法人資料日 {snapshot.institutionalDate}</span>}
          <span>
            最後檢查{" "}
            {new Date(snapshot.checkedAt||snapshot.fetchedAt).toLocaleString("zh-TW", {
              timeZone: "Asia/Taipei",
              hour12: false,
            })}
          </span>
          <small>資料來源 {snapshot.source}</small>
        </div>
      </div>
      <div className="heatmap-filters" role="group" aria-label="產業快速篩選">
        {heatmapFilters.map((f) => (
          <button
            key={f.id}
            aria-pressed={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              setExpanded(false);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {groups.length ? (
        <div ref={host} className="heatmap-canvas" style={{ height }}>
          {groupRects.map((gr) => {
            const header = gr.height > 90 ? 28 : 0,
              pad = 3,
              inside = binaryTreemap(
                gr.item.stocks.map((s) => ({
                  item: s,
                  weight: s.turnoverValue,
                })),
                gr.x + pad,
                gr.y + header + pad,
                Math.max(0, gr.width - pad * 2),
                Math.max(0, gr.height - header - pad * 2),
              );
            return (
              <div
                key={gr.item.name}
                className="heatmap-group"
                style={{
                  left: gr.x,
                  top: gr.y,
                  width: gr.width,
                  height: gr.height,
                }}
              >
                {header > 0 && (
                  <div className="heatmap-group-name">
                    <b>{gr.item.name}</b>
                    <span>成交值 {amount(gr.item.total)}</span>
                  </div>
                )}
                {inside.map((r) => {
                  const area = r.width * r.height,
                    minArea = heatmapTileThreshold(mobile, 0).minTileArea,
                    large = area > 10500 && r.width > 100 && r.height > 72,
                    medium = area > 4400 && r.width > 62 && r.height > 48,
                    small = area > 1600 && r.width > 38 && r.height > 28;
                  if (area < minArea) return null;
                  const signal = anomalyBySymbol.get(String(r.item.symbol));
                  return (
                    <button
                      key={r.item.symbol}
                      className={`heatmap-stock ${tone(r.item.changePercent)}`}
                      style={{
                        left: r.x - gr.x,
                        top: r.y - gr.y,
                        width: Math.max(0, r.width - 2),
                        height: Math.max(0, r.height - 2),
                      }}
                      onClick={() => onPick(r.item.symbol)}
                      aria-label={`${r.item.symbol} ${r.item.name}，成交值 ${amount(r.item.turnoverValue)}，漲跌幅 ${r.item.changePercent.toFixed(2)}%`}
                    >
                      <b>{r.item.symbol}</b>
                      {small && <strong>{r.item.name}</strong>}
                      {medium && <span>{amount(r.item.turnoverValue)}</span>}
                      {medium && signal && <small className={`heatmap-anomaly ${signal.side === "buy" ? "heatmap-anomaly-buy" : "heatmap-anomaly-sell"}`}>{signal.label}</small>}
                      {large && (
                        <em>
                          {r.item.changePercent >= 0 ? "+" : ""}
                          {r.item.changePercent.toFixed(2)}%
                        </em>
                      )}
                      {!large && small && (
                        <em>
                          {r.item.changePercent >= 0 ? "+" : ""}
                          {r.item.changePercent.toFixed(1)}%
                        </em>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="heatmap-empty">目前篩選沒有可用的股票資料。</div>
      )}
      <div className="heatmap-footer">
        <div className="heatmap-legend">
          <i className="down-5" />
          <span>-5%</span>
          <i className="down-3" />
          <span>-3%</span>
          <i className="down-1" />
          <span>-1%</span>
          <i className="flat" />
          <span>0%</span>
          <i className="up-1" />
          <span>+1%</span>
          <i className="up-3" />
          <span>+3%</span>
          <i className="up-5" />
          <span>+5%</span>
        </div>
        <button onClick={() => setExpanded((v) => !v)}>
          {expanded ? "收合熱力圖" : "查看完整熱力圖"} →
        </button>
      </div>
    </div>
  );
}
