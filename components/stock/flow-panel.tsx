import type {FlowAnalysis} from '@/lib/flow-analysis';
import {InstitutionalAnomalyPanel} from '@/components/stock/institutional-anomaly-panel';
const f=(n:number|null,d=1)=>n===null?'未取得':n.toLocaleString('zh-TW',{maximumFractionDigits:d,minimumFractionDigits:d});
const signed=(n:number|null,d=1)=>n===null?'未取得':`${n>0?'+':''}${f(n,d)}`;
export function FlowPanel({flow,anomaly}:{flow:FlowAnalysis;anomaly?:any}){
 const max=Math.max(1,...flow.investors.map(g=>Math.abs(g.net||0)));
 return <section className="panel flow-panel"><div className="panel-head"><h2>💸 今日漲跌 × 法人籌碼</h2><span>行情日 {flow.quoteDate||flow.date} · 法人日 {flow.displayDate||'未取得'}</span></div>
 <div className="flow-intro"><span className="flow-kicker">FOLLOW THE FLOWS</span><h3>{flow.headline}</h3><p>把價格、法人買賣超與交易條件一起看。</p></div><InstitutionalAnomalyPanel anomaly={anomaly}/>
 <div className="flow-metrics"><div><span>行情日漲跌幅</span><b className={flow.pct!==null&&flow.pct>0?'red':flow.pct!==null&&flow.pct<0?'green':''}>{signed(flow.pct,2)}{flow.pct!==null?'%':''}</b></div><div><span>{flow.usedLatest?'最近有效法人合計':'同日三大法人合計'}</span><b>{flow.net===null?'尚未齊全':`${signed(flow.net/1000)} 張`}</b></div><div><span>淨買賣超／成交股數</span><b>{flow.ratio===null?'—':`${signed(flow.ratio,2)}%`}</b></div></div>
 <div className="flow-investors">{flow.investors.map((g,i)=><div className="flow-investor" key={g.label}><span>{['🌏','🏦','🏢'][i]} {g.label}</span><strong className={g.net!==null&&g.net>0?'red':g.net!==null&&g.net<0?'green':''}>{g.net===null?'資料未齊':`${signed(g.net/1000)} 張`}</strong><div className="flow-track" aria-hidden="true"><i style={{width:`${g.net===null?0:Math.abs(g.net)/max*100}%`,background:g.net!==null&&g.net<0?'#168348':'#d6364b'}}/></div><small>{g.net===null?'不以零代替缺漏':g.net>0?'買超':g.net<0?'賣超':'買賣平衡'}</small></div>)}</div>
 <div className={'flow-advice '+flow.tone}><b>🧭 觀察與應對</b><p>{flow.advice}</p>{flow.split&&<p>⚖️ 外資與投信方向分歧，法人並非一致看法，需分開追蹤。</p>}</div>
 <div className="flow-history"><span>📅 最近 5 個有效法人交易日累計</span><b>{flow.rolling===null?'完整資料不足':`${signed(flow.rolling/1000)} 張`}</b><small>{flow.historyDates[0]} ～ {flow.displayDate}；不足 5 日完整資料時不外推。</small>{flow.rollingInvestors?.map(g=><small key={g.label}>{g.label}：{g.net===null?'資料不足':`${signed(g.net/1000)} 張`}</small>)}</div>
 <div className="footnote">籌碼來源：{flow.source}；狀態：{flow.status}；本次顯示籌碼日期：{flow.displayDate||flow.latestDate||'未取得'}。法人資料通常於盤後更新，盤中與資料未齊時不作同日結論。買賣超是股數差額（1 張＝1,000 股），不是全市場資金淨流入金額；比例不是持股比。自營商包含避險交易，不一定代表方向看法。以上為規則式研究觀察，不代表漲跌原因或報酬保證。 <a href="https://finmind.github.io/tutor/TaiwanMarket/Chip/" target="_blank" rel="noreferrer">FinMind 說明 ↗</a> · <a href="https://www.twse.com.tw/zh/trading/foreign/t86.html" target="_blank" rel="noreferrer">證交所 T86 ↗</a></div></section>
}
