'use client';
import './smart-stock.css';
import React,{useEffect,useRef,useState} from 'react';
import {loadInstitutionalHistory} from '@/lib/institutional-history-client';
import {formatInstitutionalShares,formatInstitutionalLotValue} from '@/lib/institutional-units';
import {institutionalPeriods as observedPeriods} from '@/lib/institutional-periods';
import {anomalyDescription} from '@/lib/anomaly-display';
import type {FlowAnalysis} from '@/lib/flow-analysis';

export function priceInstitutionLabel(flow:FlowAnalysis){
 if(flow.quoteDate!==flow.displayDate)return '行情與法人日期不同，暫不判讀';
 if(flow.provisional)return '盤中行情，等待收盤確認';
 if(flow.net===null||flow.pct===null)return '資料不足，暫不判讀';
 if(flow.net===0||flow.pct===0)return '價格或法人方向中性';
 return flow.net>0?(flow.pct>0?'資金價格共振':'法人承接 / 價格尚未同步'):(flow.pct>0?'價格強但法人偏賣':'資金價格共弱');
}
export const formatInstitutionalLots=formatInstitutionalShares;
const signed=formatInstitutionalLots;
const labels:Record<string,string>={foreign:'外資',trust:'投信',dealer:'自營商',total:'三大法人',institutional:'三大法人'};
export function FundHealthBeta({flow,records=[]}:{flow:FlowAnalysis;records?:any[]}){
 const nets:Record<string,number|null>={foreign:flow.latestInvestors[0]?.net??null,trust:flow.latestInvestors[1]?.net??null,dealer:flow.latestInvestors[2]?.net??null,total:flow.net,institutional:flow.net};
 const signals=records.filter(r=>r.status==='VALID'&&['attention','significant','strong'].includes(r.anomalyLevel)&&r.tradeDate===flow.displayDate&&r.netBuySell===nets[r.institution]&&Number.isFinite(r.anomalyScore)&&Number.isFinite(r.zScore)&&((r.direction==='BUY'&&r.netBuySell>0)||(r.direction==='SELL'&&r.netBuySell<0)));
 const today=[...flow.latestInvestors,{label:'三大法人',net:flow.net}];
 return <><section className="panel" aria-label="資金體檢 Beta">
  <div className="panel-head"><h2>資金體檢 Beta</h2><span>法人日 {flow.displayDate||'未取得'}</span></div>
  <h3>今日法人方向</h3><div className="rows">{today.map(g=><div key={g.label}><span>{g.label}</span><b className={g.net!==null&&g.net>0?'red':g.net!==null&&g.net<0?'green':''}>{signed(g.net)}</b></div>)}</div>
  <h3>法人異常摘要</h3>{signals.length?<div className="fund-anomaly-list">{signals.map(r=><article className="fund-anomaly-card" key={`${r.symbol}:${r.institution}:${r.tradeDate}`}><h4>{labels[r.institution]||r.institution}｜<span className={r.direction==='BUY'?'red':'green'}>{r.direction==='BUY'?'異常買超':'異常賣超'}</span></h4><p>異常程度：{anomalyDescription(r.zScore)}</p><b title="異常強度綜合資金變化、成交量參與、連續性與流動性，分數為 0–100；不是上漲機率。">異常強度 {r.anomalyScore.toFixed(0)}/100</b></article>)}</div>:<p className="footnote">當日異常摘要尚無可用資料</p>}
  <h3>價格 × 法人</h3><p>{priceInstitutionLabel(flow)}</p><p className="footnote">行情日 {flow.quoteDate||'未取得'} · 法人日 {flow.displayDate||'未取得'}。方向描述，不代表買賣建議。</p>
 </section>
 <InstitutionalPeriods flow={flow}/></>;
}

