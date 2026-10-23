"use client";
import {safeFlowTime,flowStatusLine} from '@/lib/flow-presentation';
import {reclassifyRows} from '@/lib/classification-snapshot';
import {INDUSTRY_FILTERS,matchesIndustry} from '@/lib/industry-classification';
import {topSectorStocks,sectorCandidates,mergeDatedRows} from "@/lib/sector-leaders";
import {chineseStockName} from "@/lib/stock-display";
import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  Play,
  Table2,
  Orbit,
} from "lucide-react";
import {buildSectorSnapshots,type SectorSnapshotFrame } from "@/lib/sector-snapshot";
import {
  assessInstitutionalResonance,
  resonanceClass,
  type InstitutionalAmounts,
  type Resonance,
  type ResonanceKind,
} from "@/lib/institutional-resonance";

type Investor = "total" | "foreign" | "trust" | "dealer";
type FlowRow = {
  id: string;
  name: string;
  industry: string;
  majorIndustry?: string;
  fundTheme?: string;
  segment?: string;
  classificationConfidence?: "High" | "Medium" | "Low";
  market?: string;
  business?: string | null;
  themeSource?: string | null;
  foreign: number;
  trust: number;
  dealer: number;
  total: number;
  close?: number | null;
  changePct?: number | null;
  volume?: number | null;
  turnover?: number | null;
};
type Day = { date: string; rows: FlowRow[] };
type Sector = {
  name: string;
  major: string;
  theme: string;
  rows: FlowRow[];
  flows?: Record<Investor, number>;
  netShares: number;
  netAmount: number;
  turnover: number;
  strength: number;
  acceleration: number;
  breadth: number;
  positive: number;
  count: number;
  activity: number;
  hotScore: number;
  x: number;
  y: number;
  size: number;
  quadrant: string;
  resonance?: Resonance;
  amounts?: InstitutionalAmounts;
  recentAmounts?: InstitutionalAmounts[];
};
const investorLabels: Record<Investor, string> = {
  total: "三大法人",
  foreign: "外資",
  trust: "投信",
  dealer: "自營商",
};
const periods = [1, 5, 10, 20] as const;
const money = (n: number) =>
  `${n >= 0 ? "+" : "−"}${Math.abs(n).toLocaleString("zh-TW", { maximumFractionDigits: 1 })}億`;
const pct = (n: number) =>
  `${n >= 0 ? "+" : ""}${n.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}%`;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const bubbleDiameter = (size: number, mobile: boolean) =>
  mobile ? clamp(40 + ((size - 38) * 56) / 27, 40, 96) : size * 2;
const hierarchy = (r: FlowRow) => ({
  major: r.majorIndustry || r.industry.split("／")[0] || "其他",
  theme: r.fundTheme || r.industry.split("／")[0] || "其他",
  segment:
    r.segment || r.industry.split("／").slice(1).join("／") || r.industry,
});
const field = (r: FlowRow, k: Investor) => Number(r[k]) || 0;
const price = (r: FlowRow) => Number(r.close) || 0;
const rowTurnover = (r: FlowRow) =>
  Number(r.turnover) || (Number(r.volume) || 0) * price(r);
const resonanceFilters: { id: "all" | ResonanceKind; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "collaboration", label: "🟡 土洋合作" },
  { id: "foreign", label: "🔵 外資主導" },
  { id: "trust", label: "🟠 投信主導" },
  { id: "dealer", label: "🟣 自營主導" },
  { id: "abandon", label: "🔴 三大棄守" },
];
const amountsFromRows = (sector: Sector): InstitutionalAmounts => ({
  foreign:
    sector.rows.reduce(
      (sum, r: any) =>
        sum + Number(r._periodFlows?.foreign ?? r.foreign) * price(r),
      0,
    ) / 1e8,
  trust:
    sector.rows.reduce(
      (sum, r: any) =>
        sum + Number(r._periodFlows?.trust ?? r.trust) * price(r),
      0,
    ) / 1e8,
  dealer:
    sector.rows.reduce(
      (sum, r: any) =>
        sum + Number(r._periodFlows?.dealer ?? r.dealer) * price(r),
      0,
    ) / 1e8,
});
const stockResonance = (r: any) => {
  const p = price(r),
    turnover = rowTurnover(r) / 1e8,
    amounts = {
      foreign: (Number(r._periodFlows?.foreign ?? r.foreign) * p) / 1e8,
      trust: (Number(r._periodFlows?.trust ?? r.trust) * p) / 1e8,
      dealer: (Number(r._periodFlows?.dealer ?? r.dealer) * p) / 1e8,
    },
    sync = Math.max(
      0,
      Math.min(Number(r.foreignStreak) || 0, Number(r.trustStreak) || 0, 5),
    ),
    recent = Array.from({ length: Math.max(1, sync) }, () => amounts);
  return assessInstitutionalResonance(amounts, turnover, recent);
};

