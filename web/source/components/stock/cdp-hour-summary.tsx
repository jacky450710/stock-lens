'use client';
import {formatIntradayPrice as formatPrice} from '@/lib/intraday-chart-presentation';
import {chartTimeLabel} from '@/lib/intraday-candles';
import type {CdpHourSummary} from '@/lib/cdp-hour-summary';

export function CdpHourSummaryCard({model:m,loading=false,nextSession=false}:{model:CdpHourSummary;loading?:boolean;nextSession?:boolean}){
 const tone=m.state==='強多共振'?'strong':m.state==='偏多觀察'?'bull':m.state==='偏空觀察'?'bear':'neutral';
 const price=(v:number|null)=>v===null?'—':formatPrice(v,m.symbol);
 const title=nextSession?'60 分 K 走勢觀察':'CDP × 60分K 共振區';
 return <section className="cdp-hour-summary" aria-label={title} data-state={tone}>
  <header><h3>{title}</h3><span>{nextSession?m.hourDate&&`資料日 ${m.hourDate}`:'V1 · 條件觀察'}</span></header>
  {!nextSession&&<p className="cdp-hour-verdict" role="status">{m.state}</p>}
  <p className="cdp-hour-reason">{loading&&m.close60===null?'正在讀取這檔股票的 60 分 K…':m.reason}</p>
  <dl className="cdp-hour-metrics"><div><dt>60 分收盤</dt><dd>{price(m.close60)}</dd></div>{m.ma60!==null&&<div><dt>MA60</dt><dd>{price(m.ma60)}</dd></div>}<div><dt>近 3 根趨勢</dt><dd>{m.trend||'資料不足'}</dd></div>{([['MA5',m.ma5],['MA10',m.ma10],['MA20',m.ma20]] as const).map(([label,value])=>value!=null&&<div key={label}><dt>{label}</dt><dd>{price(value)}</dd></div>)}</dl>
  {(m.aboveMa60!==null||!nextSession)&&<p className="cdp-hour-status">
   {m.aboveMa60!==null&&`MA60 位置：${m.close60===m.ma60?'碰到':m.aboveMa60?'上方':'下方'}`}
   {!nextSession&&`${m.aboveMa60===null?'':' · '}基本共振：${m.basicResonance===null?'暫不判定':m.basicResonance?'具備偏多條件':'未形成偏多條件'}`}
  </p>}
  {!nextSession&&<details><summary>五價位與判斷依據</summary>
   <dl className="cdp-hour-levels">{(['AH','NH','CDP','NL','AL'] as const).map(k=><div key={k}><dt>{k}</dt><dd>{price(m.levels?.[k]??null)}</dd></div>)}</dl>
   <ul>{m.reasons.map(r=><li key={r}>{r}</li>)}</ul>
   <p>NH 接近範圍：最多相差 {price(m.nearDistance)}（NH 的 0.3% 與 1 個 tick 取較大值）。趨勢依近 3 根已完成 K 棒的收盤連續性與變動幅度判定，不代表後續預測。</p>
   <p>CDP 適用日 {m.cdpDate||'待補'} · 60 分資料日 {m.hourDate||'待補'}{m.lastEndTime?` · 截止 ${chartTimeLabel(m.lastEndTime)}`:''}{m.source?` · ${m.source}`:''}</p>
   <p>條件成立僅供觀察，不代表站穩確認或買賣建議。</p>
  </details>}
 </section>;
}
