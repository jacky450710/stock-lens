'use client';
import {useEffect,useId,useMemo,useState,type ReactNode} from 'react';
import {cashFlowPeriodLabel,financialPeriodLabel,type CashFlowSummary,type FinancialReport} from '@/lib/financial-report';
import {capitalExpansion,growthValuation,stockProfitForecast,FORECAST_GROWTH_BOUNDS,GROWTH_VALUATION_DATASET,SCENARIO_SPREAD,type ForecastRange,type ForecastRevenue,type GrowthScenario,type GrowthScenarioGroup,type GrowthValuationInputs,type PeerClose} from '@/lib/stock-profit-forecast';
import {stockQuery,stockRequestKey} from '@/lib/stock-client-cache';
import {formatInstitutionalLotValue} from '@/lib/institutional-units';
import {latestCompletedDate,validDate} from '@/lib/data-integrity';

const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});
const fmt=(value:number|null|undefined,suffix='')=>value!=null&&Number.isFinite(value)?number.format(value)+suffix:'—';
const pct=(value:number|null|undefined)=>value==null?'—':(value>0?'+':'')+fmt(value,'%');
const money=(range:ForecastRange)=>[range.low,range.mid,range.high].map(value=>fmt(value)).join('／')+' 元';
const epsRange=(range:ForecastRange)=>`${fmt(range.low)}～${fmt(range.high)} 元`;
const sharesToLots=(value:number|undefined)=>value===undefined?'—':formatInstitutionalLotValue(value/1000)+' 張';
const tone=(value:number|null|undefined)=>!value?'':value>0?'red':'green';

type Inputs=Parameters<typeof growthValuation>[0];
type Props={symbol:string;market:string;active:boolean;requestScope:string;pb?:number|null;
 quotes:readonly PeerClose[];flows:Inputs['flows'];bars:Inputs['bars'];
 report:FinancialReport|null;revenue:readonly ForecastRevenue[];capital?:number|null;shares?:number|null;cashFlow:CashFlowSummary|null;
 daily?:{provider?:string;canonical?:boolean;quoteType?:string;hasTrade?:boolean;date:string;close:number}|null};

const scenarioLabels:Record<GrowthScenario,string>={conservative:'保守',base:'基準',optimistic:'樂觀'};
const groupLabels={momentum:'系統動能推估',preset:'10% / 20% / 30%'} as const;