function sectorFrame(
  days: Day[],
  end: number,
  period: number,
  kind: Investor,
  majorFilter: string,
) {
  if(end+1<period)return [];
  const picked = days.slice(Math.max(0, end - period + 1), end + 1),
    members = new Map<
      string,
      { row: FlowRow; net: number; flows: Record<Investor, number> }
    >();
  for (const day of picked)
    for (const r of day.rows) {
      if (r.classificationConfidence === "Low" || r.segment === "待分類")
        continue;
      const h = hierarchy(r);
      if (majorFilter !== "全部" && h.major !== majorFilter) continue;
      const old = members.get(r.id) || {
        row: r,
        net: 0,
        flows: { total: 0, foreign: 0, trust: 0, dealer: 0 },
      };
      old.row = { ...old.row, ...r };
      old.net += field(r, kind);
      for (const k of Object.keys(old.flows) as Investor[])
        old.flows[k] += field(r, k);
      members.set(r.id, old);
    }
  const groups = new Map<
    string,
    {
      major: string;
      theme: string;
      members: Map<
        string,
        { row: FlowRow; net: number; flows: Record<Investor, number> }
      >;
    }
  >();
  for (const m of members.values()) {
    const h = hierarchy(m.row),
      g = groups.get(h.segment) || {
        major: h.major,
        theme: h.theme,
        members: new Map(),
      };
    g.members.set(m.row.id, m);
    groups.set(h.segment, g);
  }
  return [...groups].map(([name, g]) => {
    const ms = [...g.members.values()],
      netShares = ms.reduce((s, m) => s + m.net, 0),
      netAmount = ms.reduce((s, m) => s + m.net * price(m.row), 0) / 1e8,
      turnover =
        (ms.reduce((s, m) => s + rowTurnover(m.row), 0) *
          Math.max(1, picked.length)) /
        1e8,
      positive = ms.filter((m) => m.net > 0).length,
      count = ms.filter((m) => m.net !== 0).length,
      breadth = count ? (positive / count) * 100 : 0,
      strength = turnover ? (netAmount / turnover) * 100 : 0,
      activity = Math.log1p(turnover);
    return {
      name,
      major: g.major,
      theme: g.theme,
      rows: ms.map((m) => ({
        ...m.row,
        _periodNet: m.net,
        _periodFlows: m.flows,
      })),
      netShares,
      netAmount,
      turnover,
      strength,
      acceleration: 0,
      breadth,
      positive,
      count,
      activity,
      hotScore: 0,
      x: 0,
      y: 0,
      size: 44,
      quadrant: "",
    };
  });
}

function dailyStrength(
  days: Day[],
  end: number,
  kind: Investor,
  majorFilter: string,
) {
  if (end < 0) return new Map<string, number>();
  return sectorFrame(days, end, 1, kind, majorFilter).reduce(
    (m, s) => (m.set(s.name, s.strength), m),
    new Map<string, number>(),
  );
}
function snapshotFrame(
  frames: SectorSnapshotFrame[],
  date: string,
  period: number,
  kind: Investor,
  majorFilter: string,
) {
  const dates = [...new Set(frames.filter(f=>f.period===1).map((f) => f.date))]
      .filter((d) => d <= date)
      .sort()
      .slice(-period),
    picked = dates.length===period?frames.filter((f) => f.period===1&&f.kind === kind && dates.includes(f.date)):[],
    groups = new Map<string, Sector>();
  for (const frame of picked)
    for (const s of frame.sectors) {
      if (majorFilter !== "全部" && s.major !== majorFilter) continue;
      const old = groups.get(s.name) || {
        name: s.name,
        major: s.major,
        theme: s.theme,
        rows: [],
        flows: { total: 0, foreign: 0, trust: 0, dealer: 0 },
        netShares: 0,
        netAmount: 0,
        turnover: 0,
        strength: 0,
        acceleration: 0,
        breadth: 0,
        positive: 0,
        count: 0,
        activity: 0,
        hotScore: 0,
        x: 0,
        y: 0,
        size: 44,
        quadrant: "",
      };
      old.netAmount += s.netAmount;
      old.turnover += s.turnover;
      old.positive += s.positive;
      old.count += s.count;
      for (const k of Object.keys(old.flows!) as Investor[])
        old.flows![k] += s.flows[k];
      if (frame.date === dates.at(-1)) old.acceleration = s.acceleration;
      groups.set(s.name, old);
    }
  return [...groups.values()].map((s) => ({
    ...s,
    netShares: s.flows![kind],
    strength: s.turnover ? (s.netAmount / s.turnover) * 100 : 0,
    breadth: s.count ? (s.positive / s.count) * 100 : 0,
    activity: Math.log1p(s.turnover),
  }));
}

