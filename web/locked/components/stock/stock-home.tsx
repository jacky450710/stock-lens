'use client';
import {TdccHoldingsPanel,TdccNotice} from './tdcc-holdings-panel';
import {useTdccHistory} from '@/lib/tdcc-client';
import {TDCC_DEFAULTS,type TdccSelection} from '@/lib/tdcc-holdings';
import {HoldingHealth,useHoldingHealth} from './holding-health';
import {isStockSymbol} from '@/lib/catalog';
import {dailyHistoryDisk,financialScreenDisk} from '@/lib/nas-analytics-disk';
import type {PublishedCompanyProfile,PublishedRevenue} from '@/lib/nas-financial-reports';
import {loadRevenueHistory} from '@/lib/revenue-history-client';
import {readApiJson} from '@/lib/client-api-error';
import {requestIntraday} from '@/lib/intraday-client-cache';
import type {CashFlowSummary,FinancialReport} from '@/lib/financial-report';
import {FundamentalsPanel} from './fundamentals-panel';
import {StockRuleDiagnosis} from './stock-rule-diagnosis';
import {stockDecisionScore,stockRuleDiagnosis} from '@/lib/stock-rule-diagnosis';
import './stock-detail-compact.css';
import {isReadableStockResponse,isTrustedStockPayload,STOCK_TRADING_DAY_TTL,waitForStockSelection} from '@/lib/stock-client-cache';
import {OtcQuoteReadout} from './otc-fallback-panels';
import {IntegratedObservation} from './integrated-observation';
import {applyInstitutionalContinuation} from '@/lib/institutional-refresh-state';
import {intradayErrorMessage} from '@/lib/intraday-source-policy';

import {premiumAssessment} from '@/lib/premium-assessment';
import {PremiumThemeToggle} from '../../preview/premium-theme';
import {rememberCanonicalMetric} from '@/lib/canonical-screen-history';
import {PremiumHero} from '@/preview/premium-hero';
import {PremiumSevenSteps,PremiumAssessmentDetails,PremiumOverviewSignals,PremiumCompanyBusiness} from '@/preview/premium-seven-steps';
import {StockChips} from './stock-chips';
import {MidnightF1} from '@/preview/midnight-f1';
import {MidnightPeerPe} from '@/preview/midnight-pe';
import {formatPrice,formatVolume} from '@/lib/price-format';
import {macdPlotWindow} from '@/lib/chart-view';
import {provisionalSeries,nasStockQuote} from '@/lib/live-market';
import {resolveStockData} from '@/lib/stock-resolved';
import {SevenAspects} from '@/components/stock/visuals/seven-aspects';
import {InstitutionalChart} from '@/components/stock/visuals/institutional-chart';
import {RevenueChart} from '@/components/stock/visuals/revenue-chart';
import {PeerPeChart} from '@/components/stock/visuals/peer-pe-chart';
import {StockDetailTabs,type StockDetailTab,stockTabFromSearch,STOCK_TAB_STORAGE} from '@/components/stock/stock-detail-tabs';
import {F1Cdp,SevenSteps} from '@/components/stock/stock-research-panels';
import {StockBullBear} from '@/components/stock/stock-bull-bear';
import {marketMovement} from '@/lib/market-movement';
import {DecisionOverview} from '@/components/stock/decision-overview';
import {StockEarningsCall,StockNewsVerification} from './news-briefing';
import {StockNewsPanel} from '@/components/stock/stock-news-panel';
import {GooayeBadge} from '@/components/stock/gooaye-badge';
import {ValuationRevenue} from '@/components/stock/revenue-trends';
import {cachedStock,rememberStock,stockQuery,stockRequestKey} from '@/lib/stock-client-cache';
import {intradayTechnical,assertIntradayPublication,chartTimeLabel} from '@/lib/intraday-candles';
import {IntradayChartStatus} from './intraday-chart-status';
import {CandleChart} from './candle-chart';
import {KDIndicator} from './kd-indicator';
import {CHART_RANGES,visibleBarCount} from '@/lib/chart-range';
import {formatIntradayPrice} from '@/lib/intraday-chart-presentation';
import {stockDisplayView} from '@/lib/stock-chart-state';
import {chineseStockName,visibleIndustry} from '@/lib/stock-display';
import type {Timeframe} from '@/lib/timeframes';
import {useCoreMode} from '@/lib/core-access';
import {DeductionPanel} from '@/components/stock/deduction-panel';
import {useEffect,useState,useRef,useMemo,useId} from 'react';
import {Search,Activity,RefreshCw,Info,BarChart3} from 'lucide-react';
import {RecentSignals} from './recent-signals';
import {selectedBarIndex} from '@/lib/chart-selection';
import {PatternPanel} from '@/components/stock/pattern-panel';
import {TradePlanPanel} from '@/components/stock/trade-plan-panel';
import {StockSearch} from '@/components/stock/stock-search';
import {DayTheme} from '@/components/stock/day-theme';
import {InstallApp} from '@/components/stock/install-app';
import {Skeleton} from '@/components/ui/skeleton';
import {MarketDock,MarketHub} from '@/components/stock/market-hub';
import {AppErrorBoundary} from '@/components/stock/app-error-boundary';
import {AnalysisShare} from '@/components/stock/analysis-share';

import {setDetailPriority} from '@/lib/stock-detail-priority';
import {sharedStockInstitutional} from '@/lib/shared-stock-institutional';
import {shareOfficialCorrection,useNasAnalytics} from '@/lib/nas-analytics-client';
import {currentCanonicalBars,cachedCanonicalBars} from '@/lib/canonical-screen-history';
import {readMarketSession,writeMarketSession} from '@/lib/market-session';
import {isRequestAbort} from '@/lib/request-timeout';

