"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { primaryAnomalySignal, type InstitutionalAnomaly } from "@/lib/institutional-anomaly";

type Stock = {
  symbol: string;
  name: string;
  turnoverValue: number;
  volume?: number | null;
  changePercent: number;
  primarySector: string;
  theme: string;
  subSector?: string;
  tags?:string[];
  classificationConfidence: "High" | "Medium" | "Low";
};
type HeatmapSnapshot = {stocks:Stock[];dataDate:string;institutionalDate?:string;status?:string;requestedDate?:string;checkedAt?:string;fetchedAt:string;source:string;count:number};
type Filter = { id: string; label: string; matches: (stock: Stock) => boolean };
import {binaryTreemap,heatmapTileThreshold,heatmapLayout,tileTier} from '@/lib/heatmap-layout';
export {binaryTreemap,heatmapTileThreshold};
const amount = (v: number) =>
  `${(v / 1e8).toLocaleString("zh-TW", { maximumFractionDigits: v >= 1e10 ? 0 : 1 })}億`;
// Choose text only after turnover has fixed the rectangle. Keep the existing
// 14px label font and leave the treemap geometry untouched.
function tileLabels(width: number, height: number, name: string, tier: ReturnType<typeof tileTier>) {
  const inset = tier === 'tiny' || tier === 'none' ? 6 : 14;
  const nameWidth = [...name].reduce((sum, char) => sum + (/[^\u0000-\u007f]/.test(char) ? 14 : 9), 0);
  const showName = width - 2 >= nameWidth + inset && height - 2 >= (tier === 'tiny' || tier === 'none' ? 24 : 30);
  const showCode = showName
    ? (tier === 'large' || tier === 'medium' || (height >= 52 && width >= 62))
    : width >= 52 && height >= 28;
  return {showName,showCode};
}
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
    matches: (s) => s.classificationConfidence !== "Low" && (s.primarySector === "AI" || s.tags?.includes("AI")===true),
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
  snapshot: HeatmapSnapshot;
  onPick: (id: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  anomalies?: {id:string;anomaly:InstitutionalAnomaly|null}[];
}) {
  const host = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState(900),
    [mobile, setMobile] = useState(false),
    [expanded, setExpanded] = useState(false),
    [filter, setFilter] = useState("all"),
    [limit, setLimit] = useState<50 | 100 | 200 | 'all'>(200),
    [activeTile, setActiveTile] = useState<string | null>(null),
    [showSmallList, setShowSmallList] = useState(false),
    [restored, setRestored] = useState(false);
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = JSON.parse(sessionStorage.getItem('stock-lens-heatmap-view') || '{}');
        if (heatmapFilters.some(f => f.id === saved.filter)) setFilter(saved.filter);
        if ([50, 100, 200, 'all'].includes(saved.limit)) setLimit(saved.limit);
        if (saved.expanded === true) setExpanded(true);
      } catch { /* Keep the default view if storage is unavailable. */ }
      setRestored(true);
    });
  }, []);
  useEffect(() => {
    if (restored) try { sessionStorage.setItem('stock-lens-heatmap-view', JSON.stringify({filter,limit,expanded})); } catch { /* Optional state persistence. */ }
  }, [filter,limit,expanded,restored]);
  useEffect(() => {
    if (!host.current) return;
    const obs = new ResizeObserver(([e]) => {setWidth(e.contentRect.width);setMobile(e.contentRect.width<=760)});
    obs.observe(host.current);
    return () => obs.disconnect();
  }, []);
  const allStocks = snapshot.stocks;
  const filteredStocks = useMemo(() => allStocks.filter(heatmapFilters.find(f=>f.id===filter)!.matches),[allStocks,filter]);
  const count = expanded ? (limit === 'all' ? filteredStocks.length : Math.min(limit,filteredStocks.length)) : Math.min(mobile ? 60 : 80,filteredStocks.length);
  const height = expanded ? Math.max(mobile?1100:900,Math.min(30000,count*(mobile?28:15))) : mobile ? 1100 : 900;
  const anomalyBySymbol = useMemo(() => new Map(anomalies.map(row => [String(row.id), primaryAnomalySignal(row.anomaly)])), [anomalies]);
  const layout = useMemo(()=>heatmapLayout(filteredStocks,width,height,mobile,expanded,expanded?limit:mobile?60:80,allStocks),[filteredStocks,width,height,mobile,expanded,limit,allStocks]);
  const groupRects=layout.groups,groups=groupRects;
  const unlabeled = useMemo(()=>expanded?groups.flatMap(g=>g.tiles.filter(r=>{
    const labels=tileLabels(r.width,r.height,r.item.name,tileTier(r.width,r.height,r.item.name));
    return !labels.showName&&!labels.showCode;
  }).map(r=>r.item)):[],[expanded,groups]);
  const detail = activeTile ? allStocks.find(s=>s.symbol===activeTile) : null;
  const detailText = (s: Stock) => `${s.symbol} ${s.name}｜${s.primarySector}${s.subSector ? `／${s.subSector}` : ''}｜成交值 ${amount(s.turnoverValue)}｜漲跌幅 ${s.changePercent.toFixed(2)}%｜成交量 ${s.volume?.toLocaleString('zh-TW') ?? '—'} 股｜資料日期 ${snapshot.dataDate}`;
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
          {snapshot.status==='official_data_pending'&&<span role="status">{snapshot.dataDate >= (snapshot.requestedDate || snapshot.dataDate)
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
              setActiveTile(null);
              setShowSmallList(false);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {expanded && <div className="heatmap-count" role="group" aria-label="顯示數量">
        <span>顯示數量</span>
        {([50,100,200,'all'] as const).map(value=><button key={value} aria-pressed={limit===value} onClick={()=>{setLimit(value);setActiveTile(null);setShowSmallList(false)}}>{value==='all'?'全部':value}</button>)}
        <small>顯示 {layout.visibleCount} / {layout.includedCount} 檔</small>
      </div>}
      {groups.length ? (
        <div ref={host} className={`heatmap-canvas${expanded?' heatmap-canvas-full':''}`} style={{ height }}>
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
                  const {showName,showCode}=tileLabels(r.width,r.height,r.item.name,tier);
                  const signal = anomalyBySymbol.get(String(r.item.symbol));
                  return (
                    <button
                      key={r.item.symbol}
                      className={`heatmap-stock tier-${tier} ${tone(r.item.changePercent)}`}
                      style={{
                        left: r.x - gr.x,
                        top: r.y - gr.y,
                        width: Math.max(0, r.width - 2),
                        height: Math.max(0, r.height - 2),
                      }}
                      onClick={() => {
                        if (window.matchMedia('(hover: none)').matches && activeTile !== r.item.symbol) setActiveTile(r.item.symbol);
                        else {setActiveTile(null);onPick(r.item.symbol)}
                      }}
                      aria-label={detailText(r.item)}
                      title={detailText(r.item)}
                    >
                      {showName && <strong>{r.item.name}</strong>}
                      {showCode && <b>{r.item.symbol}</b>}
                      {large && <span>{amount(r.item.turnoverValue)}</span>}
                      {large && r.height>148 && signal && <small className={`heatmap-anomaly ${signal.side === "buy" ? "heatmap-anomaly-buy" : "heatmap-anomaly-sell"}`}>{signal.label}</small>}
                      {large && (
                        <em>
                          {r.item.changePercent >= 0 ? "+" : ""}
                          {r.item.changePercent.toFixed(2)}%
                        </em>
                      )}
                      {medium && (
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
      {expanded && unlabeled.length>0 && <div className="heatmap-small-list">
        <button className="heatmap-small-list-toggle" aria-expanded={showSmallList} onClick={()=>setShowSmallList(v=>!v)}>極小方塊明細 {unlabeled.length} 檔 {showSmallList?'收合':'展開'} ▾</button>
        {showSmallList && <div className="heatmap-small-list-rows">{unlabeled.map(s=><button key={s.symbol} title={detailText(s)} onClick={()=>setActiveTile(s.symbol)}><b>{s.symbol} {s.name}</b><span>{s.primarySector} · {amount(s.turnoverValue)}</span></button>)}</div>}
      </div>}
      {detail && <div className="heatmap-tile-tooltip" role="dialog" aria-label="股票完整資訊">
        <button className="heatmap-tooltip-close" aria-label="關閉股票資訊" onClick={()=>setActiveTile(null)}>×</button>
        <b>{detail.symbol} {detail.name}</b>
        <span>{detail.primarySector}{detail.subSector ? `／${detail.subSector}` : ''}</span>
        <span>成交值 {amount(detail.turnoverValue)} · 漲跌幅 {detail.changePercent.toFixed(2)}%</span>
        <span>成交量 {detail.volume?.toLocaleString('zh-TW') ?? '—'} 股 · 資料日期 {snapshot.dataDate}</span>
        <button onClick={()=>{setActiveTile(null);onPick(detail.symbol)}}>查看個股分析 →</button>
      </div>}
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
        <button onClick={() => {setExpanded((v) => !v);setActiveTile(null);setShowSmallList(false)}}>
          {expanded ? "收合熱力圖" : "查看完整熱力圖"} →
        </button>
      </div>
    </div>
  );
}
