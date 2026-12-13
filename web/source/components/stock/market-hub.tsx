'use client';
import {HoldingHealth,type HealthLookup} from './holding-health';
import './market-compact.css';
import {PriceLimitBadge} from './price-limit-badge';
import {formatPrice} from '@/lib/price-format';
import {useNasAnalytics,refreshNasAnalytics,getNasAnalyticsState} from '@/lib/nas-analytics-client';
import {flowStatusLine} from '@/lib/flow-presentation';
import {requestNativeMarketUpdate,nativeUpdateMessage,NATIVE_UPDATE_STATUS,NATIVE_PUBLICATION_CHANGED} from '@/lib/native-market-refresh-client';
import {TodayDashboard} from './today-dashboard';
import {YouTubeAnalysisEntry} from './youtube-analysis';
import {LineWatchImport} from './line-watch-import';
import {AppErrorBoundary,loadWithChunkRecovery} from './app-error-boundary';
import {ViewportDock} from './viewport-dock';
import {stockQuery} from '@/lib/stock-client-cache';
import {incompleteMarketData} from '@/lib/institutional-cache-policy';
import {isRequestAbort} from '@/lib/request-timeout';

import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  RefreshCw,
  Radio,
  House,
  GitBranch,
  ChartNoAxesColumnIncreasing,
  Star,
  UserRound,
} from "lucide-react";
import {NasFundFlowMap} from "./nas-fund-flow-map";
import { MarketHeatmap } from "./market-heatmap";
import {chineseStockName} from '@/lib/stock-display';

const loadRanking=()=>import('./institutional-screener').then(module=>({default:module.InstitutionalScreener}));
const InstitutionalScreener=lazy(()=>loadWithChunkRecovery(loadRanking));
function RankingSkeleton(){
 return <div role="status" className="ranking-skeleton">正在載入籌碼排行榜…
  {[1,2,3,4,5,6].map(n=><i key={n} aria-hidden="true"/>)}
 </div>;
}

const tabs = [
  ["dashboard", "今日", Radio],
  ["today", "熱力圖", House],
  ["waterfall", "資金流向", GitBranch],
  ["ranking", "籌碼排行榜", ChartNoAxesColumnIncreasing],
  ["watch", "自選", Star],
] as const;

