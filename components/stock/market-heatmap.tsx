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
  tags?:string[];
  classificationConfidence: "High" | "Medium" | "Low";
};
type Filter = { id: string; label: string; matches: (stock: Stock) => boolean };
import {binaryTreemap,heatmapTileThreshold,heatmapLayout,tileTier} from '@/lib/heatmap-layout';
export {binaryTreemap,heatmapTileThreshold};
const amount = (v: number) =>
  `${(v / 1e8).toLocaleString("zh-TW", { maximumFractionDigits: v >= 1e10 ? 0 : 1 })}億`;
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
    matches: (s) => s.primarySector === "AI" || s.tags?.includes("AI")===true,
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
    if (!host.current) return;
    const obs = new ResizeObserver(([e]) => {setWidth(e.contentRect.width);setMobile(e.contentRect.width<=760)});
    obs.observe(host.current);
    return () => obs.disconnect();
  }, []);
  const height = mobile ? (expanded ? 920 : 620) : expanded ? 900 : 610;
  const anomalyBySymbol = useMemo(() => new Map(anomalies.map((row: any) => [String(row.id), primaryAnomalySignal(row.anomaly)])), [anomalies]);
  const layout = useMemo(()=>heatmapLayout((snapshot?.stocks||[]).filter(heatmapFilters.find(f=>f.id===filter)!.matches),width,height,mobile,expanded),[snapshot,filter,width,height,mobile,expanded]);
  const groupRects=layout.groups,groups=groupRects;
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
          {snapshot.status==='official_data_pending'&&<span role="status">{snapshot.dataDate >= snapshot.requestedDate
            ? `部分官方來源尚待同步；顯示已取得的 ${snapshot.dataDate} 快照`
            : `${snapshot.requestedDate} 官方行情尚未完整發布；仍顯示 ${snapshot.dataDate} 資料`}</span>}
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
            const header=gr.header,inside=gr.tiles;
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
                  <div className="heatmap-group-name" title={`${gr.item.name} 成交值 ${amount(gr.item.total)}`} style={{height:header}}>
                    <b>{gr.item.name}</b>
                    {gr.width>180&&<span>成交值 {amount(gr.item.total)}</span>}
                  </div>
                )}
                {inside.map((r) => {
                  const tier=tileTier(r.width,r.height,r.item.name),large=tier==='large',medium=tier==='medium';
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
                      {(large||medium) && <strong>{r.item.name}</strong>}
                      {large && <span>{amount(r.item.turnoverValue)}</span>}
                      {large && r.height>148 && signal && <small className={`heatmap-anomaly ${signal.side === "buy" ? "heatmap-anomaly-buy" : "heatmap-anomaly-sell"}`}>{signal.label}</small>}
                      {large && (
                        <em>
                          {r.item.changePercent >= 0 ? "+" : ""}
                          {r.item.changePercent.toFixed(2)}%
                        </em>
                      )}
                      {!large && (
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