export function InstitutionalPeriods({flow,symbol,publication,cacheManaged=false}:{flow:FlowAnalysis;symbol?:string;publication?:string;cacheManaged?:boolean}){
 const historyAnchor=flow.displayDate||flow.quoteDate;const [expanded,setExpanded]=useState<number|null>(null);
 const [loaded,setLoaded]=useState<any[]|null>(null),[progress,setProgress]=useState(''),[busy,setBusy]=useState(false),[failure,setFailure]=useState('');const active=useRef<AbortController|null>(null);
 useEffect(()=>{active.current?.abort();setExpanded(null);setLoaded(null);setProgress('');setFailure('');setBusy(false);return()=>active.current?.abort();},[symbol,publication,historyAnchor]);
 async function fill(automatic=false){if(!symbol||busy&&!automatic||!historyAnchor)return;const controller=new AbortController();active.current=controller;setBusy(true);setFailure('');
 try{for(let recovery=0;recovery<2;recovery++){try{const result=await loadInstitutionalHistory(symbol,historyAnchor,controller.signal,state=>{if(controller.signal.aborted)return;setLoaded(observedPeriods(state.days,state.calendarDates,state.date,true));window.dispatchEvent(new CustomEvent('stock-lens-institutional-data',{detail:state}));setProgress('已取得 '+state.days.length+'／60 個交易日 · '+state.pages+' 頁');});if(!result.complete)setFailure('OFFICIAL_INSTITUTIONAL_SYMBOL_MISSING');break;}catch(e){const code=e instanceof Error?e.message:'';if(recovery||controller.signal.aborted||!['OFFICIAL_INSTITUTIONAL_TIMEOUT','OFFICIAL_PUBLIC_TIMEOUT','OFFICIAL_PUBLIC_BUSY','OFFICIAL_PUBLIC_BODY_TIMEOUT','OFFICIAL_PUBLIC_HTTP_429','OFFICIAL_PUBLIC_HTTP_503','MARKET_READER_TIMEOUT'].includes(code))throw e;setProgress(p=>p+' · 已保留成功日期，冷卻65秒後續讀一次');await new Promise<void>((resolve,reject)=>{const cancel=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));},timer=setTimeout(()=>{controller.signal.removeEventListener('abort',cancel);resolve();},65000);controller.signal.addEventListener('abort',cancel,{once:true});});}}}
 catch(e){if(!controller.signal.aborted)setFailure(e instanceof Error?e.message:'INSTITUTIONAL_HISTORY_UNAVAILABLE');}finally{if(active.current===controller&&!controller.signal.aborted)setBusy(false);}}
 // Start continuation when the chips panel becomes available, not only after a second manual action.
 useEffect(()=>{if(symbol&&historyAnchor&&!cacheManaged)void fill(true);return()=>active.current?.abort();},[symbol,historyAnchor,cacheManaged]);

 const periods=(publication?flow.institutionalPeriods:loaded??flow.institutionalPeriods)??[];
 const number=(n:number|null|undefined)=>n==null?'—':(n>0?'+':'')+formatInstitutionalLotValue(n/1000);

 return <section className="panel institutional-matrix" aria-label="法人買賣超"><div className="panel-head"><h2>法人買賣超</h2><span>單位：張 · 點期間看明細</span></div>
 <div className="institutional-matrix-scroll"><table><thead><tr>{['期間','外資','投信','自營商','合計'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{periods.map(p=>{const nets=(p.complete?p.investors:p.partialInvestors)||[],values=[...Array.from({length:3},(_,i)=>nets[i]?.net??null),p.complete?p.total:p.partialTotal];return <React.Fragment key={p.period}><tr data-status={p.complete?'complete':p.availableDays?'partial':'unavailable'}><th><button aria-expanded={expanded===p.period} aria-controls={'period-detail-'+p.period} onClick={()=>setExpanded(expanded===p.period?null:p.period)}>{p.period}日 <small>{expanded===p.period?'▾':'▸'}</small></button></th>{values.map((n,i)=><td key={i} className={n!==null&&n>0?'matrix-buy':n!==null&&n<0?'matrix-sell':''}>{number(n)}</td>)}</tr>{expanded===p.period&&<tr id={'period-detail-'+p.period} className="matrix-detail"><td colSpan={5}><b>{p.dates[0]||'尚無日期'} ～ {p.dates.at(-1)||'尚無日期'}</b><p>{p.availableDays}/{p.period} 個交易日 · {p.complete?'完整期間':'部分累計，不視為完整期間'}</p><p>914 淨買賣比：{p.model914?.total?.ratio!=null?p.model914.total.ratio.toFixed(2):'無可計算比值'}{p.model914?.total?.netBuyShares!=null?' · 淨買 '+number(p.model914.total.netBuyShares)+' 張／淨賣 '+number(p.model914.total.netSellShares)+' 張':''}</p>{p.dailyRows.length>0&&<table className="matrix-daily" aria-label="逐日法人買賣超（張）">
  <thead><tr>{['日期','外資','投信','自營商','合計'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
  <tbody>{[...p.dailyRows].reverse().map(day=><tr key={day.date}><th scope="row">{day.date}</th>
  {(['foreign','trust','dealer','total'] as const).map(group=><td key={group} className={day[group]>0?'matrix-buy':day[group]<0?'matrix-sell':''}>{number(day[group])}</td>)}</tr>)}</tbody>
 </table>}{!!p.missingDates?.length&&<p>缺少日期：{p.missingDates.join('、')}</p>}</td></tr>}</React.Fragment>;})}</tbody></table></div>
 {symbol&&!publication&&<details className="matrix-source"><summary>{busy?'官方逐日續讀中':'資料補齊與來源'}{progress?' · '+progress:''}</summary><button type="button" disabled={busy} onClick={()=>void fill()}>補齊官方 60 日法人</button>{failure&&<p>{failure}；已保留成功日期。</p>}</details>}</section>;
}