const fmt=(v:any,d=2)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('zh-TW',{maximumFractionDigits:d,minimumFractionDigits:d}):'—';
const historyDate=(bars:any[]|null|undefined)=>Array.isArray(bars)?bars.at(-1)?.date||'':'';
function preferredHistory(current:any[]|undefined,incoming:any[]){
 const previous=historyDate(current),next=historyDate(incoming);
 return next>previous||next===previous&&incoming.length>=(current?.length||0)?incoming:current;
}
type TechnicalTone='bullish'|'bearish'|'neutral'|'muted';
type TechnicalStatus={label:string;tone:TechnicalTone};
type KdPoint={k:number;d:number};
const missingSignal:TechnicalStatus={label:'資料不足',tone:'muted'};
function kdSignal(current:KdPoint|null,previous:KdPoint|null):TechnicalStatus{
 if(!current)return missingSignal;
 const {k,d}=current;
 if(previous&&k>d&&previous.k<=previous.d)return {label:'黃金交叉',tone:'bullish'};
 if(previous&&k<d&&previous.k>=previous.d)return {label:'死亡交叉',tone:'bearish'};
 if(k>80)return {label:'高檔觀察',tone:'neutral'};
 if(k<20)return {label:'低檔觀察',tone:'neutral'};
 return momentumSignal(k-d);
}
function momentumSignal(value:number|null|undefined):TechnicalStatus{
 if(value==null)return missingSignal;
 if(value===0)return {label:'動能持平',tone:'neutral'};
 return value>0?{label:'動能偏多',tone:'bullish'}:{label:'動能偏空',tone:'bearish'};
}
function TechnicalPill({status}:{status:TechnicalStatus}) {
 return <span className="technical-pill" data-tone={status.tone}>{status.label}</span>;
}
function MemberBanner(){const mode=useCoreMode();return <div className="unlocked-banner"><span>{mode==='unlocked'?'Stock Lens Premium · Unlocked・免登入':mode==='pending'?'確認會員狀態…':mode==='unauthorized'?'Stock Lens Premium · Locked・請登入或開通會員':`Stock Lens Premium · Locked・${mode==='trial'?'免費試用':mode==='admin'?'管理員':'授權會員'}`}</span>{mode!=='unlocked'&&<a href="/account">{['trial','member','admin'].includes(mode)?'我的會員':'登入 / 註冊'}</a>}</div>}
function Panel({title,tag,children,className=''}:any){return <section className={'panel '+className}><div className="panel-head"><h2>{title}</h2>{tag&&<span>{tag}</span>}</div>{children}</section>}
function Lines({series,colors=['#b45309','#087f8c'],bars=false}:any){const valid=(v:any)=>typeof v==='number'&&Number.isFinite(v),vals=series.flat().filter(valid),lo=Math.min(0,...vals),hi=Math.max(0,...vals),y=(v:number)=>115-(v-lo)/(hi-lo||1)*100;return <svg className="mini-chart" viewBox="0 0 300 130" role="img" aria-label="指標歷史走勢">{[20,65,115].map(n=><line key={n} x1="0" x2="300" y1={n} y2={n} stroke="var(--mm-border)"/>)}{series.map((s:any[],j:number)=>{if(bars)return s.map((v,i)=>valid(v)?<rect key={i} x={i*300/s.length} y={Math.min(y(v),y(0))} width={Math.max(1,300/s.length-1)} height={Math.max(1,Math.abs(y(v)-y(0)))} fill={v>=0?'var(--mm-coral)':'var(--mm-mint)'}/>:null);let d='',drawing=false;for(let i=0;i<s.length;i++){if(!valid(s[i])){drawing=false;continue;}d+=(drawing?' L':' M')+i*300/Math.max(1,s.length-1)+','+y(s[i]);drawing=true;}return <path key={j} d={d} fill="none" stroke={colors[j]} strokeWidth="1.8"/>})}</svg>}
export function StockHome({memberNavigation=false}:{memberNavigation?:boolean}){
 const [activeView,setActiveView]=useState('dashboard'),[recovery,setRecovery]=useState(0);
 useEffect(()=>{const params=new URLSearchParams(location.search);const tab=params.get('from')||params.get('tab')||readMarketSession('active-tab','dashboard');if(['dashboard','today','waterfall','ranking','watch'].includes(tab))setActiveView(tab);},[memberNavigation]);
 useEffect(()=>{writeMarketSession('active-tab',activeView);},[activeView]);
 function chooseMarketTab(tab:string){
  if(memberNavigation&&tab==='account'){location.assign('/account');return;}
  setActiveView(tab);
  const url=new URL(location.href);
  url.searchParams.set('tab',tab);
  for(const param of ['stock','from','detailTab'])url.searchParams.delete(param);
  history.replaceState({tab},'',url);
 }
 return <AppErrorBoundary label="Stock Lens" resetKey={`${activeView}:${recovery}`} navigation={<MarketDock tab={activeView} showAccount={memberNavigation} onChoose={tab=>{chooseMarketTab(tab);setRecovery(value=>value+1);}}/>}>
  <StockWorkspace memberNavigation={memberNavigation} activeView={activeView} setActiveView={setActiveView} chooseMarketTab={chooseMarketTab}/>
 </AppErrorBoundary>;
}
function StockWorkspace({memberNavigation,activeView,setActiveView,chooseMarketTab}:{memberNavigation:boolean;activeView:string;setActiveView:(tab:string)=>void;chooseMarketTab:(tab:string)=>void}){const [input,setInput]=useState('2383'),[sourceData,setData]=useState<any>(null),[busy,setBusy]=useState(false),[refreshingStock,setRefreshingStock]=useState(false),[refreshMessage,setRefreshMessage]=useState(''),[error,setError]=useState(''),[hoverIndex,setHoverIndex]=useState<number|null>(null);
 const nasAnalytics=useNasAnalytics();
 useEffect(()=>()=>setDetailPriority(''),[]);
 const clientScope=useId(),requestScope=memberNavigation?'private:'+clientScope:'public';
 const requestSequence=useRef(0),refreshLock=useRef(false),stockRequest=useRef<AbortController|null>(null);
 useEffect(()=>()=>stockRequest.current?.abort(),[]);
 const activeMarketGeneration=nasAnalytics.snapshot?.generationId;

 useEffect(()=>{const receive=(event:Event)=>{const incoming=(event as CustomEvent).detail;if(!incoming||!Array.isArray(incoming.days)||!Array.isArray(incoming.calendarDates))return;setData((previous:any)=>previous?applyInstitutionalContinuation(previous,incoming):previous);};window.addEventListener('stock-lens-institutional-data',receive);return()=>window.removeEventListener('stock-lens-institutional-data',receive);},[]);


 const [detailOpen,setDetailOpen]=useState(false),[selectedId,setSelectedId]=useState('');
 const health=useHoldingHealth(nasAnalytics,detailOpen||activeView==="watch");
 const [held,setHeld]=useState(false);
 useEffect(()=>setHeld(false),[selectedId,detailOpen]);
 const [visitedTabs,setVisitedTabs]=useState(()=>new Set<StockDetailTab>(['chips']));
 const [detailTab,setDetailTab]=useState<StockDetailTab>('chips');
 const [showTdccPlot,setShowTdccPlot]=useState(false);
 const [tdccSelection,setTdccSelection]=useState<TdccSelection>(TDCC_DEFAULTS);
 const tdcc=useTdccHistory(selectedId,detailOpen&&(detailTab==='tdcc'||detailTab==='technical'&&showTdccPlot),requestScope);
 const needsAssessment=visitedTabs.has('overview')||visitedTabs.has('decision')||detailTab==='overview'||detailTab==='decision';
 useEffect(()=>{if(detailOpen)setDetailTab(stockTabFromSearch(location.search,(()=>{try{return localStorage.getItem(STOCK_TAB_STORAGE)}catch{return null}})()));},[selectedId,detailOpen]);
 function switchDetailTab(tab:StockDetailTab){setVisitedTabs(old=>old.has(tab)?old:new Set([...old,tab]));setDetailTab(tab);try{localStorage.setItem(STOCK_TAB_STORAGE,tab)}catch{}const url=new URL(location.href);url.searchParams.set('detailTab',tab);history.replaceState(history.state,'',url);const anchor=document.getElementById('stock-tabs-anchor');if(anchor&&anchor.getBoundingClientRect().top<0)anchor.scrollIntoView({block:'start',behavior:'auto'})}
 function openDecisionSection(key=''){switchDetailTab('decision');requestAnimationFrame(()=>{const target=document.getElementById('premium-decision-'+key)||document.getElementById('premium-decision-analysis');if(target instanceof HTMLDetailsElement)target.open=true;target?.scrollIntoView({block:'start',behavior:'auto'})})}





 const [detailsError,setDetailsError]=useState<string[]>([]);
 const secondaryLoaded=useRef(new Set<string>()),revenueCompleted=useRef('');
 const enrich=detailTab==='overview'||detailTab==='fundamentals'||detailTab==='decision';
 const bullBearActive=detailTab==='bull-bear';
 const enrichChips=enrich||detailTab==='chips'||bullBearActive;
 const detailSymbol=detailOpen&&sourceData?.id===selectedId?selectedId:'';
 const [financialData,setFinancialData]=useState<{symbol:string;report:FinancialReport|null;publishedRevenue:boolean;revenueHistory:PublishedRevenue[];companyProfile:PublishedCompanyProfile|null;cashFlow:CashFlowSummary|null}|null>(null);
 const financialReport=financialData&&financialData.symbol===detailSymbol?financialData.report:null;
 const cashFlow=financialData?.symbol===detailSymbol?financialData.cashFlow:null;
 const publishedCompany=financialData?.symbol===detailSymbol?financialData.companyProfile:null;
 const financialMarket=detailSymbol?sourceData.market:'';
 useEffect(()=>{
  if(!detailSymbol||busy||refreshingStock||!['上市','上櫃'].includes(financialMarket))return;
  const controller=new AbortController();
  let active=true;
  const scope=`stock:${financialMarket}:${detailSymbol}` as const;
  const query=new URLSearchParams({id:detailSymbol,secondary:'1',dataset:'financials'});
  type PublishedStock={generationId:string;readAt:number;financialReport:FinancialReport|null;revenueHistory:PublishedRevenue[];companyProfile?:PublishedCompanyProfile|null;cashFlow?:CashFlowSummary|null};
  const apply=(value:{financialReport?:FinancialReport|null;revenueHistory?:PublishedRevenue[];companyProfile?:PublishedCompanyProfile|null;cashFlow?:CashFlowSummary|null})=>{
   if(!active)return;
   const rows=Array.isArray(value?.revenueHistory)?value.revenueHistory.filter(row=>typeof row?.month==='string'):[];
   setFinancialData(previous=>({symbol:detailSymbol,report:value.financialReport||
    (previous?.symbol===detailSymbol?previous.report:null),
    cashFlow:value.cashFlow===undefined?(previous?.symbol===detailSymbol?previous.cashFlow:null):value.cashFlow,
    revenueHistory:rows.length?rows:previous?.symbol===detailSymbol?previous.revenueHistory:[],
    companyProfile:value.companyProfile??(previous?.symbol===detailSymbol?previous.companyProfile:null),publishedRevenue:rows.length>0||
    (!!(previous?.symbol===detailSymbol&&previous.publishedRevenue))}));
   if(rows.length){
    const anchor=rows.at(-1)!.month;
    setData((old:any)=>old?.id===detailSymbol?{...old,revenue:rows,revenueHistory:rows,revenueMonth:anchor,
     datasets:{...old.datasets,revenue:{value:{rows},dataDate:anchor,status:'ready'}}}:old);
   }
  };
  void (async()=>{
   const retained=await financialScreenDisk<PublishedStock>(scope);
   if(retained&&Date.now()-retained.readAt<7*86400000)apply(retained);
   if(!active)return;
   try{
    const value=await stockQuery(stockRequestKey(detailSymbol,'financials',undefined,requestScope),'/api/stock?'+query,
     {cache:'no-store',signal:controller.signal},15*60_000,data=>data.id===detailSymbol&&data.secondaryDataset==='financials');
    if(!active)return;
    apply(value);
    if(value.generationId)void financialScreenDisk(scope,{generationId:value.generationId,readAt:Date.now(),
     financialReport:value.financialReport,revenueHistory:value.revenueHistory,companyProfile:value.companyProfile,cashFlow:value.cashFlow});
   }catch(error){if(!controller.signal.aborted&&!isRequestAbort(error))apply({});}
  })();
  return()=>{active=false;controller.abort();};
 },[detailSymbol,financialMarket,requestScope,busy,refreshingStock]);
 useEffect(()=>{secondaryLoaded.current.clear();revenueCompleted.current='';setDetailsError([]);},[selectedId]);
 useEffect(()=>{
  if(!detailSymbol||!enrichChips||busy||refreshingStock)return;
  let active=true;
  const controller=new AbortController();
  async function loadDetails(datasets:string[]){
   for(const dataset of datasets){
    const loadKey=dataset==='institutional'||dataset==='etf'?dataset+':'+(activeMarketGeneration||''):dataset;
    if(!active||secondaryLoaded.current.has(loadKey))continue;
    try{
     const publishedInstitutional=dataset==='institutional'&&!!activeMarketGeneration;
     const result=await stockQuery(stockRequestKey(detailSymbol,'secondary-'+dataset+':'+(activeMarketGeneration||''),undefined,requestScope),
      '/api/stock?id='+detailSymbol+'&secondary=1&dataset='+dataset+(dataset==='institutional'?'&refresh=1':''),{cache:'no-store',signal:controller.signal},
      publishedInstitutional?STOCK_TRADING_DAY_TTL:60_000,value=>value?.id===detailSymbol&&value.secondaryDataset===dataset,
      value=>!publishedInstitutional||!!value.marginEstimate&&value.datasets?.institutional?.value?.generationId===activeMarketGeneration);
     if(!active)return;
     if(dataset==='institutional')shareOfficialCorrection(detailSymbol,result);
     const temporaryGap=dataset==='institutional'&&!result.marginEstimate&&result.marginAvailability!=='missing'||
      dataset==='etf'&&!result.etfDecisionFlow&&!result.etfHoldingCoverage?.date;
     if(!temporaryGap)secondaryLoaded.current.add(loadKey);
     setDetailsError(old=>old.includes(dataset)?old.filter(key=>key!==dataset):old);
     setData((old:any)=>{
      if(old?.id!==detailSymbol||old.market!==result.market)return old;
      const {id,market,secondaryDataset,datasets:added,...fields}=result;
      if(dataset==='institutional'){
       fields.marginAvailability??='unavailable';
       const prior=old.datasets?.institutional?.value,current=added?.institutional?.value;
       if(!current?.generationId||fields.marginGeneration!==current.generationId||
          prior?.generationId&&prior.generationId>current.generationId)return old;
       // Absence in a new publication must also replace the old estimate.
       fields.marginEstimate=result.marginEstimate;
      }
      if(dataset==='valuation'){
       const valuation={...old.valuation,...fields.valuation};
       for(const key of ['pe','pb','yield']){
        const previous=old.valuation?.[key],next=valuation[key];
        if(Number.isFinite(previous?.value)&&(!Number.isFinite(next?.value)||previous.dataDate>next.dataDate))valuation[key]=previous;
       }
       const dates=['pe','pb','yield'].map(key=>valuation[key]?.dataDate).filter(Boolean).sort();
       fields.valuation=valuation;
       if(added?.valuation)added.valuation={...added.valuation,value:valuation,dataDate:dates.at(-1)||null};
      }
      return {...old,...fields,datasets:{...old.datasets,...added}};
     });
    }catch(error){
     if(active&&!controller.signal.aborted&&!isRequestAbort(error)){
      if(dataset!=='institutional'&&dataset!=='etf')secondaryLoaded.current.add(loadKey);
      setDetailsError(old=>old.includes(dataset)?old:[...old,dataset]);
     }
    }
   }
  }
  if(enrich)void loadDetails(['valuation']);
  void loadDetails(bullBearActive?['institutional']:enrich?['institutional','company','etf']:['institutional','etf']);
  return()=>{active=false;controller.abort();};
 },[detailSymbol,enrich,enrichChips,bullBearActive,busy,refreshingStock,requestScope,activeMarketGeneration]);
 useEffect(()=>{
  if(!detailSymbol||!enrich||busy||refreshingStock)return;
  let active=true;
  const controller=new AbortController();
  async function loadRevenue(){
   if(!enrich||revenueCompleted.current===detailSymbol||financialData?.symbol!==detailSymbol||financialData.publishedRevenue)return;
   try{
    const result=await loadRevenueHistory(detailSymbol,controller.signal,state=>{
     if(!active||!state.rows.length)return;
     setData((old:any)=>old?.id===detailSymbol?{...old,revenue:state.rows,revenueHistory:state.rows,revenueMonth:state.anchor,
      revenueTrends:{threeMonth:state.rows.slice(-3),sixMonth:state.rows.slice(-6)},
      datasets:{...old.datasets,revenue:{value:state,dataDate:state.anchor,status:state.complete?'ready':'partial'}}}:old);
    },fetch,sourceData.revenueHistory||[]);
    if(active){revenueCompleted.current=detailSymbol;if(!result?.rows.length)setDetailsError(old=>old.includes('revenue')?old:[...old,'revenue']);}
   }catch(error){if(active&&!controller.signal.aborted&&!isRequestAbort(error)){revenueCompleted.current=detailSymbol;setDetailsError(old=>old.includes('revenue')?old:[...old,'revenue']);}}
  }
  void loadRevenue();
  return()=>{active=false;controller.abort();};
 },[detailSymbol,enrich,busy,refreshingStock,financialData]);

 const originScroll=useRef(0),openingStock=useRef<string|null>(null);
 const [stockPool,setStockPool]=useState<{symbols:string[];source:string}>({symbols:[],source:''});
 const detailShowing=useRef(detailOpen);detailShowing.current=detailOpen;
 const activeViewRef=useRef(activeView);activeViewRef.current=activeView;
 useEffect(()=>{const sync=()=>{const saved=readMarketSession('stock-pool',{symbols:[],source:''});setStockPool({symbols:Array.isArray(saved.symbols)?saved.symbols.filter(symbol=>typeof symbol==='string'&&isStockSymbol(symbol)):[],source:typeof saved.source==='string'?saved.source:''});};sync();window.addEventListener('stock-lens-stock-pool',sync);return()=>window.removeEventListener('stock-lens-stock-pool',sync);},[]);
 function cancelStockRead(){
  requestSequence.current++;
  stockRequest.current?.abort();
  stockRequest.current=null;
  openingStock.current=null;
  refreshLock.current=false;
  setBusy(false);
  setRefreshingStock(false);
 }
 function closeDetail(){cancelStockRead();cancelHistoryRead();setDetailPriority('');const origin=readMarketSession('detail-origin',{tab:activeViewRef.current,scrollY:originScroll.current});setActiveView(origin.tab);setDetailOpen(false);const u=new URL(location.href);u.searchParams.delete('stock');u.searchParams.delete('from');u.searchParams.delete('detailTab');u.searchParams.set('tab',origin.tab);history.replaceState({tab:origin.tab},'',u);requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo({top:origin.scrollY,behavior:'auto'})))}
 useEffect(()=>{const back=(event:PopStateEvent)=>{if(!event.state?.indexMarket&&(!event.state?.indexParent||detailShowing.current))closeDetail();};window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back)},[]);
 function scrollToAnalysis(){requestAnimationFrame(()=>{const anchor=document.getElementById('stock-analysis-start');if(!anchor)return;const mobile=window.matchMedia('(max-width: 760px)').matches,reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;anchor.scrollIntoView({block:mobile?'start':'nearest',behavior:mobile&&!reduced?'smooth':'auto'});});}
 function openStock(id:string){
  if(!isStockSymbol(id))return;
  setDetailPriority(id);
  if(openingStock.current===id||(detailOpen&&selectedId===id&&sourceData?.id===id&&!error)){scrollToAnalysis();return;}
  if(!detailOpen){originScroll.current=window.scrollY;writeMarketSession('detail-origin',{tab:activeView,scrollY:window.scrollY});}
  cancelHistoryRead();
  setDetailOpen(true);setSelectedId(id);setInput(id);const u=new URL(location.href);u.searchParams.set('stock',id);u.searchParams.set('from',activeView);
  if(detailOpen)history.replaceState({stockDetail:true},'',u);else history.pushState({stockDetail:true},'',u);
  openingStock.current=id;void load(id);scrollToAnalysis();
 }
 useEffect(()=>{const id=new URLSearchParams(location.search).get('stock');if(id&&isStockSymbol(id)){setDetailPriority(id);setDetailOpen(true);setInput(id);setSelectedId(id);void load(id)}},[]);
 function returnToMarket(){if(history.state?.stockDetail)history.back();else closeDetail()}

 const [timeframe,setTimeframe]=useState<Timeframe|'hour60'|'minute15'>('day'),[priceMode,setPriceMode]=useState<'raw'|'adjusted'>('raw'),[historyData,setHistoryData]=useState<any>(null),[historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState('');
 const isIntraday=timeframe==='hour60'||timeframe==='minute15';
 const [ranges,setRanges]=useState<Record<Timeframe,number>>({day:0,week:0,month:0});
 const historyRequest=useRef<AbortController|null>(null),historyGeneration=useRef(0),historyAttempts=useRef(new Set<string>());
 function cancelHistoryRead(){
  historyGeneration.current++;
  historyRequest.current?.abort();
  historyRequest.current=null;
  historyAttempts.current.clear();
  setHistoryBusy(false);
 }
 useEffect(()=>()=>{historyGeneration.current++;historyRequest.current?.abort();},[]);
 const publishedRow=nasAnalytics.snapshot?.quotes.find(q=>q.symbol===selectedId);
 const primaryGeneration=sourceData?.id===selectedId?sourceData.dailyGeneration:null;
 const observedHistory=historyData?.symbol===selectedId?historyData:null;
 const publishedGeneration=observedHistory?.dailyGeneration&&
  observedHistory.dailyGeneration>(primaryGeneration||'')?observedHistory.dailyGeneration:primaryGeneration;
 const advertisedGeneration=activeMarketGeneration;
 const newerGeneration=!!publishedGeneration&&!!advertisedGeneration&&advertisedGeneration>publishedGeneration;
 const selectedMarket=publishedRow?.market||nasAnalytics.stocks.find(s=>s.symbol===selectedId)?.market||
  (sourceData?.id===selectedId?(sourceData.market==='上櫃'?'TPEx':'TWSE'):null);
 useEffect(()=>{historyGeneration.current++;historyRequest.current?.abort();historyRequest.current=null;historyAttempts.current.clear();setHistoryData({symbol:selectedId,raw:selectedMarket?currentCanonicalBars(selectedId,selectedMarket):[],adjusted:null,adjustmentStatus:'BUILDING'});setHistoryError('');setHistoryBusy(false);setTimeframe('day');setPriceMode('raw');setHoverIndex(null)},[selectedId]);
 useEffect(()=>{
  if(!detailOpen||!selectedId||!selectedMarket)return;
  let active=true;
  void cachedCanonicalBars(selectedId,selectedMarket).then(raw=>{
   if(active&&raw.length)setHistoryData((old:any)=>old?.symbol===selectedId
    ?{...old,raw:preferredHistory(old.raw,raw)}:{symbol:selectedId,raw});
  });
  return()=>{active=false;};
 },[detailOpen,selectedId,selectedMarket]);
 useEffect(()=>{
  if(!selectedId||!selectedMarket)return;
  const raw=preferredHistory(sourceData?.id===selectedId?sourceData.bars:undefined,
   historyData?.symbol===selectedId?historyData.raw||[]:[]);
  if(raw?.length)rememberCanonicalMetric(selectedId,selectedMarket,raw);
 },[sourceData?.id,sourceData?.bars,selectedId,selectedMarket,historyData]);
 useEffect(()=>{
  if(!detailOpen||!selectedMarket||!selectedId)return;
  let active=true;
  const expectedGeneration=publishedGeneration||nasAnalytics.snapshot?.generationId;
  if(!expectedGeneration)return;
  type DailyDisk={generationId:string;readAt:number;history:any};
  void dailyHistoryDisk<DailyDisk>(selectedMarket,selectedId).then(value=>{
   if(!active||!value||value.generationId!==expectedGeneration||value.history?.symbol!==selectedId||!Array.isArray(value.history.raw))return;
   setHistoryData((old:any)=>old?.symbol===selectedId&&old.dailyGeneration===expectedGeneration&&
    (old.raw?.length||0)>=(value.history.raw?.length||0)?old:value.history);
  });
  return()=>{active=false;};
 },[detailOpen,selectedId,selectedMarket,publishedGeneration,nasAnalytics.snapshot?.generationId]);
 useEffect(()=>{
  if(!publishedGeneration||!selectedId||!selectedMarket||sourceData?.id!==selectedId||!sourceData.bars?.length&&historyData?.dailyGeneration!==publishedGeneration)return;
  const history=historyData?.symbol===selectedId&&historyData.dailyGeneration===publishedGeneration&&
   (historyData.raw?.length>(sourceData.bars?.length||0)||publishedGeneration!==primaryGeneration)?historyData:{
    symbol:selectedId,raw:sourceData.bars,dailyGeneration:publishedGeneration,dailyTradeDate:sourceData.dailyTradeDate,
   };
  void dailyHistoryDisk(selectedMarket,selectedId,{generationId:publishedGeneration,readAt:Date.now(),history});
 },[publishedGeneration,primaryGeneration,selectedId,selectedMarket,sourceData?.bars,historyData]);
 async function ensureHistory(force=false,record=technicalActive&&needsHistoryReceipt,extend=false){
  if(!isStockSymbol(selectedId)||historyRequest.current)return;
  const symbol=selectedId,generation=historyGeneration.current;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15_000);
  historyRequest.current=controller;
  setHistoryBusy(true);setHistoryError('');
  try{
   const cached=selectedMarket?await cachedCanonicalBars(symbol,selectedMarket):[];
   if(generation!==historyGeneration.current)return;
   const stale=historySourceDate<historyTargetDate&&(!!publishedGeneration||historyDate(cached)<historyTargetDate);
   if(!publishedGeneration&&!extend&&!force&&!stale&&cached.length>1&&priceMode==='raw'&&!record)return;
   const url='/api/stock?id='+symbol+'&history=1'+(force||stale?'&refresh=1':'')+(extend?'&extend=1':'')+(priceMode==='adjusted'?'&adjusted=1':'');
   const result=await readApiJson(await fetch(url,{method:record?'POST':'GET',cache:'no-store',signal:controller.signal}));
   if(result?.symbol!==symbol||!Array.isArray(result.raw)||!result.raw.length)throw Error('STOCK_HISTORY_INVALID');
   if(generation!==historyGeneration.current)return;
   if(result.analysisReceipt)setData((old:any)=>old?.id===symbol?{...old,analysisReceipt:result.analysisReceipt}:old);
   setHistoryData((old:any)=>{
    if(old?.symbol!==symbol)return result;
    if(old.dailyGeneration&&(!result.dailyGeneration||old.dailyGeneration>result.dailyGeneration))return old;
    if(old.dailyGeneration!==result.dailyGeneration)return result;
    const keepAdjusted=historyDate(old.adjusted)>historyDate(result.adjusted);
    return {...result,raw:preferredHistory(old.raw,result.raw),...(keepAdjusted?{
     adjusted:old.adjusted,adjustmentVersion:old.adjustmentVersion,adjustmentStatus:old.adjustmentStatus,
    }:{})};
   });
  }catch(e:any){
   if(generation===historyGeneration.current)setHistoryError(e?.name==='AbortError'?'歷史 K 線讀取逾時':'歷史 K 線暫時無法取得');
  }finally{
   clearTimeout(timer);
   if(generation===historyGeneration.current){historyRequest.current=null;setHistoryBusy(false);}
  }
 }
 const [intraday15,setIntraday15]=useState<any>(null);
 const [intraday,setIntraday]=useState<any>(null),[intradayBusy,setIntradayBusy]=useState(false),[intradayError,setIntradayError]=useState(''),[intradayRefresh,setIntradayRefresh]=useState(0);

 useEffect(()=>{setIntraday(null);setIntraday15(null);setIntradayError('');},[selectedId]);
 const lastIntradayRefresh=useRef(0);
 const activeIntraday=timeframe==='minute15'?intraday15:intraday;
 const intradayBars=useMemo(()=>(Array.isArray(activeIntraday?.bars)?activeIntraday.bars:[]).filter((bar:any)=>typeof bar?.startTime==='string'&&[bar.open,bar.high,bar.low,bar.close].every(Number.isFinite)),[activeIntraday?.bars]);
 useEffect(()=>{
  if(!detailOpen||!selectedId||!(isIntraday&&detailTab==='technical'||detailTab==='decision'))return;
  const interval=detailTab==='decision'||timeframe==='minute15'?15:60;
  const force=intradayRefresh!==lastIntradayRefresh.current;
  lastIntradayRefresh.current=intradayRefresh;
  const controller=new AbortController();
  const assign=(value:any)=>{if(!controller.signal.aborted){if(interval===15)setIntraday15(value);else setIntraday(value);}};
  setIntradayBusy(true);setIntradayError('');
  void (async()=>{
   if(!force)await waitForStockSelection(controller.signal);
   if(controller.signal.aborted)return;
   const value=await requestIntraday(selectedId,interval,force,assign,controller.signal,true);
   assign(value);
   if(!controller.signal.aborted&&force&&value?.refreshFailed)setIntradayError(intradayErrorMessage(value)+' 保留最近有效資料。');
  })().catch(e=>{if(!controller.signal.aborted&&!isRequestAbort(e))setIntradayError(intradayErrorMessage(e));})
  .finally(()=>{if(!controller.signal.aborted)setIntradayBusy(false);});
  return()=>controller.abort();
 },[detailOpen,selectedId,timeframe,detailTab,intradayRefresh]);
 const chartPrice=isIntraday?formatIntradayPrice:formatPrice;
 const resolved=useMemo(()=>{
  const primary=sourceData?.id===selectedId?sourceData:null;
  const row=nasAnalytics.snapshot?.quotes.find(q=>q?.symbol===selectedId),cachedQuote=nasStockQuote(row,nasAnalytics.snapshot?.generatedAt);
  const history=historyData?.symbol===selectedId&&(!publishedGeneration||historyData.dailyGeneration===publishedGeneration)?historyData:null;
  const stock=nasAnalytics.stocks.find(s=>s?.symbol===selectedId);
  const currentSource=primary&&history?.dailyGeneration&&history.dailyGeneration!==primary.dailyGeneration?
   {...primary,bars:[],adjustedBars:null,datasets:{...primary.datasets,rawPrice:undefined,adjustedPrice:undefined}}:primary;
  const seed=currentSource||((cachedQuote||history?.raw?.length)?{id:selectedId,name:row?.name||stock?.name||selectedId,
   market:history?.market||((row?.market||stock?.market)==='TPEx'?'上櫃':'上市'),bars:history?.raw||[]}:null);
  const base=seed?resolveStockData(seed,{history,quote:history?.latestOfficialQuote||cachedQuote}):null;
  return sharedStockInstitutional(base,selectedId,nasAnalytics.snapshot,nasAnalytics.stocks);
 },[sourceData,selectedId,historyData,nasAnalytics.snapshot,nasAnalytics.stocks,publishedGeneration]);
 const hasVisibleQuote=!!resolved?.daily&&resolved?.id===selectedId;
 const peerPe=resolved?.peerPe||null;
 const assessment=useMemo(()=>needsAssessment?premiumAssessment(resolved,peerPe):undefined,[resolved,peerPe,needsAssessment]);
 const liveSeries=useMemo(()=>provisionalSeries(resolved?.bars||[],resolved?.quote),[resolved]);
 const view=useMemo(()=>{if(isIntraday){if(!intradayBars.length||activeIntraday?.symbol!==selectedId||(activeIntraday.intervalMinutes===15)!==(timeframe==='minute15'))return null;return {bars:intradayBars,analysis:intradayTechnical(intradayBars,selectedId,timeframe==='minute15'?15:60)};}if(!resolved)return null;const overlay=liveSeries.provisional?{...resolved,bars:liveSeries.bars}:resolved;const history={raw:liveSeries.bars,adjusted:resolved.adjustedBars,adjustmentVersion:resolved.adjustmentVersion};return stockDisplayView(overlay,history,timeframe,priceMode)},[resolved,timeframe,priceMode,liveSeries,activeIntraday,selectedId,intradayBars]);
 const displayMode=!isIntraday&&view&&'priceBasis' in view&&view.priceBasis.mode==='adjusted'?'adjusted':'raw';
 const showingRawFallback=!isIntraday&&priceMode==='adjusted'&&displayMode==='raw'&&!!view?.bars.length;
 const unit={day:'日',week:'週',month:'月',hour60:'根 60 分',minute15:'根 15 分'}[timeframe],modeLabel=isIntraday?(timeframe==='minute15'?'15 分 K':'60 分 K'):(displayMode==='adjusted'?'還原':'一般')+unit+' K';
 const officialRange=[historyData?.symbol===selectedId?historyData.recentOfficialRange:null,resolved?.recentOfficialRange].find(range=>range&&range.count===resolved?.bars?.length&&range.from===resolved?.bars?.[0]?.date&&range.through===resolved?.bars?.at(-1)?.date&&resolved.bars.at(-1)?.source==='TWSE 官方月成交行情');
 const currentQuote=resolved?.quote,daily=resolved?.daily,technicalDate=isIntraday?intradayBars.at(-1)?.startTime?chartTimeLabel(intradayBars.at(-1).startTime):null:view?.analysis?.indicatorInputDate||view?.bars?.at(-1)?.date||null;
 const dateQuote=currentQuote||(sourceData?.id===selectedId?sourceData.latestOfficialQuote:null);
 const ruleBars=resolved?.bars,rulePrice=dateQuote?.hasTrade===false?undefined:dateQuote?.price,ruleDate=dateQuote?.tradeDate;
 const ruleResult=useMemo(()=>detailOpen?stockRuleDiagnosis(ruleBars||[],selectedId,
  rulePrice!=null&&ruleDate?{price:rulePrice,date:ruleDate}:undefined):null,[detailOpen,ruleBars,selectedId,rulePrice,ruleDate]);
 const storedLast=resolved?.bars?.at(-1),previousDate=dateQuote?(dateQuote.previousTradeDate||null):(storedLast?.previousTradeDate||null),previousValue=dateQuote?dateQuote.previous:storedLast?.previousClose;
 const comparableVolume=!!(dateQuote?.canonical&&storedLast&&storedLast.date===dateQuote.tradeDate&&Number.isSafeInteger(storedLast.volume)&&Number.isSafeInteger(dateQuote.volume));
 const hasVolumeMismatch=comparableVolume&&storedLast.volume!==dateQuote.volume;
 const historyTargetDate=(dateQuote?.canonical?dateQuote.tradeDate:null)||publishedRow?.date||nasAnalytics.snapshot?.quoteDate||'';
 const historySourceDate=resolved?.historySourceDate||'';
 const historyStale=!!historyTargetDate&&historySourceDate<historyTargetDate;
 const technicalActive=detailTab==='technical'&&!isIntraday;
 const extendSelected=technicalActive&&!!publishedGeneration&&(timeframe!=='day'||ranges.day>0);
 const extendedHistoryReady=historyData?.dailyGeneration===publishedGeneration&&historyData?.extensionRequested===true;
 const needsHistoryReceipt=memberNavigation&&!!detailSymbol&&!sourceData?.analysisReceipt;
 const chartHistoryMissing=technicalActive&&(!view?.bars.length||
  priceMode==='adjusted'&&(showingRawFallback||historyDate(resolved?.adjustedBars)<historyTargetDate));
 useEffect(()=>{
  if(!detailOpen||!selectedId||busy||memberNavigation&&!detailSymbol)return;
  const record=!newerGeneration&&technicalActive&&needsHistoryReceipt&&(chartHistoryMissing||historyStale||(view?.bars.length||0)>=60);
  const extend=extendSelected&&!extendedHistoryReady;
  if(!historyStale&&!chartHistoryMissing&&!record&&!extend&&!newerGeneration)return;
  const key=JSON.stringify([selectedId,newerGeneration?advertisedGeneration:publishedGeneration,historyTargetDate,historyStale?'current':priceMode,record,extend]);
  if(historyRequest.current||historyAttempts.current.has(key))return;
  historyAttempts.current.add(key);
  void ensureHistory(newerGeneration,record,extend||newerGeneration&&extendSelected);
 },[detailOpen,selectedId,busy,detailSymbol,memberNavigation,technicalActive,needsHistoryReceipt,
  historyStale,historyTargetDate,chartHistoryMissing,priceMode,view?.bars.length,historyBusy,publishedGeneration,advertisedGeneration,newerGeneration,extendSelected,extendedHistoryReady]);
 const count=isIntraday?Math.min(50,view?.bars.length||0):visibleBarCount(view?.bars||[],CHART_RANGES[timeframe][ranges[timeframe]].months);
 const data=resolved?{...resolved,...view,bars:view?.bars||[],analysis:view?.analysis}:null;
 const changeMode=(tf:Timeframe|'hour60'|'minute15',pm:'raw'|'adjusted')=>{setTimeframe(tf);setPriceMode(tf==='hour60'||tf==='minute15'?'raw':pm);setHoverIndex(null)};
 async function load(id=input,force=false){
  if(!isStockSymbol(id)||force&&refreshLock.current)return;
  const sequence=++requestSequence.current;
  stockRequest.current?.abort();
  const controller=new AbortController(),{signal}=controller;
  stockRequest.current=controller;
  refreshLock.current=false;
  setRefreshingStock(false);
  if(force){refreshLock.current=true;setRefreshingStock(true);setRefreshMessage('正在重新讀取個股資料');}
  else{
   setBusy(true);const hit=cachedStock(id,memberNavigation);
   setData((old:any)=>old?.id===id?old:hit);setSelectedId(id);setRefreshMessage('');
  }
  setError('');setHoverIndex(null);
  try{
   if(!force)await waitForStockSelection(signal);
   if(signal.aborted)return;
   const published=!memberNavigation&&!!activeMarketGeneration;
   const j=await stockQuery(stockRequestKey(id,'stock:'+activeMarketGeneration,undefined,requestScope),
    '/api/stock?id='+encodeURIComponent(id)+(force?'&refresh=1':''),{method:memberNavigation?'POST':'GET',cache:'no-store',signal},
    published?STOCK_TRADING_DAY_TTL:0,value=>value?.id===id&&isReadableStockResponse(value),
    value=>value.dailyGeneration===activeMarketGeneration&&value.latestOfficialQuote?.canonical===true&&isTrustedStockPayload(value),force);
   if(signal.aborted||sequence!==requestSequence.current)return;
   rememberStock(j,memberNavigation);
   setData((old:any)=>{
    if(old?.id!==id)return j;
    const oldDate=old.latestQuoteDate||old.latestOfficialQuote?.tradeDate||old.priceDataDate||historyDate(old.bars);
    const date=j.latestQuoteDate||j.latestOfficialQuote?.tradeDate||j.priceDataDate||historyDate(j.bars);
    if(oldDate>date)return j.analysisReceipt?{...old,analysisReceipt:j.analysisReceipt}:old;
    if(j.dailyGeneration&&old.dailyGeneration!==j.dailyGeneration)return {...j,analysisReceipt:j.analysisReceipt||old.analysisReceipt};
    if(old.bars?.length&&!j.bars?.length)return {...old,analysisReceipt:j.analysisReceipt||old.analysisReceipt,dailyTechnical:j.dailyTechnical||old.dailyTechnical,quote:j.quote,latestOfficialQuote:j.latestOfficialQuote};
    return {...old,...j,analysisReceipt:j.analysisReceipt||old.analysisReceipt,datasets:{...old.datasets,...j.datasets}};
   });
   if(force){secondaryLoaded.current.clear();revenueCompleted.current='';setDetailsError([]);}
   if(force){const date=j.latestQuoteDate||j.priceDataDate||historyDate(j.bars);setRefreshMessage(date?'資料截至 '+date:'');}
  }catch(e){
   if(!signal.aborted&&!isRequestAbort(e)&&sequence===requestSequence.current){
    const message=e instanceof Error?e.message:'資料暫時無法取得';
    if(force){setRefreshMessage('更新失敗 · '+message);if(!hasVisibleQuote)setError(message);}
    else setError(message);
   }
  }finally{
   if(sequence===requestSequence.current){
    stockRequest.current=null;
    openingStock.current=null;
    refreshLock.current=false;
    setBusy(false);
    setRefreshingStock(false);
   }
  }
 }

 const a=data?.analysis,n=(data?.bars?.length||0)-1,selected=hoverIndex===null?n:Math.max(0,Math.min(n,hoverIndex)),k=a?.kd?.[n],bull=a?.up;
 const kdStatus=kdSignal(k,a?.kd?.[n-1]),macdStatus=momentumSignal(a?.hist?.[n]);
 const macdHistory=a&&detailTab==='technical'?macdPlotWindow(a).hist:[];
 const shortStructure=isIntraday&&a&&'shortStructure' in a?a.shortStructure:null;
 const maStatus:TechnicalStatus=shortStructure==='bullish'?{label:'短均多排',tone:'bullish'}
  :shortStructure==='bearish'?{label:'短均空排',tone:'bearish'}
  :shortStructure==='neutral'?{label:'均線糾結／整理',tone:'neutral'}
  :a?.aligned==null?missingSignal:a.aligned?{label:'多頭排列',tone:'bullish'}:{label:'未完整多排',tone:'neutral'};
 const technicalStatuses: [string,TechnicalStatus][]=[
  ['趨勢方向',bull==null?missingSignal:bull?{label:'短線偏多',tone:'bullish'}:{label:'短線偏弱',tone:'bearish'}],
  ['均線結構',maStatus],
  ['KD 指標',kdStatus],
  ['MACD',macdStatus],
  ['量能狀況',a?.vr==null?missingSignal:a.vr>1.5?{label:'量能放大',tone:'bullish'}:a.vr<.7?{label:'量能收斂',tone:'neutral'}:{label:'接近均量',tone:'neutral'}],
 ];
 const technicalProvisional=isIntraday?view?.bars.at(-1)?.provisional:displayMode==='raw'&&liveSeries.provisional;
 const technicalTag=technicalProvisional?'盤中暫估 · '+technicalDate:modeLabel+' · '+technicalDate;
 return <main className={"premium-preview premium-main premium-production"+(detailOpen?" stock-detail-compact":"")}><header><a className="brand" href="/"><span className="brand-icon"><Activity size={22}/></span><b>股析<span>STOCK LENS</span><small className="by-jacky">By Jacky</small></b></a><div className="premium-header-actions"><InstallApp/><PremiumThemeToggle/></div><div className="top-right">台灣市場 <span className="divider">/</span> 個股研究工作台</div></header><div className="unlocked-banner"><span>Stock Lens Premium</span>{memberNavigation?<MemberBanner/>:<span>獨立預覽 · 免登入</span>}</div>{!detailOpen&&['today','waterfall','ranking','watch'].includes(activeView)?<div className="market-tab-search"><StockSearch key={activeView} compact quotes={nasAnalytics.snapshot?.quotes} busy={busy} onSearch={openStock}/></div>:(activeView!=='dashboard'&&activeView!=='ranking'||detailOpen)&&<><div className="toolbar"><div><div className="eyebrow">MARKET INTELLIGENCE</div><h1>Stock Lens<span> Premium</span></h1></div><StockSearch quotes={nasAnalytics.snapshot?.quotes} busy={busy} onSearch={openStock}/></div><div className="context"><span>日線分析 <i>・</i> 上市／上櫃</span><div className="quick">快速查詢 {['2383','2330','2317','0050'].map(id=><button key={id} disabled={busy} onClick={()=>openStock(id)}>{id}</button>)}</div></div></>}<MarketHub health={health} memberNavigation={memberNavigation} onRefreshStock={data?()=>load(data.id,true):undefined} data={sourceData} activeTab={activeView} detailOpen={detailOpen} onTabChange={tab=>{cancelStockRead();cancelHistoryRead();setDetailPriority('');setDetailOpen(false);chooseMarketTab(tab);}} onAnalyze={openStock}/>
 {detailOpen&&<AppErrorBoundary label="個股分析" resetKey={`${selectedId}:${detailTab}`}>
 {<div id="stock-analysis-start" className="context stock-detail-safe-top" style={{scrollMarginTop:16}}><button onClick={returnToMarket}>← 返回{activeView==='ranking'?'籌碼排行榜':activeView==='watch'?'自選':activeView==='dashboard'?'今日':activeView==='today'?'熱力圖':'原頁面'}</button>{stockPool.symbols.includes(selectedId)&&<div className="stock-pool-nav" aria-label="股池快速切換"><button aria-label="股池上一檔" disabled={stockPool.symbols.indexOf(selectedId)<=0} onClick={()=>openStock(stockPool.symbols[stockPool.symbols.indexOf(selectedId)-1])}>‹</button><span>{stockPool.symbols.indexOf(selectedId)+1} / {stockPool.symbols.length}</span><button aria-label="股池下一檔" disabled={stockPool.symbols.indexOf(selectedId)>=stockPool.symbols.length-1} onClick={()=>openStock(stockPool.symbols[stockPool.symbols.indexOf(selectedId)+1])}>›</button></div>}<b>{chineseStockName(data?.id||selectedId,data?.name)} 個股分析</b></div>}
 {hasVisibleQuote&&<div className="stock-data-tools"><span>行情 {dateQuote?.tradeDate||storedLast?.date}{storedLast?.date?' · 歷史至 '+storedLast.date:''}</span><button disabled={refreshingStock||busy} onClick={()=>load(selectedId,true)}>{refreshingStock?'讀取中…':'↻ 重新讀取'}</button></div>}
 {refreshMessage&&<p className="stock-data-status" role="status">{refreshMessage}</p>}
 {memberNavigation&&sourceData?.id===selectedId&&sourceData.analysisReceipt&&
 <p className="stock-data-status" role="status">分析紀錄已同步 · {sourceData.analysisReceipt.tradeDate}{sourceData.analysisReceipt.remaining!=null?' · 剩餘 '+sourceData.analysisReceipt.remaining+' 次':''}</p>}
 {enrich&&detailsError.length>0&&<p className="stock-data-status">部分資料暫未取得 · {detailsError.map(key=>({valuation:'估值',company:'公司資料',institutional:'法人明細',etf:'ETF 持股',revenue:'營收'}[key]||key)).join('、')}</p>}

 {error&&!hasVisibleQuote&&<div className="error" role="alert"><Info size={20}/><div><b>目前無法完成分析</b><p>{error}</p></div><button onClick={()=>load(selectedId,true)}>強制重新取得</button></div>}
 {busy&&!hasVisibleQuote&&<div className="loading" role="status"><RefreshCw className="spin"/><b>正在載入行情…</b><p>最近有效籌碼與報價先顯示，其他資料背景載入。</p></div>}
 {<><PremiumHero data={resolved} financialReport={financialReport} cashFlow={cashFlow} id={selectedId} decisionScore={stockDecisionScore(ruleResult,held)} decisionScoreDate={ruleResult?.date} onWatch={()=>window.dispatchEvent(new CustomEvent('stock-lens-watch-toggle',{detail:{id:selectedId}}))}/>
 <HoldingHealth lookup={health} id={selectedId}/>
 <GooayeBadge key={selectedId} symbol={selectedId}/>
 <div id="stock-tabs-anchor"/><StockDetailTabs value={detailTab} onChange={switchDetailTab}/>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-overview" aria-labelledby="stock-tab-overview" hidden={detailTab!=="overview"}>{(visitedTabs.has('overview')||detailTab==='overview')&&<><PremiumSevenSteps data={resolved} assessment={assessment} comparison={peerPe} onDecision={openDecisionSection}/>
 <PremiumOverviewSignals data={resolved} assessment={assessment} comparison={peerPe} onDecision={()=>openDecisionSection()}/></>}</div>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-chips" aria-labelledby="stock-tab-chips" hidden={detailTab!=="chips"}>{(visitedTabs.has('chips')||detailTab==='chips')&&<StockChips data={resolved} marginFailed={detailsError.includes('institutional')||(!detailSymbol&&!busy)} institutionalDate={sourceData?.institutionalDate}/>}</div>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-tdcc" aria-labelledby="stock-tab-tdcc" hidden={detailTab!=='tdcc'}>
  {detailTab==='tdcc'&&<TdccHoldingsPanel history={tdcc.history} loading={tdcc.loading} bars={resolved?.bars??[]}
   selection={tdccSelection} onSelect={setTdccSelection}/>}
 </div>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-technical" aria-labelledby="stock-tab-technical" hidden={detailTab!=="technical"}>{(visitedTabs.has('technical')||detailTab==='technical')&&<>
 <Panel title="📊 價格與成交量" tag={technicalProvisional?modeLabel+" · 盤中暫估":modeLabel}><div className="chart-tools" style={isIntraday?{padding:'6px 14px 2px'}:undefined}><div className="range" aria-label="K 線週期">{([["minute15","15 分"],["hour60","60 分"],["day","日 K"],["week","週 K"],["month","月 K"]] as const).map(([tf,label])=><button key={tf} aria-pressed={timeframe===tf} className={timeframe===tf?"selected":""} onClick={()=>changeMode(tf,displayMode)}>{label}</button>)}</div><div className="range" aria-label="價格模式" style={isIntraday?{display:'none'}:undefined}>{([["raw","一般"],["adjusted","還原"]] as const).map(([pm,label])=><button key={pm} disabled={isIntraday} aria-pressed={displayMode===pm} className={displayMode===pm?"selected":""} onClick={()=>changeMode(timeframe,pm)}>{label}</button>)}</div><div className="range" role="group" aria-label="K 線副圖"><button type="button" aria-pressed={showTdccPlot} className={showTdccPlot?"selected":""} onClick={()=>setShowTdccPlot(value=>!value)}>大戶</button></div></div>{isIntraday&&<IntradayChartStatus interval={timeframe==='minute15'?15:60} snapshot={activeIntraday} busy={intradayBusy} error={intradayError} onRetry={()=>setIntradayRefresh(n=>n+1)}/>}{!isIntraday&&displayMode==='raw'&&officialRange&&<p className="stock-official-chart-range">證交所備援：{officialRange.from}～{officialRange.through} · {officialRange.count} 根日 K。更早資料未由此來源提供。</p>}{!isIntraday&&hasVolumeMismatch&&<p role="status">日線成交量（{storedLast.source||'歷史來源'}）與同日官方行情不同。量比沿用同一歷史序列，不混算。</p>}{!isIntraday&&!view&&resolved?.market==='上櫃'&&<OtcQuoteReadout data={resolved}/>}{!isIntraday&&historyBusy&&<p role="status">{priceMode==='adjusted'?'正在取得還原價格資料…':'正在取得歷史價格資料…'}</p>}{showingRawFallback&&!historyBusy&&<p role="status" className="stock-adjusted-period">還原資料尚未齊備，先顯示一般{unit} K。 <button onClick={()=>ensureHistory(false)}>重試</button></p>}
 {!isIntraday&&!historyBusy&&!showingRawFallback&&historyError&&<p role="alert">{historyError} <button onClick={()=>ensureHistory(true)}>重試</button></p>}
 {!isIntraday&&displayMode==='adjusted'&&resolved?.adjustedBars?.length>0&&<p role="status" className="stock-adjusted-period">還原有效期間 {resolved.adjustedBars[0].date}～{resolved.adjustedBars.at(-1).date} · {resolved.adjustedBars.length} 根{resolved.resolvedAdjustedData?.validation?.complete?'':' · 部分歷史'}</p>}<div className="chart-tools" style={isIntraday?{padding:'4px 14px'}:undefined}><div className="legend chart-ma-values">{[['MA5','m5','var(--mm-amber)'],['MA10','m10','var(--mm-blue)'],['MA20','m20','var(--mm-mint)'],['MA60','m60','var(--candle-ma60)']].map(([label,key,color])=><span key={key} style={{color}}>{label} <b>{formatPrice(a?.[key]?.[selected],data?.id)}</b></span>)}<small className="chart-selected-date">{data?.bars[selected]?.date?chartTimeLabel(data.bars[selected].date):''}</small></div><div className="range">{!isIntraday&&CHART_RANGES[timeframe].map((range,i)=><button aria-pressed={ranges[timeframe]===i} className={ranges[timeframe]===i?'selected':''} onClick={()=>{setRanges(r=>({...r,[timeframe]:i}));setHoverIndex(null);if(!publishedGeneration&&timeframe!=='day')void ensureHistory()}} key={range.label}>{range.label}</button>)}</div></div>{view?<CandleChart key={timeframe+':'+displayMode} data={data} count={count} hoverIndex={hoverIndex} onHover={setHoverIndex} compactLatestTime={isIntraday}
  tdccPlot={showTdccPlot&&tdcc.history?.length?{history:tdcc.history,selection:tdccSelection,onSelect:setTdccSelection}:undefined}/>:<div className="empty-chart"><BarChart3 size={40}/><p>{isIntraday?`目前無可驗證的 ${timeframe==='minute15'?15:60} 分鐘分時資料`:'成功取得行情後顯示 K 線與均線'}</p></div>}
 {showTdccPlot&&!tdcc.history?.length&&<TdccNotice loading={tdcc.loading}/>}
 </Panel>
 {view&&<Panel title="成交量分析" tag={"近 60 "+unit}>
  <div className="indicator-values"><span>量比 <b>{a?.vr!=null?fmt(a.vr)+' 倍':'—'}</b></span></div>
  {data?.bars?.length>0&&<Lines series={[data.bars.slice(-60).map((v:any)=>v.volumeBasisPending?null:v.volume/1000)]} bars/>}
  <div className="signal">{a?.vr!=null?(a.vr>1.5?`相對近期 ${a.volumeSamples} 根有效均量放大`:a.vr<.7?'量能收斂':'量能接近近期平均'):a?.volumeBasisPending?'最新收盤量與歷史來源不同，量比暫不比較。':'等待資料'}</div>
 </Panel>}
 {view&&<>
 <Panel title="🔎 技術分析總覽" tag={technicalTag} className="technical-overview">
  <dl className="technical-summary">{technicalStatuses.map(([label,status])=><div key={label}>
   <dt>{label}</dt><dd><TechnicalPill status={status}/></dd>
  </div>)}</dl>
  {a?.score!=null&&<div className="technical-score">
   <div><span>多方條件符合</span><strong>{a.score} / 5</strong></div>
   <progress aria-label="多方條件符合" value={a.score} max={5}/>
  </div>}
 </Panel>
 <Panel title="價格觀察" tag={(isIntraday?view?.bars.at(-1)?.provisional:liveSeries.provisional)?"盤中暫估 · "+(isIntraday?chartTimeLabel(view.bars.at(-1).date):technicalDate):"近 20 "+unit}><div className="rows"><div><span>支撐參考</span><b className="green">{chartPrice(a?.support,data?.id)}</b></div><div><span>壓力參考</span><b className="red">{chartPrice(a?.resistance,data?.id)}</b></div><div><span>MA20 位置</span><b>{chartPrice(a?.m20[n],data?.id)}</b></div></div><p className="pad">{a&&a.up!==null?(bull?'觀察回測 MA20時能否守穩；突破壓力需搭配量能確認。':'觀察支撐是否守穩；重返 MA20前保守看待反彈。'):'取得行情後產生觀察重點。'}</p></Panel>
 <div className="technical-indicators">
  <Panel title="KD 指標" tag="9, 3, 3" className="technical-indicator">
   <KDIndicator points={a?.kd??[]} dates={data.bars.slice(-60).map((bar:any)=>bar.date)} modeLabel={modeLabel} provisional={technicalProvisional}/>
  </Panel>
  <Panel title="MACD 指標" tag="12, 26, 9" className="technical-indicator">
   <div className="technical-indicator-status"><TechnicalPill status={macdStatus}/></div>
   <dl className="technical-values">
    {([['DIF',a?.dif[n]],['DEM',a?.dea[n]],['OSC',a?.hist[n]]] as const).map(([label,value])=>
     <div key={label}><dt>{label}</dt><dd data-tone={value>0?'bullish':value<0?'bearish':'muted'}>{fmt(value)}</dd></div>)}
   </dl>
   {macdHistory.length>0&&<Lines series={[macdHistory]} bars/>}
  </Panel>
 </div>

 <details className="stock-secondary"><summary>均線扣抵與型態明細</summary> <DeductionPanel data={a?.deductions}/><PatternPanel data={view?data:null}/></details>
 <Panel title="✨ 近期訊號" tag={modeLabel}><RecentSignals analysis={a} bars={data.bars}/></Panel>
 </>}
 {storedLast&&<F1Cdp data={resolved} levelsOnly/>}
 <StockRuleDiagnosis key={selectedId} symbol={selectedId} result={ruleResult} held={held} onHeldChange={setHeld}/>
 </>}</div>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-decision" aria-labelledby="stock-tab-decision" hidden={detailTab!=="decision"}>{(visitedTabs.has('decision')||detailTab==='decision')&&<><IntegratedObservation data={resolved} fifteen={intraday15} sixty={intraday}/><PremiumAssessmentDetails data={resolved} assessment={assessment} comparison={peerPe}/><details className="stock-secondary"><summary>七步詳細評估</summary><SevenSteps data={resolved}/></details><Panel className="premium-f1" title="F1 闖 CDP｜60 分智慧共振" tag="雙週期觀察"><MidnightF1 data={resolved} intraday={intraday} onIntraday={setIntraday} requestScope={requestScope} active={detailTab==='decision'}/></Panel><div id="premium-decision-analysis">{sourceData&&<DecisionOverview data={resolved} variant="detail"/>}</div><details className="stock-secondary"><summary>條件式計畫與風報試算</summary>
 {view&&<TradePlanPanel key={a?.tradePlan?.cacheKey} plan={a?.tradePlan}/>}
 </details><AnalysisShare data={view?data:null}/></>}</div>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-bull-bear" aria-labelledby="stock-tab-bull-bear" hidden={!bullBearActive}>
  {bullBearActive&&resolved?.id===selectedId&&(()=>{
   const confirmed=dateQuote?.canonical&&dateQuote.quoteType==='official-daily'?dateQuote:null;
   const date=[confirmed?.tradeDate,publishedRow?.date,historySourceDate].filter(Boolean).sort().at(-1)||'';
   const movement=marketMovement(confirmed,!!confirmed&&confirmed.hasTrade!==false&&confirmed.tradeDate===date);
   const quoteCurrent=confirmed?.tradeDate===date&&!movement.issues.length;
   const publishedClosing=publishedRow&&publishedRow.date===date&&!publishedRow.changeComparisonOnly?publishedRow:null;
   const market=resolved.market==='上櫃'?'TPEx':'TWSE';
   const revenue=financialData?.symbol===selectedId&&financialData.revenueHistory.length?financialData.revenueHistory:
    resolved.resolvedRevenueData?.validation?.valid===true?resolved.resolvedRevenueData.value?.rows:undefined;
   return <StockBullBear key={selectedId} input={{symbol:selectedId,market:resolved.market,date,
    bars:resolved.bars.filter((bar:{provider?:string})=>bar.provider==='nas-r2').slice(-65),
    historyVerified:resolved.resolvedPriceSeries?.validation?.valid===true,
    calendar:nasAnalytics.snapshot?.calendarByMarket?.[market],
    changePercent:quoteCurrent?movement.percent:publishedClosing?.pct??null,
    previousClose:quoteCurrent?confirmed.previous:publishedClosing?.previousClose??null,
    institution:resolved.resolvedInstitutionalData?.value,margin:resolved.marginEstimate,marginGeneration:resolved.marginGeneration,
    marginChanges:resolved.chipDetail?.margin,tdcc:tdcc.history,intraday:[intraday15,intraday],revenue}}/>;
  })()}
 </div>
 <div className="stock-tab-panel" role="tabpanel" id="stock-panel-fundamentals" aria-labelledby="stock-tab-fundamentals" hidden={detailTab!=="fundamentals"}>{(visitedTabs.has('fundamentals')||detailTab==='fundamentals')&&<>
 <FundamentalsPanel data={resolved} comparison={peerPe} publishedCompany={publishedCompany}
  forecastActive={detailTab==='fundamentals'} forecastScope={requestScope} forecastQuotes={nasAnalytics.snapshot?.quotes}
  report={financialReport} cashFlow={cashFlow} financialLoading={!!detailSymbol&&financialData?.symbol!==detailSymbol}/>
 <StockEarningsCall symbol={selectedId} active={detailTab==='fundamentals'}/>
 <StockNewsVerification symbol={selectedId} active={detailTab==='fundamentals'}/>
 <StockNewsPanel key={detailSymbol} symbol={detailSymbol} active={detailTab==='fundamentals'} data={resolved?.newsSnapshot}/></>}</div></>}
 </AppErrorBoundary>}
 <footer className="stock-disclaimer">研究參考，不構成投資建議。</footer></main>
}