function Step({number,title,children}:{number:number;title:string;children:ReactNode}){
 return <section className="growth-step" data-step={number}>
  <h3 className="growth-step-title"><span>{number}</span>{title}</h3>
  {children}
 </section>;
}
function Metric({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){
 return <div className="fund-kpi">
  <dt className="fund-kpi-label">{label}</dt>
  <dd className="forecast-kpi-value"><strong>{value}</strong></dd>
  {detail&&<dd className="fund-kpi-note">{detail}</dd>}
 </div>;
}

export function StockProfitForecast({symbol,market,active,requestScope,pb,quotes,flows,bars,report,revenue,capital,shares,cashFlow,daily}:Props){
 const uid=useId();
 const marketCode=market==='上櫃'?'TPEx':'TWSE';
 const snapshot=quotes.find(quote=>quote.symbol===symbol&&quote.market===marketCode&&quote.close!==null&&quote.close>0);
 const dailyClose=daily?.provider==='nas-r2'&&daily.canonical===true&&daily.quoteType==='official-daily'&&daily.hasTrade!==false&&
  validDate(daily.date)&&Number.isFinite(daily.close)&&daily.close>0?daily:null;
 const publishedQuote=dailyClose&&(!snapshot||dailyClose.date>=snapshot.date)?dailyClose:snapshot;
 const forecastDate=latestCompletedDate();
 const quoteDate=publishedQuote?.date||forecastDate;
 const [published,setPublished]=useState<{date:string;value:GrowthValuationInputs}|null>(null);
 const external=published?.date===quoteDate?published.value:null;
 const [selectedGroup,setSelectedGroup]=useState<GrowthScenarioGroup|null>(null);
 const [scenario,setScenario]=useState<GrowthScenario>('base');
 useEffect(()=>{
  if(!active)return;
  const controller=new AbortController(),{signal}=controller;
  const query=new URLSearchParams({id:symbol,secondary:'1',dataset:GROWTH_VALUATION_DATASET});
  void stockQuery(stockRequestKey(symbol,GROWTH_VALUATION_DATASET+'-context',quoteDate,requestScope),'/api/stock?'+query,
   {signal,cache:'no-store'},15*60_000,data=>data.id===symbol&&data.secondaryDataset===GROWTH_VALUATION_DATASET&&
    Array.isArray(data.growthValuation?.closes)&&Array.isArray(data.growthValuation?.peers)&&
    Array.isArray(data.growthValuation?.bars))
   .then(data=>{if(!signal.aborted)setPublished({date:quoteDate,value:data.growthValuation});}).catch(()=>{});
  return ()=>controller.abort();
 },[active,symbol,quoteDate,requestScope]);
 const reportedClose=external?.close;
 const useReported=reportedClose&&(!publishedQuote||reportedClose.date>=publishedQuote.date);
 const close=useReported?reportedClose.price:publishedQuote?.close;
 const asOf=useReported?reportedClose.date:quoteDate;
 const base=useMemo(()=>stockProfitForecast({report,revenue,shares,asOf:forecastDate}),[report,revenue,shares,forecastDate]);
 const expansion=capitalExpansion(cashFlow,capital,forecastDate);
 const book=report?.bps,calculatedPb=pb==null&&close!=null&&close>0&&book!=null&&book>0?close/book:null;
 const group=selectedGroup??(base.sixMonthYoY!==null||base.cagr!==null?'momentum':'preset');
 const {recent,estimate,year,cumulativeYoY,cumulativeYoYApproximate,sixMonthYoY,sixMonthApproximate,cagr,grossRising,redLight,peWarning,revenueForecast,margins}=base;
 const valuation=growthValuation({base,report,close,asOf,external,quotes,group,scenario,bars:external?.bars?.length&&(!bars.length||external.bars.at(-1)!.date>=bars.at(-1)!.date)?external.bars:bars,flows});
 const {scenarios,ready,rate,category,currentPE,nextPE,pegGrowth,peg,pegValue,pegLabel,useCagrForPeg,chips,distribution}=valuation;
 const latest=recent.at(-1);
 return <section className="fund-card fund-forecast" aria-labelledby={uid}>
  <div className="fund-heading"><h2 id={uid}>未來獲利預估</h2>{report&&<span>財報 {financialPeriodLabel(report.period)}</span>}</div>
  <Step number={0} title="營收與 PE 快篩">
   {redLight&&<p className="growth-alert" data-alert="red">🚨 累計營收負成長，留意基本面轉弱。</p>}
   {peWarning&&<p className="growth-alert" data-alert="amber">⚠️ PE 估值易失真，建議搭配淨值比（PB）觀察</p>}
   <dl className="fund-kpis fund-forecast-metrics">
    <Metric label="最新單月 YoY" value={<span className={tone(latest?.yoy)}>{pct(latest?.yoy)}</span>} detail={latest?.month}/>
    <Metric label="年度累計 YoY" value={<span className={tone(cumulativeYoY)}>{pct(cumulativeYoY)}</span>} detail={latest&&[latest.month,cumulativeYoYApproximate?'依公告 YoY 回推':''].filter(Boolean).join(' · ')}/>
    <Metric label="淨值比 PB" value={fmt(pb??calculatedPb,' 倍')} detail={calculatedPb!==null?'收盤 ÷ 財報每股淨值':null}/>
   </dl>
   {!ready&&<p className="fund-footnote">虧損或資料不足，暫不適用本益比預估</p>}
  </Step>

  <Step number={1} title="今年底盤與明年 EPS">
   <dl className="fund-kpis fund-forecast-metrics">
    <Metric label={year+' 預估 EPS'} value={<span className={tone(estimate?.fullYear.mid)}>{fmt(estimate?.fullYear.mid,' 元')}</span>} detail={estimate?epsRange(estimate.fullYear):null}/>
    <Metric label={year+' 推估全年營收'} value={fmt(revenueForecast.annualRevenue!==null?revenueForecast.annualRevenue/1e8:null,' 億元')}/>
    <Metric label="毛利率近兩季" value={grossRising===null?'—':grossRising?'連續走升':'未連續走升'}/>
    <Metric label="近一年資本支出／股本" value={fmt(expansion?.ratio,'%')}
     detail={expansion?`${cashFlowPeriodLabel(expansion.period)} · ${fmt(expansion.amount/1e8,' 億元')}${expansion.proxy?' · 投資現金流推估':''}${expansion.signal?' · '+expansion.signal:''}`:'尚無可核對的現金流或股本'}/>
   </dl>
   {revenueForecast.annualRevenue!==null&&<p className="fund-footnote forecast-assumptions">今年已取得營收 {fmt(revenueForecast.reportedRevenue/1e8,' 億元')}。
    {revenueForecast.remainingMonths>0&&revenueForecast.average!==null&&
     `尚缺 ${revenueForecast.remainingMonths} 個月，按近 ${revenueForecast.sampleCount} 個已公布月份均值 ${fmt(revenueForecast.average/1e8)} 億元推估。`}</p>}
   {margins&&<p className="fund-footnote forecast-assumptions">近四季稅後淨利率低／均／高 {fmt(margins.low,'%')}／{fmt(margins.mid,'%')}／{fmt(margins.high,'%')}。
    {margins.count<4&&` 採 ${margins.count} 季可用淨利率。`}{margins.estimated&&' 缺季報營收欄位時，以同期已申報月營收估算淨利率。'}
    {estimate&&` 已公布 EPS ${fmt(estimate.ytd)} 元，其餘以營收 × 淨利率 ÷ 發行股數換算。`}</p>}
   <div className="growth-group" role="group" aria-label="選擇明年營收成長組合">
    {(Object.keys(groupLabels) as GrowthScenarioGroup[]).map(id=><button key={id} type="button"
     aria-pressed={id===group} onClick={()=>setSelectedGroup(id)}>{groupLabels[id]}</button>)}
   </div>
   <div className="fund-kpis growth-scenarios" role="group" aria-label="選擇後續估值情境">
    {scenarios.map(row=><button key={row.id} className="fund-kpi" type="button" aria-pressed={row.id===scenario} onClick={()=>setScenario(row.id)}>
     <span className="fund-kpi-label">{scenarioLabels[row.id]}</span>
     <strong className={tone(row.eps)}>{fmt(row.eps,' 元')}</strong>
     <small className="fund-kpi-note">營收 <span className={tone(row.revenueGrowth)}>{pct(row.revenueGrowth)}</span></small>
    </button>)}
   </div>
   <p className="fund-footnote forecast-assumptions">近 6 月累計營收 YoY {pct(sixMonthYoY)}{sixMonthApproximate?'（依公告 YoY 回推）':''} · 3 年營收 CAGR {pct(cagr)}。
    {group==='momentum'&&(sixMonthYoY===null&&cagr===null?' 目前缺少營收動能，亦可切換預設組。':
     ` 基準取可用成長率較低者，保守／樂觀各減／加 ${SCENARIO_SPREAD} 個百分點，上下限 ${FORECAST_GROWTH_BOUNDS.min}% 至 +${FORECAST_GROWTH_BOUNDS.max}%。`)}</p>
   <p className="growth-result"><span>{scenarioLabels[scenario]}情境 · 明年 EPS 成長率 <b>{pct(rate)}</b></span>{category&&<b className="growth-pill">{category}</b>}</p>
  </Step>

  <Step number={2} title="Forward PE">
   <dl className="fund-kpis fund-forecast-metrics">
    <Metric label={year+' Forward PE'} value={fmt(currentPE,' 倍')}/>
    <Metric label={year+1+' Forward PE · '+scenarioLabels[scenario]} value={fmt(nextPE,' 倍')}/>
    <Metric label="最新收盤" value={fmt(close,' 元')} detail={close!=null?asOf:null}/>
   </dl>
  </Step>

  <Step number={3} title="PEG 回推">
   {redLight?<p className="fund-footnote">累計營收負成長時暫停 PEG 回推。</p>:
    <dl className="fund-kpis fund-forecast-metrics">
     <Metric label="PEG" value={fmt(peg)} detail={pegLabel}/>
     <Metric label="成長率 G" value={<span className={tone(pegGrowth)}>{pct(pegGrowth)}</span>} detail={useCagrForPeg?'低基期改採 3 年營收 CAGR':'今年至明年預估 EPS CAGR'}/>
     <Metric label="保守／中性／樂觀" value={pegValue?money(pegValue):'—'} detail="PEG 0.8／1.0／1.2"/>
    </dl>}
  </Step>

  <Step number={4} title="籌碼避雷">
   {distribution&&<p className="growth-alert" data-alert="red">高檔出貨訊號：建議觀望／逢高減碼</p>}
   <dl className="fund-kpis fund-forecast-metrics">
    <Metric label="5 日外資" value={<span className={tone(chips.sums?.foreign)}>{sharesToLots(chips.sums?.foreign)}</span>}/>
    <Metric label="5 日投信" value={<span className={tone(chips.sums?.trust)}>{sharesToLots(chips.sums?.trust)}</span>}/>
    <Metric label="5 日自營商" value={<span className={tone(chips.sums?.dealer)}>{sharesToLots(chips.sums?.dealer)}</span>}/>
    <Metric label="5 日法人合計" value={<span className={tone(chips.sums?.total)}>{sharesToLots(chips.sums?.total)}</span>}/>
    <Metric label="5 日均價" value={fmt(chips.ma5,' 元')}/>
   </dl>
   {chips.reasons.length>0&&<p className="fund-footnote">{chips.reasons.join(' · ')}</p>}
  </Step>

  {recent.length>0&&<table className="fund-revenue-table fund-forecast-table">
   <caption>近 6 個月營收</caption>
   <thead><tr><th scope="col">月份</th><th scope="col">營收（億）</th><th scope="col">YoY</th></tr></thead>
   <tbody>{[...recent].reverse().map(row=><tr key={row.month}><th scope="row">{row.month.replace('-','/')}</th>
    <td>{fmt(row.revenue===null?null:row.revenue/1e8)}</td><td className={tone(row.yoy)}>{pct(row.yoy)}</td>
   </tr>)}</tbody>
  </table>}
 </section>;
}
