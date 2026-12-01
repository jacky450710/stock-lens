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
 quotes:readonly PeerClose[];flows:Inputs['flows'];bars:Inputs['bars'];reratingTag?:boolean;
 report:FinancialReport|null;revenue:readonly ForecastRevenue[];capital?:number|null;shares?:number|null;cashFlow:CashFlowSummary|null;
 daily?:{provider?:string;canonical?:boolean;quoteType?:string;hasTrade?:boolean;date:string;close:number}|null};

const scenarioLabels:Record<GrowthScenario,string>={conservative:'保守',base:'基準',optimistic:'樂觀'};
const groupLabels={momentum:'系統動能推估',preset:'10% / 20% / 30%'} as const;

function Step({number,title,children}:{number:number;title:string;children:ReactNode}){
 return <section className="growth-step"><h3><span>{number}</span>{title}</h3>{children}</section>;
}
function Metric({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){
 return <div><dt>{label}</dt><dd>{value}</dd>{detail&&<small>{detail}</small>}</div>;
}

export function StockProfitForecast({symbol,market,active,requestScope,pb,quotes,flows,bars,report,revenue,capital,shares,cashFlow,daily,reratingTag=false}:Props){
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
 const [scenario,setScenario]=useState<GrowthScenario>('base'),[rerating,setRerating]=useState<boolean|null>(null);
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
 const rerated=rerating??reratingTag;
 const {recent,estimate,year,cumulativeYoY,cumulativeYoYApproximate,sixMonthYoY,sixMonthApproximate,cagr,grossRising,redLight,peWarning,revenueForecast,margins}=base;
 const valuation=growthValuation({base,report,close,asOf,external,quotes,group,scenario,rerated,bars:external?.bars?.length&&(!bars.length||external.bars.at(-1)!.date>=bars.at(-1)!.date)?external.bars:bars,flows});
 const {scenarios,ready,rate,category,currentPE,nextPE,peerMedian,peers,history,floor,ceiling,targets,position,pegGrowth,peg,pegValue,pegLabel,useCagrForPeg,chips,distribution}=valuation;
 const reference=targets?.stress??targets?.next??targets?.current;
 const latest=recent.at(-1);
 return <section className="fund-card fund-forecast" aria-labelledby={uid}>
  <div className="fund-heading"><h2 id={uid}>未來獲利預估</h2>{report&&<span>財報 {financialPeriodLabel(report.period)}</span>}</div>
  <Step number={0} title="營收與 PE 快篩">
   {redLight&&<p className="growth-alert" data-alert="red">🚨 基本面出現裂痕：累計營收負成長，觸發估值下修與避雷（不以明年 EPS 合理化現價）</p>}
   {peWarning&&<p className="growth-alert" data-alert="amber">⚠️ PE 估值易失真，建議搭配淨值比（PB）觀察</p>}
   <dl className="fund-forecast-metrics">
    <Metric label="最新單月 YoY" value={<span className={tone(latest?.yoy)}>{pct(latest?.yoy)}</span>} detail={latest?.month}/>
    <Metric label="年度累計 YoY" value={<span className={tone(cumulativeYoY)}>{pct(cumulativeYoY)}</span>} detail={latest&&[latest.month,cumulativeYoYApproximate?'依公告 YoY 回推':''].filter(Boolean).join(' · ')}/>
    <Metric label="淨值比 PB" value={fmt(pb??calculatedPb,' 倍')} detail={calculatedPb!==null?'收盤 ÷ 財報每股淨值':null}/>
   </dl>
   {!ready&&<p className="fund-footnote">虧損或資料不足，暫不適用本益比預估</p>}
  </Step>

  <Step number={1} title="今年底盤與明年 EPS">
   <dl className="fund-forecast-metrics">
    <Metric label={year+' 預估 EPS'} value={fmt(estimate?.fullYear.mid,' 元')} detail={estimate?epsRange(estimate.fullYear):null}/>
    <Metric label={year+' 推估全年營收'} value={fmt(revenueForecast.annualRevenue!==null?revenueForecast.annualRevenue/1e8:null,' 億元')}/>
    <Metric label="毛利率近兩季" value={grossRising===null?'—':grossRising?'連續走升':'未連續走升'}/>
    <Metric label="近一年資本支出／股本" value={fmt(expansion?.ratio,'%')}
     detail={expansion?`${cashFlowPeriodLabel(expansion.period)} · ${fmt(expansion.amount/1e8,' 億元')}${expansion.proxy?' · 投資現金流推估':''}${expansion.signal?' · '+expansion.signal:''}`:'尚無可核對的現金流或股本'}/>
   </dl>
   {revenueForecast.annualRevenue!==null&&<p className="fund-footnote">今年已取得營收 {fmt(revenueForecast.reportedRevenue/1e8,' 億元')}。
    {revenueForecast.remainingMonths>0&&revenueForecast.average!==null&&
     `尚缺 ${revenueForecast.remainingMonths} 個月，按近 ${revenueForecast.sampleCount} 個已公布月份均值 ${fmt(revenueForecast.average/1e8)} 億元推估。`}</p>}
   {margins&&<p className="fund-footnote">近四季稅後淨利率低／均／高 {fmt(margins.low,'%')}／{fmt(margins.mid,'%')}／{fmt(margins.high,'%')}。
    {margins.count<4&&` 採 ${margins.count} 季可用淨利率。`}{margins.estimated&&' 缺季報營收欄位時，以同期已申報月營收估算淨利率。'}
    {estimate&&` 已公布 EPS ${fmt(estimate.ytd)} 元，其餘以營收 × 淨利率 ÷ 發行股數換算。`}</p>}
   <div className="growth-group" role="group" aria-label="選擇明年營收成長組合">
    {(Object.keys(groupLabels) as GrowthScenarioGroup[]).map(id=><button key={id} type="button"
     aria-pressed={id===group} onClick={()=>setSelectedGroup(id)}>{groupLabels[id]}</button>)}
   </div>
   <div className="growth-scenarios" role="group" aria-label="選擇後續估值情境">
    {scenarios.map(row=><button key={row.id} type="button" aria-pressed={row.id===scenario} onClick={()=>setScenario(row.id)}>
     <span>{scenarioLabels[row.id]}</span><strong>{fmt(row.eps,' 元')}</strong><small>營收 {pct(row.revenueGrowth)}</small>
    </button>)}
   </div>
   <p className="fund-footnote">近 6 月累計營收 YoY {pct(sixMonthYoY)}{sixMonthApproximate?'（依公告 YoY 回推）':''} · 3 年營收 CAGR {pct(cagr)}。
    {group==='momentum'&&(sixMonthYoY===null&&cagr===null?' 目前缺少營收動能，亦可切換預設組。':
     ` 基準取可用成長率較低者，保守／樂觀各減／加 ${SCENARIO_SPREAD} 個百分點，上下限 ${FORECAST_GROWTH_BOUNDS.min}% 至 +${FORECAST_GROWTH_BOUNDS.max}%。`)}</p>
   <p className="growth-result"><span>{scenarioLabels[scenario]}情境 · 明年 EPS 成長率 <b>{pct(rate)}</b></span>{category&&<b className="growth-pill">{category}</b>}</p>
  </Step>

  <Step number={2} title="Forward PE">
   <dl className="fund-forecast-metrics">
    <Metric label={year+' Forward PE'} value={fmt(currentPE,' 倍')}/>
    <Metric label={year+1+' Forward PE · '+scenarioLabels[scenario]} value={fmt(nextPE,' 倍')}/>
    <Metric label="最新收盤" value={fmt(close,' 元')} detail={close!=null?asOf:null}/>
   </dl>
  </Step>

  <Step number={3} title="估值區間">
   <label className="growth-rerating"><input type="checkbox" checked={rerated} onChange={event=>setRerating(event.target.checked)}/>估值重塑情境</label>
   <dl className="fund-forecast-metrics">
    <Metric label="Min PE" value={fmt(floor,' 倍')} detail={rerated?'歷史常態高點':'歷史常態低點'}/>
    <Metric label="Max PE" value={fmt(ceiling,' 倍')} detail={rerated?'同業中位數 × 0.85':'歷史常態高點與同業中位數取低值'}/>
    <Metric label="同業 Forward PE 中位數" value={fmt(peerMedian,' 倍')}
     detail={external?.peerGroup?`${external.peerGroup} · ${peers.length} 家有效樣本`:null}/>
   </dl>
   <p className="fund-footnote">同業按 {year} 預估 EPS 與同日收盤計算。歷史常態採近 12 季的季末收盤 ÷（當季正 EPS × 4），取第 25～75 百分位。
    {history&&` 有效樣本 ${history.count} 季，${fmt(history.low)}～${fmt(history.high)} 倍。`}</p>
   {floor===null||ceiling===null?<p className="fund-footnote">估值區間需要至少 4 季有效歷史與 2 家同業樣本。</p>:
    ceiling<floor&&<p className="fund-footnote">同業上限低於歷史下限，此情境無可用區間。</p>}
  </Step>

  <Step number={4} title="目標價與壓力測試">
   {targets?<dl className="fund-forecast-metrics">
    <Metric label={year+' 低標／中值／高標'} value={money(targets.current)}/>
    {targets.next&&<Metric label={year+1+' '+scenarioLabels[scenario]+'目標價'} value={money(targets.next)} detail={redLight?'情境對照，現價以今年壓測判讀':null}/>}
    {targets.stress&&<Metric label="今年 EPS 下修 15%" value={money(targets.stress)} detail="營收紅燈壓力測試"/>}
   </dl>:<p className="fund-footnote">需有效 EPS 與估值區間才能試算目標價。</p>}
  </Step>

  <Step number={5} title="現價位階">
   {position?<p className="growth-result"><strong className="growth-pill">{position}</strong>
    <span>{redLight?'對照今年 EPS 下修 15% 目標價':'對照'+(targets?.next?'明年'+scenarioLabels[scenario]+'目標價':'今年目標價')} · 高標 {fmt(reference?.high,' 元')}</span></p>:
    <p className="fund-footnote">有最新收盤與目標價後即可判讀。</p>}
  </Step>

  <Step number={6} title="PEG 回推">
   {redLight?<p className="fund-footnote">營收紅燈期間，現價以今年壓力測試判讀。</p>:
    <dl className="fund-forecast-metrics">
     <Metric label="PEG" value={fmt(peg)} detail={pegLabel}/>
     <Metric label="成長率 G" value={pct(pegGrowth)} detail={useCagrForPeg?'低基期改採 3 年營收 CAGR':'今年至明年預估 EPS CAGR'}/>
     <Metric label="保守／中性／樂觀" value={pegValue?money(pegValue):'—'} detail="PEG 0.8／1.0／1.2"/>
    </dl>}
  </Step>

  <Step number={7} title="籌碼避雷">
   {distribution&&<p className="growth-alert" data-alert="red">高檔出貨訊號：建議觀望／逢高減碼</p>}
   <dl className="fund-forecast-metrics">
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
