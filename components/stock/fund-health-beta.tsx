import {anomalyDescription,anomalyTooltip,scoreTooltip} from '@/lib/anomaly-display';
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
  <h3>法人異常摘要</h3>{signals.length?<div className="rows">{signals.map(r=><div key={`${r.symbol}:${r.institution}:${r.tradeDate}`} style={{flexWrap:'wrap',gap:'0.5rem'}}><span>{labels[r.institution]||r.institution} {r.direction==='BUY'?'異常買超 BUY':'異常賣超 SELL'}</span><span title={anomalyTooltip(r.zScore)}>異常程度：{anomalyDescription(r.zScore)} <small>Z = {r.zScore.toFixed(2)}</small></span><b title={scoreTooltip}>異常強度 {r.anomalyScore.toFixed(0)}/100</b></div>)}</div>:<p className="footnote">當日異常摘要尚無可用資料</p>}
  <h3>價格 × 法人</h3><p>{priceInstitutionLabel(flow)}</p><p className="footnote">行情日 {flow.quoteDate||'未取得'} · 法人日 {flow.displayDate||'未取得'}。方向描述，不代表買賣建議。</p>
  <h3>近5日法人</h3>{flow.rollingVerified?<><div className="rows">{[...flow.rollingInvestors,{label:'三大法人',net:flow.rolling}].map(g=><div key={g.label}><span>{g.label}</span><b>{signed(g.net)}</b></div>)}</div><p className="footnote">{flow.historyDates.join('、')}</p></>:<p className="footnote">5日法人資料不足</p>}
 </section>
 <section className="panel" aria-label="法人買賣超">
  <div className="panel-head"><h2>法人買賣超</h2><span>單位：張</span></div>
  {[5,10,20,30].map(n=>{const period=flow.institutionalPeriods?.find(p=>p.period===n);return <details key={n} open={n===5} style={{padding:'0.75rem 0',borderBottom:'1px solid var(--border)'}}>
   <summary style={{cursor:'pointer',fontWeight:600,fontSize:'1rem'}}>{n}日</summary>
   {period?.complete?<><div className="rows">{[...period.investors,{label:'三大法人合計',net:period.total}].map(g=><div key={g.label}><span>{g.label}</span><b className={g.net!==null&&g.net>0?'red':g.net!==null&&g.net<0?'green':''}>{signed(g.net)}</b></div>)}</div><p className="footnote">{period.dates[0]} ～ {period.dates.at(-1)}</p></>:<p className="footnote">{n}日法人資料不足</p>}
  </details>})}
  <p className="footnote">最近有效法人交易日累計；三大法人以原始股數加總後換算整數張，顯示四捨五入可能產生尾差。</p>
 </section></>;
}
