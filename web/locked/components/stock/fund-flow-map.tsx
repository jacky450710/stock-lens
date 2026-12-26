"use client";
import {bubbleLabels,shortStarTrail,starTrailColor,shortStarLabel} from '@/lib/star-map-trails';
import {publishedFlowSectors} from '@/lib/nas-flow-fallback';
import type {TodaySnapshot,TodayStock} from '@/lib/today-dashboard-model';
import "./sector-flow.css";
import {safeFlowTime,flowStatusLine} from '@/lib/flow-presentation';
import {reclassifyRows} from '@/lib/classification-snapshot';
import {INDUSTRY_FILTERS,matchesIndustry} from '@/lib/industry-classification';
import {mergeDatedRows} from "@/lib/sector-leaders";
import {fundSectorDefinitions,researchSectorFrame,sectorFlowDetail} from "@/lib/fund-sector-model";
import {bubbleAmount,bubbleText,QUADRANTS,placeQuadrantBubbles,distinctBaskets,bubbleP90,separateAnimatedBubbles} from "@/lib/fund-bubble-layout";
import {ChartErrorBoundary} from './chart-error-boundary';
import {useRotationMotion} from './use-rotation-motion';
import {SectorFlowDetail} from "./sector-flow-detail";
import {SectorRanking} from "./sector-ranking";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Flame, Moon,
  Pause,
  Play,
  Table2,
  Orbit,
} from "lucide-react";
import {buildSectorSnapshots,type SectorSnapshotFrame } from "@/lib/sector-snapshot";
import {
  assessInstitutionalResonance,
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
  foreign: number|null;
  trust: number|null;
  dealer: number|null;
  total: number|null;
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
  sampleHistoryReady?:boolean;
  publishedSector?:boolean;
  coverageCount?:number;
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
const resonanceFilters: { id: "all" | ResonanceKind; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "collaboration", label: "🟡 土洋合作" },
  { id: "foreign", label: "🔵 外資主導" },
  { id: "trust", label: "🟠 投信主導" },
  { id: "dealer", label: "🟣 自營主導" },
  { id: "abandon", label: "🔴 三大棄守" },
];
const tickText=(value:number)=>value===0?'0':(value>0?'+':'−')+Number(Math.abs(value).toPrecision(2));
function dailyStrength(days:Day[],end:number,kind:Investor,major:string){if(end<0)return new Map<string,number>();return new Map(researchSectorFrame(days,end,1,kind,major).map(s=>[s.name,s.netAmount]));}
const EMPTY_FRAMES:SectorSnapshotFrame[]=[];
const EMPTY_ROWS:FlowRow[]=[];
const EMPTY_STOCKS:TodayStock[]=[];
const EMPTY_SOURCES:any[]=[];
function FundFlowMapContent({
  days,
  frames: sourceFrames = EMPTY_FRAMES,
  rows: sourceRows,
  date,
  source,
  fetchedAt,
  historyLoading = false,
  marketSources = EMPTY_SOURCES,
  candidateRows: sourceCandidateRows = EMPTY_ROWS,
  candidateDate = null,
  onPick,
  nasCashFlow=false,
  publishedSectors,
  rankingStocks=EMPTY_STOCKS,
}: {
  nasCashFlow?:boolean;
  publishedSectors?:TodaySnapshot|null;
  rankingStocks?:TodayStock[];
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
  const [playing,setPlaying]=useState(false),[speed,setSpeed]=useState(1),[historyTrail,setHistoryTrail]=useState(false);
  const [focusMode,setFocusMode]=useState(true),[quadrantFilter,setQuadrantFilter]=useState('all');
  const [taxonomyFilter,setTaxonomyFilter]=useState('all');
  const candidateRows=useMemo(()=>reclassifyRows(sourceCandidateRows).filter(r=>matchesIndustry(r,taxonomyFilter)),[sourceCandidateRows,taxonomyFilter]);
  const rows=useMemo(()=>reclassifyRows(sourceRows).filter(r=>matchesIndustry(r,taxonomyFilter)),[sourceRows,taxonomyFilter]);
  const classifiedDays=useMemo(()=>(Array.isArray(days)?days:[]).filter(day=>typeof day?.date==='string').map(d=>({...d,rows:reclassifyRows(d.rows).filter(r=>matchesIndustry(r,taxonomyFilter))})),[days,taxonomyFilter]);
  const frames=useMemo(()=>taxonomyFilter==='all'?sourceFrames:buildSectorSnapshots(classifiedDays),[sourceFrames,classifiedDays,taxonomyFilter]);
  const liveNormalized = useMemo(() => {
    const frameDates = [...new Set(frames.map((f) => f.date))].sort();
    if(candidateDate&&candidateRows.length&&!frameDates.includes(candidateDate))frameDates.push(candidateDate);frameDates.sort();
    if (frameDates.length)
      return frameDates.map((d) => ({ date: d, rows: mergeDatedRows((classifiedDays || []).find(day=>day.date===d)?.rows || [],d===date?rows:[],candidateDate===d?candidateRows:[]) }));
    const ordered = [...(classifiedDays || [])]
      .filter((d) => d.date !== date)
      .sort((a, b) => a.date.localeCompare(b.date));
    ordered.push({ date, rows:mergeDatedRows((classifiedDays||[]).find(d=>d.date===date)?.rows||[],rows,candidateDate===date?candidateRows:[]) });
    return ordered.slice(nasCashFlow?-40:-20);
  }, [classifiedDays, frames, rows, date,candidateRows,candidateDate,nasCashFlow]);
  const frozenDays=useRef(liveNormalized);if(!playing)frozenDays.current=liveNormalized;const normalized=playing?frozenDays.current:liveNormalized;
  const historyReady =
    new Set(frames.map((f) => f.date)).size >= 10 || normalized.length >= 10;
  const [period, setPeriod] = useState<(typeof periods)[number]>(1),
    [kind, setKind] = useState<Investor>("total"),
    [index, setIndex] = useState(Math.max(0, normalized.length - 1)),
    [view, setView] = useState<"map" | "list">("map"),
    [major, setMajor] = useState("全部"),
    [resFilter, setResFilter] = useState<"all" | ResonanceKind>("all"),
    [hoverName,setHoverName]=useState(""),
    [selectedName, setSelectedName] = useState(""),
    [mobile, setMobile] = useState(false);
  const playbackStart=Math.max(0,normalized.length-20,Math.min(normalized.length-1,Math.max(9,period-1)));
  const playbackLength=normalized.length-playbackStart;
  useEffect(()=>{setIndex(i=>Math.max(i,playbackStart))},[playbackStart]);
  useEffect(() => {
    const media = matchMedia("(max-width:760px)"),
      sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(
    () => {if(!playing)setIndex(Math.max(0, normalized.length - 1));},
    [normalized.length,date],
  );
  useEffect(() => {
    if(!playing)return;
    if(playbackLength<2){setPlaying(false);return;}
    const timer=setTimeout(()=>{
      if(index>=normalized.length-1)setPlaying(false);
      else setIndex(index+1);
    },2200/speed);
    return()=>clearTimeout(timer);
  },[playing,index,normalized.length,playbackLength,speed]);
  const sectorFrames=useMemo(()=>{
    const dailyMaps=normalized.map((d,i)=>{const result=dailyStrength(normalized,i,kind,major);if(kind==='total'&&publishedSectors)for(const row of publishedFlowSectors(publishedSectors,d.date,1))if(!result.has(row.name))result.set(row.name,row.netAmount);return result;});
    const membership=new Map(fundSectorDefinitions(normalized).map(d=>[d.name,d.ids]));
    for(const item of publishedSectors?.sectors??[])if(!membership.has(item.name))membership.set(item.name,item.members.map(m=>m.symbol));
    const values=normalized.map((_,index)=>{
    const found=researchSectorFrame(normalized,index,period,kind,'全部'),names=new Set(found.map(s=>s.name)),fallback=kind==='total'&&publishedSectors?publishedFlowSectors(publishedSectors,normalized[index]?.date||date,period).filter(s=>!names.has(s.name)):[];const base:Sector[]=[...found,...fallback].filter(s=>major==='全部'||s.major===major).map(s=>({...s,strength:nasCashFlow?s.netAmount:s.strength})),recent=Array.from({length:5},(_,i)=>dailyMaps[index-i]||new Map<string,number>()),prior=Array.from({length:5},(_,i)=>dailyMaps[index-5-i]||new Map<string,number>());
    for (const s of base) {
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
        s.sampleHistoryReady=historyReady&&index+1>=period&&[...recent,...prior].every(m=>m.has(s.name));s.acceleration = s.sampleHistoryReady ? recentAvg - priorAvg : 0;
      s.hotScore =
        !s.publishedSector && s.netAmount > 0 && s.acceleration > 0
          ? s.acceleration *
            (s.breadth / 100) *
            (1 + Math.min(2, s.activity / 12))
          : 0;
    }
      return distinctBaskets(base,s=>membership.get(s.name)??[]);
    });
    for(const base of values){
    for (const s of base) {
      s.y = s.sampleHistoryReady ? s.acceleration : Number.NaN;
      s.quadrant = s.netAmount===0?"平衡":s.sampleHistoryReady
        ? s.netAmount >= 0
          ? s.acceleration >= 0
            ? "加速流入"
            : "流入放緩"
          : s.acceleration < 0
            ? "加速流出"
            : "流出放緩"
        : "歷史更新中";
    }
    }
    return values;
  },[normalized,period,kind,major,nasCashFlow,historyReady,publishedSectors,date]);
  const researchBase=useMemo(()=>{const found=researchSectorFrame(normalized,index,period,kind,'全部'),names=new Set(found.map(s=>s.name));return [...found,...(kind==='total'&&publishedSectors?publishedFlowSectors(publishedSectors,normalized[index]?.date||date,period).filter(s=>!names.has(s.name)):[])];},[normalized,index,period,kind,publishedSectors,date]);
  const majors=useMemo(()=>['全部',...new Set(researchBase.map(s=>s.major))],[researchBase]);
  const sectors=sectorFrames[index]||[];
  const signaled = useMemo(() => {
    return sectors.map(sector=>{const investorAmount=(investor:Investor,p:number,through:string)=>{const d=sectorFlowDetail(sector.name,normalized,through,p,investor);return d?.complete&&d.amount!==null?d.amount:Number.NaN;};const through=normalized[index]?.date||date,amounts={foreign:investorAmount('foreign',period,through),trust:investorAmount('trust',period,through),dealer:investorAmount('dealer',period,through)},recentAmounts=normalized.slice(Math.max(0,index-4),index+1).map(d=>({foreign:investorAmount('foreign',1,d.date),trust:investorAmount('trust',1,d.date),dealer:investorAmount('dealer',1,d.date)}));return {...sector,amounts,recentAmounts,resonance:assessInstitutionalResonance(amounts,sector.turnover,recentAmounts)};});
  },[sectors,normalized,index,date,period]);
  const filtered = useMemo(
    () =>
      resFilter === "all"
        ? signaled
        : signaled.filter((s) => s.resonance?.kind === resFilter),
    [signaled, resFilter],
  );
  const detailRef=useRef<HTMLElement>(null);
  const canvasRef=useRef<HTMLDivElement>(null),stageRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(!nasCashFlow||window.innerWidth>760)return;const id=requestAnimationFrame(()=>{const stage=stageRef.current;if(stage&&stage.getBoundingClientRect().bottom>window.innerHeight-80)window.scrollTo({top:Math.max(0,window.scrollY+stage.getBoundingClientRect().top-(window.innerHeight<=650?12:64)),behavior:"auto"});});return()=>cancelAnimationFrame(id);},[nasCashFlow]);
  const [canvasWidth,setCanvasWidth]=useState(320),[bubblePage,setBubblePage]=useState(0);
  useEffect(()=>{const node=canvasRef.current;if(!node)return;const sync=()=>setCanvasWidth(node.clientWidth||320);sync();if(typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(sync);observer.observe(node);return ()=>observer.disconnect();},[view]);
  const lockedCohort=useRef<string[]|null>(null);
  const domains=useMemo(()=>{
    const scope=playing?sectorFrames.slice(-20).flat().filter(s=>lockedCohort.current?.includes(s.name)):filtered;
    const amounts=scope.map(s=>s.netAmount).filter(Number.isFinite);
    const changes=scope.map(s=>s.acceleration).filter(Number.isFinite);
    return {peak:Math.max(.01,...amounts.map(Math.abs)),changePeak:Math.max(.01,...changes.map(Math.abs)),
      amount:bubbleP90(amounts),momentum:bubbleP90(changes)};
  },[sectorFrames,filtered,playing]);
  const eligible=useMemo(()=>filtered.filter(s=>quadrantFilter==='all'||s.quadrant===quadrantFilter),[filtered,quadrantFilter]);
  const placement=useMemo(()=>placeQuadrantBubbles(playing?signaled:eligible,focusMode,canvasWidth,bubblePage,domains,playing?lockedCohort.current||undefined:undefined,playing?undefined:selectedName),[selectedName,signaled,eligible,focusMode,canvasWidth,bubblePage,domains,playing]);
  const targets=useMemo(()=>placement.nodes.map(n=>({...n,id:n.name})),[placement]);
  const visible=useRotationMotion(targets,playing?2000/speed:650,playing,(points,previous,goals)=>separateAnimatedBubbles(points,previous,goals,placement.width,placement.height),false);
  const trails=useMemo(()=>sectorFrames.slice(Math.max(0,index-2),index).map(frame=>placeQuadrantBubbles(frame,focusMode,canvasWidth,0,domains,visible.map(n=>n.name)).nodes),[sectorFrames,index,focusMode,canvasWidth,domains,targets]);
  const labels=useMemo(()=>bubbleLabels(signaled.map(s=>s.name)),[signaled]);
  const caption=targets.find(s=>s.name===(hoverName||selectedName));
  const selected = signaled.find((s) => s.name === selectedName) || targets[0] || signaled[0],
    hotspots = historyReady
      ? [...signaled]
          .filter((s) => s.hotScore > 0)
          .sort((a, b) => b.hotScore - a.hotScore)
          .slice(0, 5)
      : [],
    current = normalized[index]||normalized.at(-1)||{date,rows:[]};
  useEffect(() => {
    if (selectedName && !sectors.some((s) => s.name === selectedName))
      setSelectedName("");
  }, [sectors, selectedName]);
  const showIndustryRanking = nasCashFlow && view === "list";
  return (
    <div className="fund-flow-v1">
      {!nasCashFlow&&<p className="flow-status-line" role="status">{flowStatusLine(candidateDate||date,marketSources)}</p>}
      {!showIndustryRanking && <>
      {normalized.slice(0,index+1).length<period&&<p className="flow-coverage-note">僅涵蓋 {normalized.slice(0,index+1).length}／{period} 個交易日，本期間座標暫不計算。</p>}
      <div className="fund-controls">
        <div className="control-group" role="group" aria-label="時間區間">
          <span>時間區間</span>
          {periods.map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => {setPlaying(false);setPeriod(p);}}
            >
              {p === 1 ? "今日" : `${p}日`}
            </button>
          ))}
        </div>
        <div className="control-group" role="group" aria-label="法人選擇">
          <span>法人選擇</span>
          {(Object.keys(investorLabels) as Investor[]).map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {setPlaying(false);setKind(k);}}
            >
              {investorLabels[k]}
            </button>
          ))}
        </div>
      </div>
      </>}
      <div className={showIndustryRanking ? "fund-layout industry-ranking-layout" : "fund-layout"}>
        <section className="star-main">
          <div className="star-heading">
            <div>
              <b>{showIndustryRanking ? <><Table2 /> 產業排行</> : <><Orbit /> 資金星圖</>}</b>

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
                onClick={() => { setPlaying(false); setView("list"); }}
              >
                <Table2 />
                {nasCashFlow ? "產業排行" : "列表"}
              </button>
            </div>
          </div>
          {showIndustryRanking ? <SectorRanking snapshot={publishedSectors ?? null} stocks={rankingStocks} loading={historyLoading} onPick={onPick} /> : <>
          <details className="star-filter-options"><summary>板塊與共振篩選</summary>        <aside className="industry-filter compact-industry-filter"><label className="taxonomy-filter-label">產業分類<select aria-label="資金星圖產業篩選" value={taxonomyFilter} onChange={e=>{setTaxonomyFilter(e.target.value);setMajor("全部");setSelectedName("");}}>{INDUSTRY_FILTERS.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></label><label className="taxonomy-filter-label">大產業<select aria-label="資金流向大產業" value={major} onChange={e=>{setMajor(e.target.value);setSelectedName("");}}>{majors.map(m=><option key={m} value={m}>{m}（{m==='全部'?researchBase.length:researchBase.filter(s=>s.major===m).length}）</option>)}</select></label></aside>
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
          <div className="quadrant-summary" role="group" aria-label="四象限板塊篩選"><button aria-pressed={quadrantFilter==='all'} onClick={()=>setQuadrantFilter('all')}>全部象限</button>{QUADRANTS.map(q=><button key={q.id} aria-pressed={quadrantFilter===q.id} onClick={()=>{setQuadrantFilter(q.id);setSelectedName('')}}>{q.label} <b>{filtered.filter(s=>s.quadrant===q.id).length}</b></button>)}<span>逆勢買超 {filtered.filter(s=>s.netAmount>0&&(sectorFlowDetail(s.name,normalized,current.date,1,kind)?.priceChange??0)<0).length} 個板塊</span></div>
          <div className="bubble-density" role="group" aria-label="泡泡顯示密度"><button aria-pressed={focusMode} onClick={()=>setFocusMode(true)}>重點 · 每象限最多4個</button><button aria-pressed={!focusMode} onClick={()=>setFocusMode(false)}>全部</button><details className="compact-density-help"><summary>顯示說明</summary><p>泡泡越大，資金淨流入或淨流出規模越大。點選可查看板塊全名與金額。播放或查看歷史時顯示最近三日短軌跡。</p></details></div>
          {!focusMode&&<div className="bubble-density"><button disabled={placement.currentPage===0} onClick={()=>{setSelectedName("");setBubblePage(placement.currentPage-1)}}>上一頁</button><span>{placement.currentPage+1} / {placement.pages}</span><button disabled={placement.currentPage+1>=placement.pages} onClick={()=>{setSelectedName("");setBubblePage(placement.currentPage+1)}}>下一頁</button></div>}
</details>
          <div ref={stageRef} className="star-playback-stage">        <div className="flow-transport">
          <button
            aria-label="上一個交易日"
            disabled={index <= playbackStart}
            onClick={() => {
              setPlaying(false);
              setHistoryTrail(true);setIndex((i) => Math.max(playbackStart, i - 1));
            }}
          >
            <ChevronLeft />
          </button>
          <button
            className="play"
            disabled={playbackLength<2}
            onClick={(event) => {
              if(!playing){const stage=event.currentTarget.closest('.star-playback-stage');if(stage)window.scrollTo({top:Math.max(0,window.scrollY+stage.getBoundingClientRect().top-(window.innerHeight<=650?12:64)),behavior:'smooth'});}
              if(playbackLength<2)return;
              if(!playing){lockedCohort.current=placement.nodes.map(n=>n.name);setHistoryTrail(false);}
              if (!playing&&index >= normalized.length - 1) setIndex(playbackStart);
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
              setHistoryTrail(index+1<normalized.length-1);setIndex((i) => Math.min(normalized.length - 1, i + 1));
            }}
          >
            <ChevronRight />
          </button>
          <strong>{current.date}</strong>
          <select aria-label="資金流向播放速度" value={speed} onChange={e=>setSpeed(Number(e.target.value)===2?2:1)}><option value="1">1x</option><option value="2">2x</option></select>
          <input aria-label="資金流向交易日" type="range" min={0} max={Math.max(0,playbackLength-1)} value={Math.max(0,Math.min(index-playbackStart,Math.max(0,playbackLength-1)))} onChange={e=>{setPlaying(false);setHistoryTrail(Number(e.target.value)<playbackLength-1);setIndex(playbackStart+Number(e.target.value));}}/>
        </div>
          {view === "map" ? (
            <div className="star-scroll sector-star-scroll">
              {!visible.length&&<p className="flow-coverage-note" role="status">尚無足夠的逐日資料定位象限；可切換{nasCashFlow ? "產業排行" : "列表"}查看已知資金。</p>}
              <div className="flow-axis-title">Y ↑ 資金變化差（億）</div>
              <div className="flow-plot">
                {placement.yTicks.map(t=><span key={t.fraction} className="flow-y-tick" style={{top:t.position}}>{tickText(t.value)}</span>)}
              <div ref={canvasRef}
                className="star-canvas sector-star-canvas"
                style={{height:placement.height,"--star-height":`${placement.height}px`} as React.CSSProperties}
                role="group"
                aria-label={`${current.date} ${investorLabels[kind]}資金星圖`}
              >
                <div className="axis axis-x" />
                <div className="axis axis-y" />
                <svg className="flow-grid" width="100%" height="100%" aria-hidden="true">
                  {placement.xTicks.filter(t=>t.fraction).map(t=><line key={t.fraction} x1={t.position} x2={t.position} y2="100%"/>)}
                  {placement.yTicks.filter(t=>t.fraction).map(t=><line key={t.fraction} y1={t.position} y2={t.position} x2="100%"/>)}
                  {!playing&&targets.map(s=>Math.hypot(s.anchorX-s.px,s.anchorY-s.py)>s.diameter/2&&
                    <g key={s.name} color={starTrailColor(s.quadrant,s.resonance?.kind)}>
                      <line x1={s.anchorX} y1={s.anchorY} x2={s.px} y2={s.py}/>
                      <circle cx={s.anchorX} cy={s.anchorY} r={2.5} fill="currentColor"/>
                    </g>)}
                </svg>
                <span className="q q1">
                  漲潮<small>加速流入</small>
                </span>
                <span className="q q2">
                  觀望<small>流出但放緩</small>
                </span>
                <span className="q q3">
                  退潮<small>加速流出</small>
                </span>
                <span className="q q4">
                  輪動<small>流入但放緩</small>
                </span>
                {(playing||historyTrail)&&<svg className="fund-motion-trails" width="100%" height="100%" opacity="0.35" aria-label="最近三日資金短軌跡">{visible.filter(n=>!selectedName||n.name===selectedName).map(n=>{const points=shortStarTrail([...trails.flatMap(f=>f.filter(p=>p.name===n.name)),n],Math.min(100,canvasWidth*.28)),color=starTrailColor(n.quadrant,n.resonance?.kind),id='fund-trail-'+encodeURIComponent(n.name);return <g key={n.name} opacity={selectedName?1:.45}><defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1={points[0]?.px} y1={points[0]?.py} x2={n.px} y2={n.py}><stop stopColor={color} stopOpacity=".05"/><stop offset="1" stopColor={color} stopOpacity=".9"/></linearGradient></defs>{points.length>1&&<polyline points={points.map(p=>`${p.px},${p.py}`).join(' ')} fill="none" stroke={`url(#${id})`} strokeWidth="1.25"/>}{points.slice(0,-1).map((p,i)=><circle key={i} cx={p.px} cy={p.py} r={2} fill={color} opacity={.15+i*.1}/>)}</g>;})}</svg>}
                {visible.filter((s) => Number.isFinite(s.y)).map((s) => {
                  const diameter=s.diameter;
                  const label=labels.get(s.name)??s.name;
                  const amount=bubbleAmount(s.netAmount,s.coverageCount!==undefined && s.coverageCount<s.count);
                  const rows=bubbleText(label,amount);
                  const cooling=s.quadrant==="流出放緩";
                  const hot=hotspots.some(item=>item.name===s.name);
                  const lead=s.resonance?.kind!=="none" ? s.resonance : undefined;
                  const description=[s.name,amount,s.quadrant,lead?.label,hot && '熱門'].filter(Boolean).join('，');
                  return (
                    <button
                      key={s.name}
                      className={`fund-bubble ${s.quadrant === "加速流入" ? "hot" : s.quadrant === "流入放緩" ? "warm" : s.quadrant === "加速流出" ? "cold" : "turn"}`}
                      title={description}
                      aria-pressed={selectedName===s.name}
                      data-sector-id={s.name}
                      onPointerEnter={e=>{if(e.pointerType==='mouse')setHoverName(s.name)}}
                      onPointerLeave={()=>setHoverName('')}
                      onFocus={()=>setHoverName(s.name)}
                      onBlur={()=>setHoverName('')}
                      style={{
                        left: s.px,
                        top: s.py,
                        width: diameter,
                        height: diameter,
                      }}
                      onClick={() => {setPlaying(false);setSelectedName(value=>value===s.name?"":s.name)}}
                      aria-label={description}
                    >
                      <svg className="star-type" aria-hidden="true" viewBox="0 0 100 100">
                        {rows.map(({text,y,size,width})=>(
                          <text key={y} x="50" y={y} textAnchor="middle" style={{fontSize:size}}
                            textLength={width} lengthAdjust="spacingAndGlyphs">{text}</text>
                        ))}
                      </svg>
                      {(lead || hot || cooling) && (
                        <i className="star-badge" data-signal={lead?.kind ?? (cooling?'cool':'hot')} aria-hidden="true">
                          {hot ? <Flame strokeWidth={2.5} /> : cooling ? <Moon/> : null}
                        </i>
                      )}
                    </button>
                  );
                })}
              </div>
                <div className="flow-x-ticks">
                  {placement.xTicks.map(t=><span key={t.fraction} style={{left:t.position,transform:'translateX('+(-50-22*t.fraction)+'%)'}}>{tickText(t.value)}</span>)}
                </div>
              </div>
              <div className="flow-axis-title">X 法人淨買賣（億）→</div>
              <div className="star-caption" aria-live="polite">{caption?
                <><strong>{caption.name}</strong> · {bubbleAmount(caption.netAmount,caption.coverageCount!==undefined && caption.coverageCount<caption.count)}{caption.resonance&&caption.resonance.kind!=='none'&&' · '+caption.resonance.label}{hotspots.some(item=>item.name===caption.name)&&' · 熱門'} · 變化 {money(caption.acceleration)}
                {selectedName===caption.name&&<button onClick={()=>detailRef.current?.scrollIntoView({block:'start',behavior:'smooth'})}>查看詳情 ↓</button>}</>:
                '點選泡泡查看完整板塊名稱與金額'}</div>
              <div className="flow-legend">
                <div>紅色漲潮為流入加快，金色輪動為流入放慢。藍色觀望為流出收斂，綠色退潮為流出加快。</div>
                <div>越大代表淨額越大。雙軸採對數壓縮，引線指回原座標。變化差為近 5 日日均淨額減前 5 日日均淨額。</div>
                <div>圓點　🟡 土洋合作　🔵 外資　🟠 投信　🟣 自營　🔴 三大棄守</div>
                <div><Flame/> 資金新熱點　<Moon/> 流出放緩</div>
              </div>
            </div>
          ) : (
            <div className="fund-list">
              <div className="fund-list-head">
                <span>細分板塊</span>
                <span>法人估算</span>
                <span>{nasCashFlow?"淨額（億）":"強度"}</span>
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
                    <b title={s.name}>{shortStarLabel(s.name)}</b>
                    <small>
                      {s.major} → {s.theme}
                    </small>
                  </span>
                  <strong className={s.netAmount >= 0 ? "red" : "green"}>
                    {money(s.netAmount)}
                  </strong>
                  <span>{nasCashFlow?money(s.strength):pct(s.strength)}</span>
                  <span>{s.sampleHistoryReady ? money(s.acceleration) : "—"}</span>
                  <span>{s.publishedSector?'成分明細續讀':Math.round(s.breadth)+'%'}</span>
                </button>
              ))}
            </div>
          )}
          </div>
          <details className="flow-meta"><summary>資料詳情</summary>
            金額為已知成分股小計，≈ 表示成分資料未齊。泡泡大小與 X 軸依法人估算淨額絕對規模，Y 軸為近 5 日與前 5
            日平均資金變化差。法人金額以股數×可取得最新收盤價估算。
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
                  <button key={s.name} aria-pressed={selectedName===s.name} onClick={() => {
                    setPlaying(false);setResFilter("all");setQuadrantFilter("all");
                    setView("map");setHoverName("");setSelectedName(s.name);
                    requestAnimationFrame(()=>canvasRef.current?.scrollIntoView({block:"center",behavior:"smooth"}));
                  }}>
                    <em>{i + 1}</em>
                    <b title={s.name}>{shortStarLabel(s.name)}</b>
                    <span>
                      近{period}日 {money(s.netAmount)}
                    </span>
                    <small>
                      加速度 {money(s.acceleration)} · 廣度{" "}
                      {s.publishedSector?'成分明細續讀':Math.round(s.breadth)+'%'}
                    </small>
                  </button>
                ))
              ) : (
                <p>目前沒有同時符合翻正、加速與資金廣度條件的板塊。</p>
              )}
            </div>
          </div>
          </>}
        </section>
        {!showIndustryRanking && <aside ref={detailRef} className="sector-detail" data-selected={!!selectedName&&selectedName===selected?.name}>
          {selected?.publishedSector&&publishedSectors?<section><h3>{selected.name} · {period===1?"今日":period+" 日"} {money(selected.netAmount)} 成分股</h3>{publishedSectors.sectors.find(s=>s.name===selected.name)?.members.map(m=>{const q=publishedSectors.quotes.find(q=>q.symbol===m.symbol&&q.market===m.market);return <button key={m.market+':'+m.symbol} onClick={()=>onPick(m.symbol)}><span>{q?.name||m.symbol} {m.symbol}</span><b>{q?.close!=null?q.close.toLocaleString('zh-TW'):'行情未提供'}</b></button>})}<small>板塊合計已發布，個股法人明細在背景逐批補齊。</small></section>:selected?<SectorFlowDetail key={selected.name+':'+current.date+':'+period} period={period} onPeriodChange={p=>{setPlaying(false);setPeriod(p)}} name={selected.name} quadrant={selected.quadrant} snapshot={publishedSectors} stocks={rankingStocks} latestDate={normalized.at(-1)?.date||date} days={normalized} date={current.date} kind={kind} onPick={onPick}/>:<><h3>成分股</h3><p>點選泡泡查看板塊資料。</p></>}
        </aside>}
      </div>
      {!showIndustryRanking && <details className="compact-classification-note"><summary>分類口徑</summary><p>大產業 → 資金主題 → 細分板塊。明列研究成分，不混入同主題個股；跨板塊可能重疊，請勿相加。</p></details>}
    </div>
  );
}

export function FundFlowMap(props:React.ComponentProps<typeof FundFlowMapContent>){return <ChartErrorBoundary label="資金星圖"><FundFlowMapContent {...props}/></ChartErrorBoundary>;}