export function FundFlowMap({
  days,
  frames: sourceFrames = [],
  rows: sourceRows,
  date,
  source,
  fetchedAt,
  historyLoading = false,
  marketSources = [],
  candidateRows: sourceCandidateRows = [],
  candidateDate = null,
  onPick,
}: {
  days: Day[];
  frames?: SectorSnapshotFrame[];
  rows: FlowRow[];
  date: string;
  source: string;
  fetchedAt: string;
  historyLoading?: boolean;
  marketSources?:any[];
  candidateRows?: FlowRow[];
  candidateDate?: string|null;
  onPick: (id: string) => void;
}) {
  const [taxonomyFilter,setTaxonomyFilter]=useState('all');
  const candidateRows=useMemo(()=>reclassifyRows(sourceCandidateRows).filter(r=>matchesIndustry(r,taxonomyFilter)),[sourceCandidateRows,taxonomyFilter]);
  const rows=useMemo(()=>reclassifyRows(sourceRows).filter(r=>matchesIndustry(r,taxonomyFilter)),[sourceRows,taxonomyFilter]);
  const classifiedDays=useMemo(()=>(days||[]).map(d=>({...d,rows:reclassifyRows(d.rows).filter(r=>matchesIndustry(r,taxonomyFilter))})),[days,taxonomyFilter]);
  const frames=useMemo(()=>taxonomyFilter==='all'?sourceFrames:buildSectorSnapshots(classifiedDays),[sourceFrames,classifiedDays,taxonomyFilter]);
  const normalized = useMemo(() => {
    const frameDates = [...new Set(frames.map((f) => f.date))].sort();
    if(candidateDate&&candidateRows.length&&!frameDates.includes(candidateDate))frameDates.push(candidateDate);frameDates.sort();
    if (frameDates.length)
      return frameDates.map((d) => ({ date: d, rows: mergeDatedRows((classifiedDays || []).find(day=>day.date===d)?.rows || [],d===date?rows:[],candidateDate===d?candidateRows:[]) }));
    const ordered = [...(classifiedDays || [])]
      .filter((d) => d.date !== date)
      .sort((a, b) => a.date.localeCompare(b.date));
    ordered.push({ date, rows:mergeDatedRows((classifiedDays||[]).find(d=>d.date===date)?.rows||[],rows,candidateDate===date?candidateRows:[]) });
    return ordered.slice(-20);
  }, [classifiedDays, frames, rows, date,candidateRows,candidateDate]);
  const historyReady =
    new Set(frames.map((f) => f.date)).size >= 10 || normalized.length >= 10;
  const [period, setPeriod] = useState<(typeof periods)[number]>(1),
    [kind, setKind] = useState<Investor>("total"),
    [index, setIndex] = useState(Math.max(0, normalized.length - 1)),
    [playing, setPlaying] = useState(false),
    [view, setView] = useState<"map" | "list">("map"),
    [major, setMajor] = useState("全部"),
    [resFilter, setResFilter] = useState<"all" | ResonanceKind>("all"),
    [selectedName, setSelectedName] = useState(""),
    [mobile, setMobile] = useState(false);
  useEffect(() => {
    const media = matchMedia("(max-width:760px)"),
      sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(
    () => setIndex(Math.max(0, normalized.length - 1)),
    [normalized.length],
  );
  useEffect(() => {
    if (!playing || normalized.length < 2) return;
    const t = setInterval(
      () =>
        setIndex((i) => {
          if (i >= normalized.length - 1) {
            setPlaying(false);
            return i;
          }
          return i + 1;
        }),
      1450,
    );
    return () => clearInterval(t);
  }, [playing, normalized.length]);
  const majors = useMemo(
    () => [
      "全部",
      ...new Set(
        rows
          .filter(
            (r) =>
              r.classificationConfidence !== "Low" && r.segment !== "待分類",
          )
          .map((r) => hierarchy(r).major),
      ),
    ],
    [rows],
  );
  const sectors = useMemo(() => {
    const fromSnapshot = frames.some(f=>f.date===normalized[index]?.date)
        ? snapshotFrame(
            frames,
            normalized[index]?.date || date,
            period,
            kind,
            major,
          )
        : [],
      base: Sector[] = fromSnapshot.length
        ? fromSnapshot
        : sectorFrame(normalized, index, period, kind, major),
      recent = fromSnapshot.length
        ? []
        : Array.from({ length: 5 }, (_, i) =>
            dailyStrength(normalized, index - i, kind, major),
          ),
      prior = fromSnapshot.length
        ? []
        : Array.from({ length: 5 }, (_, i) =>
            dailyStrength(normalized, index - 5 - i, kind, major),
          );
    for (const s of base) {
      if (fromSnapshot.length) s.rows = rows
        .filter((r) => hierarchy(r).segment === s.name)
        .map((r) => ({
          ...r,
          _periodNet: field(r, kind),
          _periodFlows: {
            total: r.total,
            foreign: r.foreign,
            trust: r.trust,
            dealer: r.dealer,
          },
        }));
      if (!fromSnapshot.length) {
        const avg = (set: Map<string, number>[]) => {
          const vals = set
            .map((m) => m.get(s.name))
            .filter((v): v is number => v !== undefined);
          return vals.length
            ? vals.reduce((a, b) => a + b, 0) / vals.length
            : 0;
        };
        const recentAvg = avg(recent),
          priorAvg = avg(prior);
        s.acceleration = historyReady ? recentAvg - priorAvg : 0;
      }
      s.hotScore =
        historyReady && s.strength > 0 && s.acceleration > 0
          ? s.acceleration *
            (s.breadth / 100) *
            (1 + Math.min(2, s.activity / 12))
          : 0;
    }
    const absX = base.map((s) => Math.abs(s.strength)).sort((a, b) => a - b),
      absY = base.map((s) => Math.abs(s.acceleration)).sort((a, b) => a - b),
      xScale = Math.max(
        0.01,
        mobile
          ? absX[Math.floor(absX.length * 0.88)] || absX.at(-1) || 1
          : Math.max(...absX, 1),
      ),
      yScale = Math.max(
        0.01,
        mobile
          ? absY[Math.floor(absY.length * 0.88)] || absY.at(-1) || 1
          : Math.max(...absY, 1),
      ),
      importance = base.map(
        (s) => Math.log1p(Math.abs(s.netAmount)) * 0.62 + s.activity * 0.38,
      ),
      minI = Math.min(...importance, 0),
      maxI = Math.max(...importance, 1),
      edge = mobile ? 15 : 7,
      span = mobile ? 35 : 42;
    for (const [i, s] of base.entries()) {
      s.x = clamp(50 + (s.strength / xScale) * span, edge, 100 - edge);
      s.y = historyReady
        ? clamp(50 - (s.acceleration / yScale) * span, edge, 100 - edge)
        : Number.NaN;
      s.size = 38 + ((importance[i] - minI) / (maxI - minI || 1)) * 27;
      s.quadrant = historyReady
        ? s.strength >= 0
          ? s.acceleration >= 0
            ? "加速流入"
            : "流入放緩"
          : s.acceleration < 0
            ? "加速流出"
            : "流出放緩"
        : "歷史更新中";
    }
    return base.sort((a, b) => b.activity - a.activity);
  }, [
    frames,
    taxonomyFilter,
    rows,
    normalized,
    index,
    period,
    kind,
    major,
    mobile,
    historyReady,
    date,
  ]);
  const signaled = useMemo(() => {
    const allDates = [...new Set(frames.map((f) => f.date))]
        .filter((d) => d <= (normalized[index]?.date || date))
        .sort(),
      selectedDates = allDates.slice(-period),
      recentDates = allDates.slice(-5);
    return sectors.map((sector) => {
      let amounts = amountsFromRows(sector),
        recentAmounts = [amounts];
      if (frames.length && selectedDates.length) {
        const get = (dates: string[], investor: Investor) =>
          dates.reduce(
            (sum, frameDate) =>
              sum +
              (frames
                .find((f) => f.date === frameDate && f.kind === investor)
                ?.sectors.find((s) => s.name === sector.name)?.netAmount || 0),
            0,
          );
        amounts = {
          foreign: get(selectedDates, "foreign"),
          trust: get(selectedDates, "trust"),
          dealer: get(selectedDates, "dealer"),
        };
        recentAmounts = recentDates.map((frameDate) => ({
          foreign: get([frameDate], "foreign"),
          trust: get([frameDate], "trust"),
          dealer: get([frameDate], "dealer"),
        }));
      }
      return {
        ...sector,
        amounts,
        recentAmounts,
        resonance: assessInstitutionalResonance(
          amounts,
          sector.turnover,
          recentAmounts,
        ),
      };
    });
  }, [sectors, frames, normalized, index, date, period, taxonomyFilter]);
  const filtered = useMemo(
    () =>
      resFilter === "all"
        ? signaled
        : signaled.filter((s) => s.resonance?.kind === resFilter),
    [signaled, resFilter],
  );
  const visible = useMemo(() => {
      const placed = filtered.slice(0, mobile ? 16 : 22).map((s) => ({ ...s })),
        xf = mobile ? 3.25 : 7.2,
        yf = mobile ? 5.2 : 5.2,
        edge = mobile ? 15 : 7;
      for (let step = 0; step < 52; step++)
        for (let i = 0; i < placed.length; i++)
          for (let j = i + 1; j < placed.length; j++) {
            const a = placed[i],
              b = placed[j],
              dx = (b.x - a.x) * xf,
              dy = (b.y - a.y) * yf,
              dist = Math.sqrt(dx * dx + dy * dy) || 1,
              ar = bubbleDiameter(a.size, mobile) / 2,
              br = bubbleDiameter(b.size, mobile) / 2,
              min = (ar + br) * 0.82;
            if (dist < min) {
              const push = (min - dist) / 2;
              a.x = clamp(a.x - ((dx / dist) * push) / xf, edge, 100 - edge);
              b.x = clamp(b.x + ((dx / dist) * push) / xf, edge, 100 - edge);
              a.y = clamp(a.y - ((dy / dist) * push) / yf, edge, 100 - edge);
              b.y = clamp(b.y + ((dy / dist) * push) / yf, edge, 100 - edge);
            }
          }
      return placed;
    }, [filtered, mobile]),
    selected = signaled.find((s) => s.name === selectedName) || visible[0],
    hotspots = historyReady
      ? [...signaled]
          .filter((s) => s.hotScore > 0)
          .sort((a, b) => b.hotScore - a.hotScore)
          .slice(0, 5)
      : [],
    current = normalized[index];
  useEffect(() => {
    if (selectedName && !sectors.some((s) => s.name === selectedName))
      setSelectedName("");
  }, [sectors, selectedName]);
  const strongStocks = useMemo(() => {
    if (!selected) return [];
    const momentum = (id: string) => {
      const avg = (from: number, to: number) => {
        const vals = normalized
          .slice(Math.max(0, from), Math.max(0, to))
          .map((d) => d.rows.find((r) => r.id === id))
          .filter(Boolean)
          .map((r) => field(r!, kind));
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      };
      return avg(index - 4, index + 1) - avg(index - 9, index - 4);
    };
    return topSectorStocks(sectorCandidates(selected.name,rows,normalized,current?.date||date,date,period,kind,candidateRows,candidateDate,{major:selected.major,theme:selected.theme}),momentum);
  }, [selected, normalized, index, kind,rows,current,date,period,candidateRows,candidateDate]);
  if (!current)
    return (
      <div className="hub-empty">
        目前沒有可用的法人交易日資料；未取得資料不會補成 0。
      </div>
    );
  return (
    <div className="fund-flow-v1">
      <p className="flow-status-line" role="status">{flowStatusLine(candidateDate||date,marketSources)}</p>
      {normalized.slice(0,index+1).length<period&&<p className="flow-coverage-note">僅涵蓋 {normalized.slice(0,index+1).length}／{period} 個交易日，本期間座標暫不計算。</p>}
      <div className="fund-controls">
        <div className="control-group">
          <span>時間區間</span>
          {periods.map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {p === 1 ? "今日" : `${p}日`}
            </button>
          ))}
        </div>
        <div className="control-group">
          <span>法人選擇</span>
          {(Object.keys(investorLabels) as Investor[]).map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
            >
              {investorLabels[k]}
            </button>
          ))}
        </div>
        <div className="flow-transport">
          <button
            aria-label="上一個交易日"
            disabled={index === 0}
            onClick={() => {
              setPlaying(false);
              setIndex((i) => Math.max(0, i - 1));
            }}
          >
            <ChevronLeft />
          </button>
          <button
            className="play"
            onClick={() => {
              if (index === normalized.length - 1) setIndex(0);
              setPlaying((v) => !v);
            }}
          >
            {playing ? (
              <>
                <Pause />
                暫停
              </>
            ) : (
              <>
                <Play />
                播放
              </>
            )}
          </button>
          <button
            aria-label="下一個交易日"
            disabled={index === normalized.length - 1}
            onClick={() => {
              setPlaying(false);
              setIndex((i) => Math.min(normalized.length - 1, i + 1));
            }}
          >
            <ChevronRight />
          </button>
          <strong>{current.date}</strong>
        </div>
      </div>
      <div className="fund-layout">
        <aside className="industry-filter">
          <b>產業分類</b><label className="taxonomy-filter-label">官方產業／細產業／題材<select aria-label="資金星圖產業篩選" value={taxonomyFilter} onChange={e=>{setTaxonomyFilter(e.target.value);setMajor("全部");setSelectedName("");}}>{INDUSTRY_FILTERS.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
          {majors.map((m) => (
            <button
              key={m}
              aria-pressed={major === m}
              onClick={() => setMajor(m)}
            >
              {m}
              <span>
                {m === "全部"
                  ? sectors.length
                  : rows.filter((r) => hierarchy(r).major === m).length}
              </span>
            </button>
          ))}
          <p>
            大產業 → 資金主題 → 細分板塊
            <br />
            每家公司只計入一個主板塊，Tags 不重複灌入。
          </p>
        </aside>
        <section className="star-main">
          <div className="star-heading">
            <div>
              <b>
                <Orbit /> 資金星圖
              </b>
              <span>標準化法人資金輪動</span>
            </div>
            <div className="view-toggle">
              <button
                aria-pressed={view === "map"}
                onClick={() => setView("map")}
              >
                <Orbit />
                星圖
              </button>
              <button
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <Table2 />
                列表
              </button>
            </div>
          </div>
          <div
            className="resonance-filters"
            role="group"
            aria-label="法人共振篩選"
          >
            {resonanceFilters.map((filter) => (
              <button
                key={filter.id}
                aria-pressed={resFilter === filter.id}
                onClick={() => {
                  setResFilter(filter.id);
                  setSelectedName("");
                }}
              >
                {filter.label}
              </button>
            ))}
          </div>
          {view === "map" ? (
            <div className="star-scroll">
              <div
                className="star-canvas"
                role="img"
                aria-label={`${current.date} ${investorLabels[kind]}資金星圖`}
              >
                <div className="axis axis-x" />
                <div className="axis axis-y" />
                <span className="q q1">
                  ⭐ 加速流入<small>資金持續湧入</small>
                </span>
                <span className="q q2">
                  流出放緩<small>賣壓下降</small>
                </span>
                <span className="q q3">
                  加速流出<small>資金撤離</small>
                </span>
                <span className="q q4">
                  流入放緩<small>動能降低</small>
                </span>
                <span className="axis-label x-left">← 資金流出</span>
                <span className="axis-label x-right">資金流入 →</span>
                <span className="axis-label y-top">↑ 資金加速</span>
                <span className="axis-label y-bottom">↓ 資金減速</span>
                {visible.filter((s) => Number.isFinite(s.y)).map((s) => {
                  const diameter = bubbleDiameter(s.size, mobile);
                  return (
                    <button
                      key={s.name}
                      className={`fund-bubble ${s.quadrant === "加速流入" ? "hot" : s.quadrant === "流入放緩" ? "warm" : s.quadrant === "加速流出" ? "cold" : "turn"} ${resonanceClass(s.resonance!)}`}
                      style={{
                        left: `${s.x}%`,
                        top: `${s.y}%`,
                        width: diameter,
                        height: diameter,
                      }}
                      onClick={() => setSelectedName(s.name)}
                      aria-label={`${s.name} ${money(s.netAmount)}，${s.quadrant}${s.resonance?.kind !== "none" ? `，${s.resonance?.label}` : ""}`}
                    >
                      {s.resonance?.kind !== "none" && (
                        <i className="resonance-mark" aria-hidden="true">
                          {s.resonance?.kind === "collaboration" &&
                          s.resonance.level === 3
                            ? "✨"
                            : s.resonance?.icon}
                        </i>
                      )}
                      <b>{s.name}</b>
                      <span>{money(s.netAmount)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="fund-list">
              <div className="fund-list-head">
                <span>細分板塊</span>
                <span>法人估算</span>
                <span>強度</span>
                <span>加速度</span>
                <span>廣度</span>
              </div>
              {filtered.map((s) => (
                <button
                  key={s.name}
                  onClick={() => {
                    setSelectedName(s.name);
                    setView("map");
                  }}
                >
                  <span>
                    <b>{s.name}</b>
                    <small>
                      {s.major} → {s.theme}
                    </small>
                  </span>
                  <strong className={s.netAmount >= 0 ? "red" : "green"}>
                    {money(s.netAmount)}
                  </strong>
                  <span>{pct(s.strength)}</span>
                  <span>{historyReady ? pct(s.acceleration) : "—"}</span>
                  <span>{Math.round(s.breadth)}%</span>
                </button>
              ))}
            </div>
          )}
          <details className="flow-meta"><summary>資料詳情</summary>
            泡泡大小綜合法人資金規模與成交活躍度；X
            軸為法人估算金額÷板塊成交金額，Y 軸為近 5 日與前 5
            日平均資金強度差。法人金額以股數×可取得收盤價估算。
            {!historyReady && (
              <>
                <br />
                <b>
                  {historyLoading
                    ? "歷史快照背景更新中；目前先顯示最新有效資金強度。"
                    : "歷史快照尚未完整；加速度與新熱點暫不判定。"}
                </b>
              </>
            )}
            <br />
            資料日期 {current.date}　更新時間{" "}
            {safeFlowTime(fetchedAt)}
            　來源：{source}
            {marketSources.map((s:any)=><p key={s.dataset||s.market}>{s.market} · {s.tradeDate||'無有效日期'} · {s.source} {s.errorCode||''}{s.httpStatus?' · HTTP '+s.httpStatus:''}</p>)}
          </details>
          <div className="hotspots">
            <h3>
              <Flame /> 資金新熱點 <small>由弱轉強且多檔同步改善</small>
            </h3>
            <div>
              {hotspots.length ? (
                hotspots.map((s, i) => (
                  <button key={s.name} onClick={() => setSelectedName(s.name)}>
                    <em>{i + 1}</em>
                    <b>{s.name}</b>
                    <span>
                      近{period}日 {money(s.netAmount)}
                    </span>
                    <small>
                      加速度 {pct(s.acceleration)} · 廣度{" "}
                      {Math.round(s.breadth)}%
                    </small>
                  </button>
                ))
              ) : (
                <p>目前沒有同時符合翻正、加速與資金廣度條件的板塊。</p>
              )}
            </div>
          </div>
        </section>
        <aside className="sector-detail">
          {selected ? (
            <>
              <div className="sector-detail-title">
                <span>板塊詳情</span>
                <b>{selected.name}</b>
                <em>{selected.quadrant}</em>
                <strong className={selected.netAmount >= 0 ? "red" : "green"}>
                  {money(selected.netAmount)}
                </strong>
                <small>
                  {selected.major} → {selected.theme} → {selected.name}
                </small>
              </div>
              {selected.resonance?.kind !== "none" && (
                <div
                  className={`resonance-detail ${resonanceClass(selected.resonance!)}`}
                >
                  <span>法人籌碼型態</span>
                  <b>
                    {selected.resonance?.icon} {selected.resonance?.label}
                  </b>
                  {selected.resonance?.kind === "collaboration" && (
                    <strong>強度：Level {selected.resonance.level}</strong>
                  )}
                  <small>
                    近 5 日同步買超 {selected.resonance?.syncDays || 0} / 5
                    個交易日
                  </small>
                </div>
              )}
              <div className="sector-metrics">
                <div>
                  <span>資金強度</span>
                  <b>{pct(selected.strength)}</b>
                </div>
                <div>
                  <span>資金加速度</span>
                  <b>{historyReady ? pct(selected.acceleration) : "—"}</b>
                </div>
                <div>
                  <span>資金廣度</span>
                  <b>{Math.round(selected.breadth)}%</b>
                  <small>
                    {selected.positive}/{selected.count} 檔
                  </small>
                </div>
              </div>
              <div className="sector-split">
                {(["foreign", "trust", "dealer"] as Investor[]).map((k) => {
                  const v =
                    selected.flows?.[k] ??
                    selected.rows.reduce(
                      (s, r: any) =>
                        s + Number(r._periodFlows?.[k] ?? field(r, k)),
                      0,
                    );
                  return (
                    <div key={k}>
                      <span>{investorLabels[k]}</span>
                      <b className={v >= 0 ? "red" : "green"}>
                        {v >= 0 ? "+" : ""}
                        {Math.round(v / 1000).toLocaleString()}張
                      </b>
                    </div>
                  );
                })}
              </div>
              <div className="resonance-five-day">
                <span>近 5 日法人估算</span>
                {(["foreign", "trust", "dealer"] as const).map((investor) => {
                  const value = (selected.recentAmounts || []).reduce(
                    (sum, day) => sum + day[investor],
                    0,
                  );
                  return (
                    <small key={investor}>
                      {investorLabels[investor]} {money(value)}
                    </small>
                  );
                })}
              </div>
              <h3>板塊強勢個股 Top 5</h3>
              {strongStocks.some(r=>r._sectorScope!=='sector')&&<p className="leader-coverage">細板塊候選不足 5 檔，納入同主題／同產業個股；以下保留每檔實際分類。</p>}
              <div className="strong-stocks">
                {strongStocks.map((r: any, i) => {
                  const stockSignal = stockResonance(r);
                  return (
                    <button key={r.id} onClick={() => onPick(r.id)}>
                      <em>{i + 1}</em>
                      <span>
                        <b>{chineseStockName(r.id,r.name)}</b>
                        <small>
                          {r.id} · {r.segment==='待分類'?`${r.majorIndustry||r.primarySector||r.industry} · 細分類待確認`:r.segment || r.subSector || r.industry}{r._sectorScope==='industry'?' · 同產業':r._sectorScope==='theme'?' · 同主題':''}
                        </small>
                        {(
                          <small className="stock-resonance stock-resonance-badge">
                            {stockSignal.kind === "none" ? "法人型態待確認" : `${stockSignal.icon} ${stockSignal.label}`}
                            {stockSignal.kind === "collaboration"
                              ? ` L${stockSignal.level}`
                              : ""}
                          </small>
                        )}
                        <small>
                          外{" "}
                          {Math.round(
                            Number(r._periodFlows?.foreign ?? r.foreign) / 1000,
                          ).toLocaleString()}
                          張 · 投{" "}
                          {Math.round(
                            Number(r._periodFlows?.trust ?? r.trust) / 1000,
                          ).toLocaleString()}
                          張
                        </small>
                      </span>
                      <strong className={r._periodNet >= 0 ? "red" : "green"}>
                        {r._periodNet >= 0 ? "+" : ""}
                        {Math.round(r._periodNet / 1000).toLocaleString()}張
                        {Number.isFinite(r.close)&&<small className="leader-funds">法人資金 {money(r._periodNet*r.close/1e8)}</small>}
                      </strong>
                    </button>
                  );
                })}
              </div>
              <p>
                排序綜合法人資金、資金變化、成交活躍度與相對強度；點個股進入原本分析頁。
              </p>
            </>
          ) : (
            <p>點選泡泡查看板塊資料。</p>
          )}
        </aside>
      </div>
    </div>
  );
}
