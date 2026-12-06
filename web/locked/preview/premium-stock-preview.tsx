import {useMemo,useState} from 'react';
import {Activity,ArrowUpRight,ArrowDownRight,Clock3,ChartNoAxesCombined,ChevronDown,Compass,Crown,Flag,Home,Layers3,ShieldCheck,Star,TrendingUp,Wallet} from 'lucide-react';
import {resolveStockData} from '@/lib/stock-resolved';
import {decisionOverview} from '@/lib/decision-scoring';
import {formatPrice,formatVolume} from '@/lib/price-format';
import {PremiumInstitutionalChart} from './premium-institutional';
import {PremiumTechnical} from './premium-technical';
import {DecisionOverview} from '@/components/stock/decision-overview';
import {DecisionState} from '@/components/stock/decision-state';
import {InstitutionalPeriods} from '@/components/stock/fund-health-beta';
import {StockEtfEvidence,SevenSteps} from '@/components/stock/stock-research-panels';
import {ValuationRevenue} from '@/components/stock/revenue-trends';
import {StockNewsPanel} from '@/components/stock/stock-news-panel';
import {FlowPanel} from '@/components/stock/flow-panel';
import {RevenueChart} from '@/components/stock/visuals/revenue-chart';
import {MidnightPeerPe} from './midnight-pe';
import {MidnightF1} from './midnight-f1';
import {PremiumSevenSteps} from './premium-seven-steps';
import fixture from './fixture.json';
const tabs=[{id:'overview',name:'總覽'},{id:'chips',name:'籌碼'},{id:'technical',name:'技術'},{id:'decision',name:'決策'},{id:'fundamentals',name:'基本面'}] as const;
type Tab=typeof tabs[number]['id'];
export function PremiumStockPreview(){
 const data=useMemo(()=>resolveStockData(fixture.data),[]),view=useMemo(()=>decisionOverview(data),[data]);
 const [tab,setTab]=useState<Tab>('overview'),[starred,setStarred]=useState(false),[dock,setDock]=useState('今日');
 const quote=data.resolvedQuoteData.validation.valid&&!data.resolvedQuoteData.validation.publicationFailed?data.daily:null,change=quote?.change,pct=quote?.changePct;
 function selectTab(next:Tab){setTab(next);requestAnimationFrame(()=>document.getElementById('premium-tabs-anchor')?.scrollIntoView({block:'start'}));}
 return <div className="premium-preview">
  <header className="premium-header"><div className="premium-brand"><span><ChartNoAxesCombined size={22}/></span><div><b>Stock Lens</b><small>PREMIUM PREVIEW</small></div></div><span className="premium-preview-badge"><Crown size={15}/>獨立預覽</span></header>
  <main className="premium-main">
   <div className="premium-data-notice" role="note"><ShieldCheck size={16}/><span>本地合成預覽資料 · 非當日正式行情</span></div>
   <section className="premium-quote premium-card" aria-label="個股核心行情">
    <div className="premium-stock-heading"><div><span className="premium-stock-code">{data.id} · {data.market||'台股'} · {data.company?.industry||data.industry||''}</span><h1>{data.name}</h1></div><button type="button" className={starred?'premium-star selected':'premium-star'} aria-label={starred?'移除預覽自選':'加入預覽自選'} aria-pressed={starred} onClick={()=>setStarred(s=>!s)}><Star size={22} fill={starred?'currentColor':'none'}/></button></div>
    <div className="premium-quote-price"><strong>{formatPrice(quote?.close,data.id)}</strong><span>TWD</span><span className={change!=null&&change<0?'premium-change negative':'premium-change'}>{change!=null&&change<0?<ArrowDownRight size={18}/>:<ArrowUpRight size={18}/>}<span>{change!=null&&change>0?'+':''}{formatPrice(change,data.id)}</span> ({pct?.toLocaleString('zh-TW',{maximumFractionDigits:2})}%)</span></div>
    <div className="premium-quote-stats">{[['開盤',formatPrice(quote?.open,data.id)],['最高',formatPrice(quote?.high,data.id)],['最低',formatPrice(quote?.low,data.id)],['成交量',formatVolume(quote?.volume!=null?quote.volume/1000:null)+' 張']].map(([label,value])=><div key={label}><span>{label}</span><b>{label==='成交量'?value.replace(' 張',''):value}{label==='成交量'&&<small>張</small>}</b></div>)}</div>
    <p className="premium-quote-date"><Clock3 size={14}/>預覽行情日 {quote?.date}<span>本地合成</span></p>
   </section>
   <div id="premium-tabs-anchor" aria-hidden="true"/><nav className="premium-tabs" id="premium-tabs" role="tablist" aria-label="個股分析頁籤">{tabs.map(t=><button type="button" id={'premium-tab-'+t.id} key={t.id} role="tab" aria-selected={tab===t.id} aria-controls={'premium-panel-'+t.id} onClick={()=>selectTab(t.id)}>{t.name}</button>)}</nav>
   <div role="tabpanel" id="premium-panel-overview" aria-labelledby="premium-tab-overview" hidden={tab!=='overview'}>
    {tab==='overview'&&<section className="panel premium-f1 premium-f1-feature"><div className="panel-head"><h2>F1 闖 CDP</h2><button className="premium-inline-badge premium-link-button" onClick={()=>selectTab('decision')}>五價位關卡 →</button></div><MidnightF1 data={data}/></section>}
    <PremiumSevenSteps data={data}/>
    <section className="premium-card premium-overview-summary"><div className="premium-card-heading"><h2>Stock Lens 決策摘要</h2><Compass size={19}/></div><div className="premium-summary-metrics"><div><span>綜合評分</span><b>{view.total??'—'}<small> / 100</small></b></div><div><span>資料完整度</span><b>{view.dataCompleteness}%</b></div></div><p>{view.summary}</p><details className="premium-details"><summary>查看評分依據 <ChevronDown size={17}/></summary><ul>{view.dimensions.filter(d=>d.score!==null).map(d=><li key={d.key}>{d.label} {d.score} · {d.reasons[0]}</li>)}</ul></details><DecisionState data={data} overview={view} compact/></section>
   </div>
   <div role="tabpanel" id="premium-panel-chips" aria-labelledby="premium-tab-chips" hidden={tab!=='chips'}>
    <div className="premium-section-intro"><span className="premium-section-icon"><Wallet size={20}/></span><div><h2>資金的方向，看得更清楚</h2><p>每日法人買賣超 · 張 · 合成預覽</p></div></div>
    <div className="midnight-institutional"><PremiumInstitutionalChart data={data}/><p className="premium-chart-caption">柱色區分法人別；買賣超正負由零軸判讀</p></div>
    {data.flowAnalysis&&<details className="premium-card premium-details"><summary>今日量價與法人累計 <ChevronDown size={17}/></summary><FlowPanel flow={data.flowAnalysis}/><InstitutionalPeriods flow={data.flowAnalysis}/></details>}
    <StockEtfEvidence data={data.resolvedEtfData}/>
    <details className="premium-card premium-details"><summary>法人歷史明細 <ChevronDown size={17}/></summary><p>每根柱狀圖代表一個有效交易日，輕點圖表查看當日外資、投信與自營商。</p></details>
   </div>
   <div role="tabpanel" id="premium-panel-technical" aria-labelledby="premium-tab-technical" hidden={tab!=='technical'}>
    <PremiumTechnical data={data}/>
   </div>
   <div role="tabpanel" id="premium-panel-decision" aria-labelledby="premium-tab-decision" hidden={tab!=='decision'}>
    <div className="premium-section-intro"><span className="premium-section-icon"><Flag size={20}/></span><div><h2>沿著價位，觀察下一關</h2><p>條件式觀察 · 合成預覽，非價格預測</p></div></div>
    <section className="panel premium-f1"><div className="panel-head"><h2>F1 闖 CDP</h2><span className="premium-inline-badge">五價位關卡</span></div>{tab==='decision'&&<MidnightF1 data={data}/>}</section>
    <details className="premium-card premium-details"><summary>七步選好股詳細檢核 <ChevronDown size={17}/></summary><SevenSteps data={data}/></details>
    <DecisionOverview data={data} variant="detail"/>
    <section className="premium-card premium-scenarios"><div className="premium-card-heading"><h2>接下來觀察</h2><Compass size={19}/></div>{view.scenarios.map(s=><details key={s.key} className={'premium-details scenario-'+s.key}><summary><span><i/>{s.name}</span><ChevronDown size={17}/></summary><p>{s.condition}</p></details>)}</section>
   </div>
   <div role="tabpanel" id="premium-panel-fundamentals" aria-labelledby="premium-tab-fundamentals" hidden={tab!=='fundamentals'}>
    <RevenueChart data={data}/><MidnightPeerPe data={data} comparison={fixture.peer}/>
    <details className="premium-card premium-details"><summary>估值與營收明細 <ChevronDown size={17}/></summary><ValuationRevenue data={data} peerPe={fixture.peer}/></details>
    <section className="premium-card"><div className="premium-card-heading"><h2>產業焦點</h2><span className="premium-inline-badge">{data.company?.industry||data.industry}</span></div><StockNewsPanel data={data.resolvedNewsData.value}/></section>
    <details className="premium-card premium-details"><summary>查看同業比較依據 <ChevronDown size={17}/></summary><p>沿用既有有效同業樣本與 Q1～Q3，僅作相對估值參考。</p></details>
   </div>
   <p className="premium-disclaimer">視覺預覽，非正式行情。研究參考，不構成投資建議。</p>
  </main>
  <nav className="premium-dock" aria-label="預覽底部導覽">{[{name:'今日',Icon:Home},{name:'資金流向',Icon:TrendingUp},{name:'籌碼排行',Icon:Layers3},{name:'自選',Icon:Star}].map(({name,Icon})=><button type="button" key={name} aria-pressed={dock===name} onClick={()=>{setDock(name);if(name==='資金流向')selectTab('chips');else if(name==='今日')selectTab('overview');}}><Icon size={22}/><span>{name}</span></button>)}</nav>
 </div>;
}
