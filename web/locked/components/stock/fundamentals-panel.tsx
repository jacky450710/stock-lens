'use client';
import './fundamentals-panel.css';
import {useMemo} from 'react';
import {fundamentalsView} from '../../lib/fundamentals-view';
import {decodeStockName} from '@/lib/stock-display';
import {OFFICIAL_INDUSTRIES} from '@/lib/industry-classification';
import type {CashFlowSummary,FinancialReport} from '@/lib/financial-report';
import type {PublishedCompanyProfile} from '@/lib/nas-financial-reports';
import {revenueDisplayRows} from './revenue-trends';
import {StockProfitForecast} from './stock-profit-forecast';
import {CashFlowPanel,FinancialReportPanel} from './financial-report-panel';
import type {PeerClose} from '@/lib/stock-profit-forecast';
const n=(v:unknown,d=2)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('zh-TW',{maximumFractionDigits:d}):null;
const money=(v:number)=>v>=1e8?`${n(v/1e8)} 億`:v>=1e4?`${n(v/1e4)} 萬`:`${n(v)} 元`;
const change=(v:number|null)=>v===null?'未提供同期比較':`${v>0?'+':''}${n(v,1)}%`;
export function FundamentalsPanel({data,comparison,publishedCompany,report,cashFlow,financialLoading,forecastQuotes=[],forecastActive=false,forecastScope='public'}:{
 data:any;comparison:any;publishedCompany?:PublishedCompanyProfile|null;report:FinancialReport|null;cashFlow:CashFlowSummary|null;financialLoading:boolean;
 forecastQuotes?:PeerClose[];forecastActive?:boolean;forecastScope?:string;
}){
 const model=useMemo(()=>fundamentalsView(data,comparison),[data,comparison]),{industry,valuation,earnings,peer,history,position,profile}=model;
 const revenueData=useMemo(()=>model.latestRevenue?{...data,revenue:[...(data?.revenue||[]),model.latestRevenue],revenueHistory:[...(data?.revenueHistory||[]),model.latestRevenue]}:data,[data,model.latestRevenue]),rows=useMemo(()=>revenueDisplayRows(revenueData),[revenueData]),latest=rows.at(-1),businessSource=profile?.businessEvidence?.sourceUrl||profile?.sourceUrl||industry.source?.split(' | ')[0],officialUrl='https://mopsov.twse.com.tw/mops/web/t05st03?co_id='+encodeURIComponent(data?.id||''),validPeers=peer?.sampleCount>0&&n(peer?.median)!==null;
 const company=profile||data?.company;
 const capital=publishedCompany?.paidInCapital??profile?.paidInCapital??data?.company?.paidInCapital;
 const shares=publishedCompany?.issueShares??profile?.issueShares??data?.company?.issueShares;
 const close=data?.quote&&data.quote.quoteType!=='official-daily'
  ?data?.bars?.at(-1)?.close:data?.daily?.close;
 const institutional=data?.resolvedInstitutionalData?.value;
 const marketCap=Number.isFinite(close)&&close>0&&Number.isFinite(shares)&&shares>0?close*shares:null;
 const officialCode=publishedCompany?.industryCode?.padStart(2,'0');
 const officialIndustry=(officialCode&&OFFICIAL_INDUSTRIES[officialCode])||industry.classification.officialSector||industry.sector;
 const classification=[...new Set([officialIndustry,industry.subSector].filter(Boolean))].join(' / ');
 const scaled=(value:unknown,unit:number,digits:number,suffix='')=>typeof value==='number'&&Number.isFinite(value)&&value>0
  ?(value/unit).toLocaleString('zh-TW',{minimumFractionDigits:digits,maximumFractionDigits:digits})+suffix:'—';
 const companyFacts=[
  ['公司名稱',decodeStockName(publishedCompany?.fullName||company?.fullName||company?.name)||'—'],
  ['產業分類',classification||'—'],
  ['實收資本額',scaled(capital,1e8,2,' 億')],
  ['市值（億）',scaled(marketCap,1e8,2)],
  ['股本（千元）',scaled(capital,1e3,0)],
  ['發行股數（千股）',scaled(shares,1e3,0)],
 ];
 return <div className="fundamentals-dashboard">
  <section className="fund-card fund-company"><div className="fund-heading"><h2>公司業務與產業</h2><span>{data?.name} {data?.id}</span></div><div className="fund-tags"><span className="fund-market">{data?.market}</span>{industry.sector&&<b>{industry.classification.officialSector||industry.sector}</b>}{industry.subSector&&industry.subSector!==industry.sector&&<span>{industry.subSector}</span>}{[...new Set([...industry.secondary,...industry.tags])].slice(0,5).map((tag:string)=><span key={tag}>{tag}</span>)}</div>{industry.business?<p className="fund-business">{industry.business}</p>:<p className="fund-company-link"><a href={officialUrl} target="_blank" rel="noreferrer">查看 {data?.name||data?.id} 的官方營業項目與公司公告 ↗</a></p>}<dl className="fund-company-facts">{companyFacts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div className="fund-source-line">{businessSource&&/^https:\/\//.test(businessSource)?<a href={businessSource} target="_blank" rel="noreferrer">官方公司資料 ↗</a>:<a href={officialUrl} target="_blank" rel="noreferrer">公開資訊觀測站 ↗</a>}<span>{profile?.businessEvidence?.fetchedAt?`營業項目擷取 ${profile.businessEvidence.fetchedAt.slice(0,10)}`:(publishedCompany?.dataDate||profile?.dataDate)?`公司資料 ${publishedCompany?.dataDate||profile.dataDate}`:industry.date?`分類覆核 ${industry.date}`:''}</span></div></section>
  {/^[1-9]\d{3}$/.test(data?.id||'')&&<StockProfitForecast key={data.id} symbol={data.id} market={data.market}
   active={forecastActive} requestScope={forecastScope} pb={valuation.pb?.value} quotes={forecastQuotes}
   report={report} revenue={rows} capital={capital} shares={shares} cashFlow={cashFlow} daily={data?.daily}
   bars={(data?.bars||[]).filter((bar:any)=>bar.provider==='nas-r2'&&bar.volumeBasis==='official')}
   flows={institutional?.generationId||institutional?.cacheGeneration?institutional.days||[]:[]}
   reratingTag={data?.valuationRerating===true}/>}
  <section className="fund-kpis" aria-label="核心估值與營收">
   <article className={'fund-kpi '+(earnings.kind==='loss'?'fund-loss':'')}><h3>本益比 <small>PE</small></h3><strong>{earnings.kind==='positive'?`${n(valuation.pe.value)} 倍`:earnings.label}</strong><time>{valuation.pe?.dataDate||data?.valuationDate||'暫無已確認的公告比率'}</time><span>{['loss','zero','notApplicable'].includes(earnings.kind)?'近四季虧損或無正盈餘':earnings.kind==='positive'?'近四季獲利對照':'參考 PB 與公司財報'}</span></article>
   <article className="fund-kpi"><h3>股價淨值比 <small>PB</small></h3><strong>{n(valuation.pb?.value)!==null?`${n(valuation.pb.value)} 倍`:'PB 未公布'}</strong><time>{valuation.pb?.dataDate||data?.valuationDate||'公司財報公告為準'}</time><span>資產淨值對照</span></article>
   <article className="fund-kpi"><h3>殖利率</h3><strong>{n(valuation.yield?.value)!==null?`${n(valuation.yield.value)}%`:'殖利率資料待更新'}</strong><time>{valuation.yield?.dataDate||data?.valuationDate||'依公司股利公告'}</time><span>{valuation.yield?.value===0?'當期未配發股利':'交易所公告口徑'}</span></article>
   <article className="fund-kpi"><h3>最新月營收</h3><strong>{latest?.revenue!=null?money(latest.revenue):'暫無已確認營收'}</strong><time>{latest?.month||data?.revenueMonth||'公司月營收申報'}</time>{latest?<span className={latest.yoy!=null&&latest.yoy<0?'green':latest.yoy!=null&&latest.yoy>0?'red':''}>YoY {change(latest.yoy)}</span>:<a href="https://mops.twse.com.tw/mops/#/web/t21sc04" target="_blank" rel="noreferrer">公開資訊觀測站 ↗</a>}</article>
  </section>
  <section className="fund-card fund-valuation"><div className="fund-heading"><h2>本益比估值參考</h2><span>同業 × 自身歷史</span></div>{earnings.kind!=='positive'&&<p className="fund-earnings-note">{earnings.reason}{earnings.eps!=null&&` TTM EPS ${n(earnings.eps)} 元。`}</p>}
   <div className="fund-peer-summary"><div><small>目前 PE</small><strong>{earnings.kind==='positive'?`${n(valuation.pe.value,1)} 倍`:earnings.label}</strong></div><div><small>同業中位數</small><strong>{validPeers?`${n(peer.median,1)} 倍`:'依已公布正 PE 比較'}</strong></div></div>
   {validPeers&&<><p className="fund-peer-range">{peer.comparisonGroup} · 中間 50% <b>{n(peer.q1,1)}～{n(peer.q3,1)} 倍</b><span>{peer.sampleCount} 家有效樣本 · {peer.dataDate}{peer.status!=='complete'?' · 小樣本':''}</span></p>{peer.representatives?.length>0&&<div className="fund-representatives"><h3>同業代表</h3>{peer.representatives.map((r:any)=><a key={r.market+':'+r.symbol} href={'/?stock='+r.symbol+'&detailTab=fundamentals'}><span><b>{r.name}</b> <small>{r.symbol}</small></span><strong>{n(r.pe,1)} 倍</strong></a>)}<small>依同產業實收資本額選取代表，不代表市值排名。</small></div>}</>}
   <div className="fund-history"><div className="fund-history-heading"><h3>自身歷史 PE 水位</h3>{position&&<b className={'fund-position-'+position.state}>{position.label}</b>}</div>{position?<><div className="fund-waterline" role="img" aria-label={`歷史 PE ${history.min} 至 ${history.max} 倍，中位數 ${history.median} 倍，目前 ${valuation.pe.value} 倍，${position.label}`}><span className="fund-low-zone" style={{width:position.q1+'%'}}/><span className="fund-middle-zone" style={{left:position.q1+'%',width:(position.q3-position.q1)+'%'}}/><span className="fund-high-zone" style={{left:position.q3+'%',right:0}}/><i style={{left:position.marker+'%'}}/></div><div className="fund-range-labels"><span>低標 {n(history.q1,1)}x</span><span>中值 {n(history.median,1)}x</span><span>高標 {n(history.q3,1)}x</span></div><p className="fund-source-line">{history.from}～{history.to} · {history.sampleCount} 筆官方觀測值{history.status!=='complete'?' · 部分期間':''}</p></>:<p className="fund-history-explanation">{earnings.kind==='loss'?'目前虧損期不定位 PE 水位；以 PB 與獲利改善觀察。':history?.sampleCount?`目前取得 ${history.sampleCount} 筆官方歷史 PE，滿 20 筆後提供區間定位。`:'歷史 PE 以交易所已公布的觀測值為準；目前先參考上方同業估值與 PB。'}</p>}</div><p className="fund-footnote">Q1～Q3 為觀測值分布，並非保證合理價格；不以目前 EPS 回推歷史 PE。</p>
  </section>
  <FinancialReportPanel report={report} loading={financialLoading}/><CashFlowPanel cashFlow={cashFlow}/>
  <section className="fund-card fund-revenue"><div className="fund-heading"><h2>月營收趨勢</h2>{latest&&<span>{latest.month}</span>}</div>{!latest&&<p className="fund-footnote">取得可核對的月營收後會顯示趨勢。</p>}{latest&&<div className="fund-revenue-changes"><span>MoM <b className={latest.mom!=null&&latest.mom<0?'green':latest.mom!=null&&latest.mom>0?'red':''}>{change(latest.mom)}</b></span><span>YoY <b className={latest.yoy!=null&&latest.yoy<0?'green':latest.yoy!=null&&latest.yoy>0?'red':''}>{change(latest.yoy)}</b></span></div>}{rows.some(r=>r.revenue!=null)&&<div className="fund-revenue-bars" role="img" aria-label="近十二個月營收趨勢">{rows.slice(-12).map(r=><div key={r.month} title={`${r.month} ${r.revenue==null?'申報未提供':money(r.revenue)}`}><i style={{height:(r.revenue==null?0:Math.max(2,100*r.revenue/Math.max(1,...rows.slice(-12).map(v=>v.revenue||0))))+'%'}}/><small>{r.month.slice(5)}</small></div>)}</div>}{rows.length>0&&<><table className="fund-revenue-table"><thead><tr><th>月份</th><th>營收</th><th>MoM</th><th>YoY</th></tr></thead><tbody>{rows.slice(-12).reverse().map(r=><tr key={r.month}><th>{r.month.slice(2).replace('-','/')}</th><td>{r.revenue==null?'申報未提供':money(r.revenue)}</td><td className={r.mom!=null&&r.mom<0?'green':r.mom!=null&&r.mom>0?'red':''}>{r.mom==null?'同期未公布':change(r.mom)}</td><td className={r.yoy!=null&&r.yoy<0?'green':r.yoy!=null&&r.yoy>0?'red':''}>{r.yoy==null?'同期未公布':change(r.yoy)}</td></tr>)}</tbody></table>{latest?.yoy!=null&&<p className="fund-footnote">最新月營收較去年同期{latest.yoy>=0?'成長':'減少'} {n(Math.abs(latest.yoy),1)}%；營收變動仍須搭配獲利結構判讀。</p>}</>}</section>
 </div>;
}
