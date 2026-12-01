'use client';
import {useEffect,useId,useMemo,useState,type ReactNode} from 'react';
import {financialPeriodLabel,type FinancialReport} from '@/lib/financial-report';
import {growthValuation,stockProfitForecast,FORECAST_GROWTH_BOUNDS,GROWTH_VALUATION_DATASET,type ForecastRange,type ForecastRevenue,type GrowthValuationInputs,type PeerClose} from '@/lib/stock-profit-forecast';
import {stockQuery,stockRequestKey} from '@/lib/stock-client-cache';
import {formatInstitutionalLotValue} from '@/lib/institutional-units';
import {latestCompletedDate} from '@/lib/data-integrity';

const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});
const fmt=(value:number|null|undefined,suffix='')=>value!=null&&Number.isFinite(value)?number.format(value)+suffix:'—';
const pct=(value:number|null|undefined)=>value==null?'—':(value>0?'+':'')+fmt(value,'%');
const money=(range:ForecastRange)=>[range.low,range.mid,range.high].map(value=>fmt(value)).join('／')+' 元';
const epsRange=(range:ForecastRange)=>`${fmt(range.low)}～${fmt(range.high)} 元`;
const sharesToLots=(value:number|undefined)=>value===undefined?'—':formatInstitutionalLotValue(value/1000)+' 張';
const tone=(value:number|null|undefined)=>!value?'':value>0?'red':'green';

type Inputs=Parameters<typeof growthValuation>[0];
type Props={symbol:string;active:boolean;requestScope:string;asOf:string;close?:number|null;pb?:number|null;
 report?:FinancialReport|null;revenue:readonly ForecastRevenue[];capital?:number|null;shares?:number|null;
 quotes:readonly PeerClose[];bars:Inputs['bars'];flows:Inputs['flows'];reratingTag?:boolean};