export function MarketHub({
  health,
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
  health?:HealthLookup;
  memberNavigation?:boolean;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onRefreshStock?: () => Promise<void>;
  detailOpen?: boolean;
}) {
  const analytics=useNasAnalytics();
  useEffect(()=>{
   const timer=setTimeout(()=>void loadRanking().catch(()=>{}),750);
   return()=>clearTimeout(timer);
  },[]);
  const [rankingIntent,setRankingIntent]=useState<'institution'|'anomaly'>('institution');
  const isTrialEmbed = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("trialEmbed") === "1";
  useEffect(()=>{if(!isTrialEmbed)return;const navigate=(event:MessageEvent)=>{if(event.origin==='https://stock-lens-trial-jacky.jacky450710.chatgpt.site'&&event.source===window.parent&&event.data?.type==='stock-lens:navigate'&&tabs.some(t=>t[0]===event.data.tab))onTabChange(event.data.tab)};window.addEventListener('message',navigate);return()=>window.removeEventListener('message',navigate)},[isTrialEmbed,onTabChange]);
  const tab = activeTab,
    [flow, setFlow] = useState<any>(null),
    [heatmap, setHeatmap] = useState<any>(null),
    [error, setError] = useState(""),
    [watch, setWatch] = useState<string[]>([]),
    [refreshing, setRefreshing] = useState(false);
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
      const savedWatch:unknown=JSON.parse(localStorage.getItem("stock-lens-watch")||"[]");
      if(Array.isArray(savedWatch))setWatch(savedWatch.filter(id=>typeof id==='string'&&/^\d{4,6}$/.test(id)));
      const saved = JSON.parse(
          localStorage.getItem("stock-lens-market-flow-v35-anomaly-v2") || "null",
        ),
        history = JSON.parse(
          localStorage.getItem("stock-lens-market-history-v36-leaders-v2") || "null",
        ),
        savedHeatmap = JSON.parse(
          localStorage.getItem("stock-lens-market-heatmap-v72-main-otc") || "null",
        );
      if (Array.isArray(savedHeatmap?.stocks)&&savedHeatmap.stocks.length) setHeatmap(savedHeatmap);
      if (Array.isArray(saved?.rows)&&saved.rows.length) {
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
    } catch (e) {
      if(isRequestAbort(e))return false;
      setError(
        flowRef.current
          ? "更新失敗，以下保留最近一次有效資料，請依資料日判讀。"
          : e instanceof Error?e.message:'資料暫時無法取得',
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
        const key="stock-lens-market-heatmap-v72-main-otc";
        if(incompleteMarketData(j))localStorage.removeItem(key);
        else localStorage.setItem(key,JSON.stringify(j));
      } catch {}

    } catch {}
  }
  async function loadHistory(force = false) {
    if (historyBusy.current || (!force && flowRef.current?.historyComplete))
      return;
    historyBusy.current = true;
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
      try {
        localStorage.setItem(
          "stock-lens-market-history-v36-leaders-v2",
          JSON.stringify(j),
        );
      } catch {}

    } catch {
    } finally {
      historyBusy.current = false;
    }
  }
  useEffect(()=>{let active=true;const timer=setInterval(()=>{if(document.hidden)return;void request('/api/data-status').then(j=>{const date=j.latestEffectiveTradeDate;if(active&&date&&date>(flowRef.current?.date||'')){void load(false);void loadHeatmap(false)}}).catch(()=>{})},15_000);return()=>{active=false;clearInterval(timer)}},[]);
  refreshFn.current = () => {
    if (refreshing) return;
    setRefreshing(true);
    void (async () => {
      const stockRefresh = onRefreshStock?.().catch(error=>{if(!isRequestAbort(error))setError('個股資料暫時無法更新。');});
      try {
        // Owner-authorized Source updates use the same bounded native controller.
        if(!memberNavigation)await requestNativeMarketUpdate(true);
        await Promise.all([load(true),loadHeatmap(true)]);
        if (tab === "waterfall") await refreshNasAnalytics(true);
        if (tab === "ranking") { await loadAnomalySnapshot(true); window.dispatchEvent(new Event("stock-lens-anomaly-updated")); }
      } catch(error) {
        if(!isRequestAbort(error))setError('市場資料暫時無法更新。');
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
    // R2 ranking uses the shared analytics stream; no legacy history request.
  }, [tab]);
  useEffect(() => {
    let start: number | null = null,
      delta = 0;
    const begin = (e: TouchEvent) => {
      start =
        window.scrollY <= 5 &&
        !(e.target instanceof Element&&e.target.closest("button,input,select,[role=slider]"))
          ? e.touches[0]?.clientY??null
          : null;
      delta = 0;
    };
    const move = (e: TouchEvent) => {
      if (start === null||!e.touches[0]) return;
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
  function scrollToMarketSearch() {
    // Wait for React to reveal the hub when leaving a stock detail page.
    requestAnimationFrame(() => {
      const target = document.querySelector('.market-tab-search') ?? document.getElementById('market-hub');
      target?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
    });
  }
  function choose(next: string) {
    if (next === "account") {
      if (isTrialEmbed) window.parent.postMessage({ type: "stock-lens:open-account" }, "https://stock-lens-trial-jacky.jacky450710.chatgpt.site");
      else window.location.href = "/account";
      return;
    }
    if(next==='ranking')setRankingIntent('institution');
    onTabChange(next);
    scrollToMarketSearch();
  }
  function toggle() {
    if (data?.id) toggleWatch(data.id);
  }
  function toggleWatch(symbol: string) {
    const next = watch.includes(symbol)
      ? watch.filter((v) => v !== symbol)
      : [...watch, symbol];
    setWatch(next);
    try{localStorage.setItem("stock-lens-watch", JSON.stringify(next));}catch{}
  }
  useEffect(()=>{const handler=(event:Event)=>{if((event as CustomEvent).detail?.id===data?.id)toggle()};window.addEventListener('stock-lens-watch-toggle',handler);return()=>window.removeEventListener('stock-lens-watch-toggle',handler)},[data?.id,watch]);
  const sourceNotice=error?(<div className="hub-empty">
            <p>部分資料暫未取得，保留可信資料。</p><details><summary>資料詳情</summary>{error}</details>
            <span>可按「強制重新整理」重試</span>
          </div>):null;
  return (
    <>
      <section id="market-hub" className={'market-hub'+(tab==='dashboard'?' td-home-hub':'')+(['today','waterfall','ranking'].includes(tab)?' compact-market-hub':'')} hidden={detailOpen}>
        <AppErrorBoundary key={tab} label={tabs.find(([id])=>id===tab)?.[1]||'市場分頁'}>
          <MarketTabContent render={()=> <>
        {!["dashboard","today","waterfall","ranking"].includes(tab) && (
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
              <button disabled={refreshing||(tab==="ranking"&&analytics.loading)} onClick={() => {if(tab==="ranking")void refreshNasAnalytics(true);else refreshFn.current();}}>
                {tab==="ranking"?(analytics.loading?"R2 續讀中…":"↻ 重新讀取 R2"):refreshing ? "更新中…" : memberNavigation?"↻ 重新讀取行情":"↻ 檢查官方更新"}
              </button>
              {tab==="ranking"?<small>法人日 {analytics.anomalies?.tradeDate||analytics.snapshot?.date||"讀取中"} · 行情日 {analytics.snapshot?.quoteDate||analytics.snapshot?.date||"讀取中"}</small>:tab!=="waterfall"&&flow&&<small>{flowStatusLine(flow.institutionalDate||flow.date,flow.onlineSources||[])}</small>}
            </div>
          </div>
        )}
        {tab==='ranking'&&<div className="ranking-info-line"><span>法人 {analytics.anomalies?.tradeDate||analytics.snapshot?.date||'讀取中'} · 行情 {analytics.snapshot?.quoteDate||analytics.snapshot?.date||'讀取中'}</span><button aria-label="重新讀取籌碼資料" title="重新讀取 R2" disabled={analytics.loading} onClick={()=>void refreshNasAnalytics(true)}><RefreshCw size={16}/></button></div>}
        {!["dashboard","today","waterfall","ranking"].includes(tab)&&sourceNotice}
        {tab === "dashboard" && !detailOpen && <TodayDashboard watch={watch} sourceNotice={sourceNotice} marketSnapshot={heatmap} onAnalyze={onAnalyze} onRanking={()=>{setRankingIntent('anomaly');onTabChange('ranking');scrollToMarketSearch();}}/>}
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
        {tab === "waterfall" && <NasFundFlowMap onPick={onAnalyze}/>}
        {tab === "ranking" && (
          <Suspense fallback={<RankingSkeleton/>}>
           {!analytics.stocks.length&&!analytics.error&&(analytics.loading||!analytics.snapshot)?<RankingSkeleton/>:<InstitutionalScreener key={rankingIntent} initialView={rankingIntent} onPick={onAnalyze} watch={watch} onToggleWatch={toggleWatch}/>}
          </Suspense>

        )}{" "}
        {tab === "watch" && (<>
          <LineWatchImport snapshot={analytics.snapshot} watch={watch} onToggleWatch={toggleWatch} onPick={onAnalyze}/>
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
                watch.map((id)=>{const quotes=analytics.snapshot?.quotes,quote=Array.isArray(quotes)?quotes.find(q=>q?.symbol===id):undefined;return <button key={id} onClick={()=>onAnalyze(id)}><span><b>{chineseStockName(id,quote?.name)}</b> <small>{id}</small><HoldingHealth lookup={health} id={id} compact/></span><span>{quote?`${formatPrice(quote.close,id)} · ${typeof quote.pct!=='number'||!Number.isFinite(quote.pct)?'漲跌待更新':(quote.pct>0?'+':'')+quote.pct.toFixed(2)+'%'}`:'立即分析 →'} <PriceLimitBadge quote={{symbol:id,close:quote?.close,changePercent:quote?.pct}}/></span></button>;})
              ) : (
                <p>尚未加入自選股。</p>
              )}
            </div>
          </div>
        </>)}
        <details className="hub-source"><summary>資料狀態</summary><p>
          {tab === "today" && heatmap
            ? `${heatmap.source}；共 ${heatmap.count} 檔一般個股，方塊大小僅依成交值。低可信度分類統一列入「其他／待分類」。`
            : flow
              ? `${flow.source}；共解析 ${flow.count} 檔一般個股，已排除 ETF／ETN。未取得資料不填 0；當日未發布時保留最近有效交易日。`
              : "資料以來源最新完整交易日為準。"}
        </p></details>
        {tab === "today" && !detailOpen && <YouTubeAnalysisEntry/>}
          </>}/>
        </AppErrorBoundary>
      </section>
      <MarketDock tab={tab} showAccount={isTrialEmbed||memberNavigation} onChoose={choose}/>
    </>
  );
}

// Evaluate tab markup inside its boundary, including cached data used directly in the markup.
function MarketTabContent({render}:{render:()=>ReactNode}){return render();}

export function MarketDock({tab,showAccount=false,onChoose}:{tab?:string;showAccount?:boolean;onChoose?:(id:string)=>void}){
  const items=showAccount?[...tabs,["account","我的",UserRound] as const]:tabs;
  return <ViewportDock><nav className="mobile-dock" style={{gridTemplateColumns:`repeat(${items.length},minmax(0,1fr))`}} aria-label="主要功能">
    {items.map(([id,label,Icon])=>{
      const entry=<><Icon/><span>{label}</span></>;
      const current=tab===id?'page' as const:undefined;
      return onChoose
        ?<button key={id} aria-current={current} onClick={()=>onChoose(id)}>{entry}</button>
        :<a key={id} aria-current={current} href={id==='account'?'/account':'/?tab='+id}>{entry}</a>;
    })}
  </nav></ViewportDock>;
}

function loadAnomalySnapshot(force=false){return refreshNasAnalytics(force).then(()=>getNasAnalyticsState().anomalies);}
