'use client';
import {useEffect,useRef,useState} from 'react';
import {loadInstitutionalHistory} from '@/lib/institutional-history-client';
import {formatInstitutionalShares} from '@/lib/institutional-units';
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

export function InstitutionalPeriods({flow,symbol}:{flow:FlowAnalysis;symbol?:string}){
 const historyAnchor=flow.displayDate||flow.quoteDate;
 const [loaded,setLoaded]=useState<any[]|null>(null),[progress,setProgress]=useState(''),[busy,setBusy]=useState(false),[failure,setFailure]=useState('');const active=useRef<AbortController|null>(null);
 useEffect(()=>{active.current?.abort();setLoaded(null);setProgress('');setFailure('');setBusy(false);return()=>active.current?.abort();},[symbol]);
 async function fill(automatic=false){if(!symbol||busy&&!automatic||!historyAnchor)return;const controller=new AbortController();active.current=controller;setBusy(true);setFailure('');
 try{for(let recovery=0;recovery<2;recovery++){try{const result=await loadInstitutionalHistory(symbol,historyAnchor,controller.signal,state=>{if(controller.signal.aborted)return;setLoaded(observedPeriods(state.days,state.calendarDates,state.date,true));window.dispatchEvent(new CustomEvent('stock-lens-institutional-data',{detail:state}));setProgress('已取得 '+state.days.length+'／60 個交易日 · '+state.pages+' 頁');});if(!result.complete)setFailure('OFFICIAL_INSTITUTIONAL_SYMBOL_MISSING');break;}catch(e){const code=e instanceof Error?e.message:'';if(recovery||controller.signal.aborted||!['OFFICIAL_INSTITUTIONAL_TIMEOUT','OFFICIAL_PUBLIC_TIMEOUT','OFFICIAL_PUBLIC_BUSY','OFFICIAL_PUBLIC_BODY_TIMEOUT','OFFICIAL_PUBLIC_HTTP_429','OFFICIAL_PUBLIC_HTTP_503','MARKET_READER_TIMEOUT'].includes(code))throw e;setProgress(p=>p+' · 已保留成功日期，冷卻65秒後續讀一次');await new Promise<void>((resolve,reject)=>{const cancel=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));},timer=setTimeout(()=>{controller.signal.removeEventListener('abort',cancel);resolve();},65000);controller.signal.addEventListener('abort',cancel,{once:true});});}}}
 catch(e){if(!controller.signal.aborted)setFailure(e instanceof Error?e.message:'INSTITUTIONAL_HISTORY_UNAVAILABLE');}finally{if(active.current===controller&&!controller.signal.aborted)setBusy(false);}}
 // Start continuation when the chips panel becomes available, not only after a second manual action.
 useEffect(()=>{if(symbol&&historyAnchor)void fill(true);return()=>active.current?.abort();},[symbol,historyAnchor]);

 return (<section className="panel" aria-label="法人買賣超">
  <div className="panel-head"><h2>法人買賣超</h2><span>單位：張</span></div>
  {symbol&&<div className="institutional-history-load"><button type="button" disabled={busy} onClick={()=>void fill()}>{busy?'官方逐日讀取中…':'補齊官方 60 日法人'}</button><small role="status">{progress}</small>{failure&&<details><summary>部分資料尚未補齊</summary><p>{failure}；已保留成功日期，未自動重試。</p></details>}</div>}<div className="institutional-period-grid">{[1,3,5,10,20,30,60].map(n=>{const period=n===1&&!loaded?{period:1,availableDays:flow.latestInvestors.some(g=>g.net!==null)?1:0,complete:flow.latestInvestors.every(g=>g.net!==null),status:flow.latestInvestors.every(g=>g.net!==null)?'complete':'partial',investors:flow.latestInvestors,partialInvestors:flow.latestInvestors,total:flow.net,partialTotal:flow.net,dates:[flow.displayDate]}:(loaded||flow.institutionalPeriods)?.find(p=>p.period===n),count=period?.availableDays||0;return <section className="institutional-period-card" key={n} data-status={period?.status||'unavailable'}>
   <div className="institutional-period-head"><h3>{n}日</h3><span className={period?.complete?'source-badge source-ready':'source-badge source-stale'}>{period?.complete?'完整':count?`僅涵蓋 ${count}／${n} 個交易日`:'暫無資料'}</span></div>
   {count?<><div className="rows">{[...(period!.complete?period!.investors:period!.partialInvestors),{label:'三大法人',net:period!.complete?period!.total:period!.partialTotal}].map(g=><div key={g.label}><span>{g.label}</span><b className={g.net!==null&&g.net>0?'red':g.net!==null&&g.net<0?'green':''}>{signed(g.net)}</b></div>)}</div><p className="footnote">{period!.dates[0]} ～ {period!.dates.at(-1)}{!period?.complete?' · 以下僅為部分累計，不作完整期間判斷':''}</p>{period?.missingDates?.length>0&&<details><summary>缺少 {period.missingDates.length} 個交易日</summary><p>{period.missingDates.join('、')}</p><p>尚未取得可信法人資料，不以零值替代。</p></details>}{period?.model914?.total&&<details><summary>914 淨買賣比觀察</summary><p>逐日淨買超累計 {signed(period.model914.total.netBuyShares)}；逐日淨賣超累計 {signed(period.model914.total.netSellShares)}。比值 {period.model914.total.ratio===null?'無淨賣超，無法計算':period.model914.total.ratio.toFixed(2)}{period.model914.total.meetsThreshold===null?'':period.model914.total.meetsThreshold?' · ≥2':' · 未達2'}。</p><p>以逐日淨額計算，非實際買進／賣出總量，非交易建議。</p></details>}</>:<p className="footnote">尚無法人買賣超歷史</p>}
  </section>})}</div>
 </section>);}
