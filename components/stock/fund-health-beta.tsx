import {anomalyDescription} from '@/lib/anomaly-display';
import type {FlowAnalysis} from '@/lib/flow-analysis';

export function priceInstitutionLabel(flow:FlowAnalysis){
 if(flow.quoteDate!==flow.displayDate)return '行情與法人日期不同，暫不判讀';
 if(flow.provisional)return '盤中行情，等待收盤確認';
 if(flow.net===null||flow.pct===null)return '資料不足，暫不判讀';
 if(flow.net===0||flow.pct===0)return '價格或法人方向中性';
 return flow.net>0?(flow.pct>0?'資金價格共振':'法人承接 / 價格尚未同步'):(flow.pct>0?'價格強但法人偏賣':'資金價格共弱');
}
export const formatInstitutionalLots=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?`${n>0?'+':n<0?'-':''}${Math.round(Math.abs(n)/1000).toLocaleString('zh-TW')} 張`:'資料不足';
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

export function InstitutionalPeriods({flow}:{flow:FlowAnalysis}){return (<section className="panel" aria-label="法人買賣超">
  <div className="panel-head"><h2>法人買賣超</h2><span>單位：張</span></div>
  <div className="institutional-period-grid">{[1,5,10,20,30].map(n=>{const period=n===1?{period:1,availableDays:flow.latestInvestors.some(g=>g.net!==null)?1:0,complete:flow.latestInvestors.every(g=>g.net!==null),status:flow.latestInvestors.every(g=>g.net!==null)?'complete':'partial',investors:flow.latestInvestors,total:flow.net,dates:[flow.displayDate]}:flow.institutionalPeriods?.find(p=>p.period===n),count=period?.availableDays||0;return <section className="institutional-period-card" key={n} data-status={period?.status||'unavailable'}>
   <div className="institutional-period-head"><h3>{n}日</h3><span className={period?.complete?'source-badge source-ready':'source-badge source-stale'}>{period?.complete?'完整':count?`已取得 ${count} / ${n} 個交易日`:'暫無資料'}</span></div>
   {count?<><div className="rows">{[...period!.investors,{label:'三大法人',net:period!.total}].map(g=><div key={g.label}><span>{g.label}</span><b className={g.net!==null&&g.net>0?'red':g.net!==null&&g.net<0?'green':''}>{signed(g.net)}</b></div>)}</div><p className="footnote">{period!.dates[0]} ～ {period!.dates.at(-1)}{!period?.complete?' · 依已取得資料累計':''}</p></>:<p className="footnote">尚無法人買賣超歷史</p>}
  </section>})}</div>
 </section>);}