function Step({number,title,children}:{number:number;title:string;children:ReactNode}){
 return <section className="growth-step"><h3><span>{number}</span>{title}</h3>{children}</section>;
}
function Metric({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){
 return <div><dt>{label}</dt><dd>{value}</dd>{detail&&<small>{detail}</small>}</div>;
}

export function StockProfitForecast({symbol,active,requestScope,asOf,close,pb,report,revenue,capital,shares,quotes,bars,flows,reratingTag=false}:Props){
 const uid=useId();
 const [published,setPublished]=useState<{asOf:string;value:GrowthValuationInputs}|null>(null);
 const external=published?.asOf===asOf?published.value:null;
 const reportAvailable=!!report;
 const [manual,setManual]=useState(''),[rerating,setRerating]=useState<boolean|null>(null);
 useEffect(()=>{
  if(!active||!reportAvailable||!asOf)return;
  const controller=new AbortController(),{signal}=controller;
  const query=new URLSearchParams({id:symbol,secondary:'1',dataset:GROWTH_VALUATION_DATASET});
  void stockQuery(stockRequestKey(symbol,GROWTH_VALUATION_DATASET,asOf,requestScope),'/api/stock?'+query,
   {signal,cache:'no-store'},15*60_000,data=>data.id===symbol&&data.secondaryDataset===GROWTH_VALUATION_DATASET&&
    Array.isArray(data.growthValuation?.months)&&Array.isArray(data.growthValuation?.closes)&&Array.isArray(data.growthValuation?.peers))
   .then(data=>{if(!signal.aborted)setPublished({asOf,value:data.growthValuation});}).catch(()=>{});
  return ()=>controller.abort();
 },[active,reportAvailable,symbol,asOf,requestScope]);
 const base=useMemo(()=>stockProfitForecast({report,revenue:[...(external?.months||[]),...revenue],capital,shares,asOf:asOf||latestCompletedDate()}),
  [report,revenue,capital,shares,asOf,external]);
 const override=manual.trim()!==''&&Number.isFinite(Number(manual))?Number(manual):null;
 const rerated=rerating??reratingTag;
 const {recent,estimate,year,cumulativeYoY,sixMonthYoY,cagr,redLight,peWarning}=base;
 const valuation=growthValuation({base,report,close,asOf,external,quotes,override,rerated,bars,flows});
 const {ruleRate,next,ready,rate,category,currentPE,nextPE,peerMedian,peers,history,floor,ceiling,targets,position,pegGrowth,peg,pegValue,pegLabel,lowBase,chips,distribution}=valuation;
 const latest=recent.at(-1);
 return <section className="fund-card fund-forecast" aria-labelledby={uid}>
  <div className="fund-heading"><h2 id={uid}>未來獲利預估</h2>{report&&<span>財報 {financialPeriodLabel(report.period)}</span>}</div>
  <Step number={0} title="營收與 PE 快篩">
   {redLight&&<p className="growth-alert" data-alert="red">🚨 基本面出現裂痕：累計營收負成長，觸發估值下修與避雷（不以明年 EPS 合理化現價）</p>}
   {peWarning&&<p className="growth-alert" data-alert="amber">⚠️ PE 估值易失真，建議搭配淨值比觀察</p>}
   <dl className="fund-forecast-metrics">
    <Metric label="最新單月 YoY" value={<span className={tone(latest?.yoy)}>{pct(latest?.yoy)}</span>} detail={latest?.month}/>
    <Metric label="年度累計 YoY" value={<span className={tone(cumulativeYoY)}>{pct(cumulativeYoY)}</span>} detail={latest?.month}/>
    <Metric label="淨值比 PB" value={fmt(pb,' 倍')}/>
   </dl>
   {!ready&&<p className="fund-footnote">{!estimate||estimate.fullYear.mid<=0||next!==null&&next<=0
    ?'虧損或資料不足，改列營收與淨值參考':'明年推算缺少可比營收資料，可填入法人預估 EPS。'}</p>}
  </Step>

  <Step number={1} title="EPS 與成長屬性">
   <dl className="fund-forecast-metrics">
    <Metric label={year+' 預估 EPS'} value={fmt(estimate?.fullYear.mid,' 元')} detail={estimate?epsRange(estimate.fullYear):null}/>
    <Metric label={year+1+' 預估 EPS'} value={fmt(next,' 元')} detail={override!==null?'法人預估覆寫':ruleRate!==null?'系統規則推算':'待補營收依據'}/>
    <Metric label="明年 EPS 成長率" value={pct(rate)} detail={category&&<span className="growth-pill">{category}</span>}/>
   </dl>
   <label className="growth-override" htmlFor={uid+'-eps'}>
    <span>法人預估明年 EPS <small>（選填，元）</small></span>
    <input id={uid+'-eps'} type="number" inputMode="decimal" step="any" placeholder="採系統推算"
     value={manual} onChange={event=>setManual(event.target.value)}/>
   </label>
   <p className="fund-footnote">近 6 個月累計 YoY {pct(sixMonthYoY)} · 3 年營收 CAGR {pct(cagr)}{ruleRate!==null&&` · 採用 ${pct(ruleRate)}`}。
    成長率取兩者較低值，範圍 {FORECAST_GROWTH_BOUNDS.min}% 至 +{FORECAST_GROWTH_BOUNDS.max}%。CAGR 比較相隔三年的同期近 12 個月營收。</p>
   {estimate&&<p className="fund-footnote">全年 EPS 含已公布 {fmt(estimate.ytd)} 元。剩餘 {estimate.projectedQuarters} 季使用已公布月營收 {estimate.reported} 個月，
    {estimate.estimated>0?`另以近 3 個月均值 ${fmt((estimate.average??0)/1e8)} 億推估 ${estimate.estimated} 個月。`:'其餘月份毋須估算。'}
    近四季淨利率低／均／高 {fmt(estimate.margins.low,'%')}／{fmt(estimate.margins.mid,'%')}／{fmt(estimate.margins.high,'%')}。</p>}
  </Step>

  <Step number={2} title="Forward PE">
   <dl className="fund-forecast-metrics">
    <Metric label={year+' Forward PE'} value={fmt(currentPE,' 倍')}/>
    <Metric label={year+1+' Forward PE'} value={fmt(nextPE,' 倍')}/>
    <Metric label="最新收盤" value={fmt(close,' 元')} detail={asOf}/>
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
    {targets.next&&<Metric label={year+1+' 低標／中值／高標'} value={money(targets.next)} detail={redLight?'情境對照，現價以今年壓測判讀':null}/>}
    {targets.stress&&<Metric label="今年 EPS 下修 15%" value={money(targets.stress)} detail="營收紅燈壓力測試"/>}
   </dl>:<p className="fund-footnote">需有效 EPS 與估值區間才能試算目標價。</p>}
  </Step>

  <Step number={5} title="現價位階">
   {position?<p className="growth-result"><strong className="growth-pill">{position}</strong>
    <span>{redLight?'對照今年 EPS 下修 15% 目標價':'對照今年目標價'} · 高標 {fmt((targets?.stress??targets?.current)?.high,' 元')}</span></p>:
    <p className="fund-footnote">有最新收盤與目標價後即可判讀。</p>}
  </Step>

  <Step number={6} title="PEG 回推">
   {redLight?<p className="fund-footnote">營收紅燈期間，現價以今年壓力測試判讀。</p>:
    <dl className="fund-forecast-metrics">
     <Metric label="PEG" value={fmt(peg)} detail={pegLabel}/>
     <Metric label="成長率 G" value={pct(pegGrowth)} detail={lowBase?'低基期改採 3 年營收 CAGR':'明年 EPS 成長率'}/>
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
