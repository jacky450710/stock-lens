'use client';

import {useMemo,useState} from 'react';
import type {Bar} from '@/lib/analysis';
import {formatPrice} from '@/lib/price-format';
import {stockRuleDiagnosis} from '@/lib/stock-rule-diagnosis';

const empty:Bar[]=[];
const signed=(n:number)=>n>0?`+${n}`:String(n);

export function StockRuleDiagnosis({symbol,bars=empty,quotePrice,quoteDate}:{
 symbol:string;bars?:Bar[];quotePrice?:number;quoteDate?:string;
}){
 const [held,setHeld]=useState(false),[cost,setCost]=useState('');
 const result=useMemo(()=>stockRuleDiagnosis(bars,symbol,quotePrice!=null&&quoteDate?{price:quotePrice,date:quoteDate}:undefined),
  [bars,symbol,quotePrice,quoteDate]);
 const price=(value:number|null|undefined)=>formatPrice(value,symbol);
 const action=held?result?.holding:result?.buying;
 const tone=action==='買進'||action==='續抱'?'bullish':action==='停損'||action==='減碼'||action==='偏空避開'?'bearish':'neutral';
 const costValue=Number(cost),gain=result&&Number.isFinite(costValue)&&costValue>0?(result.spot/costValue-1)*100:null;
 const trailingActive=gain!==null&&gain>=7;
 const plan=result?.plan;
 return <section className="stock-rule-card" aria-labelledby="stock-rule-title">
  <header className="stock-rule-head">
   <div><h2 id="stock-rule-title">朱家泓技術面規則診斷</h2>{result&&<small>日 K · {result.date}{result.spotDate!==result.date&&` · 現價 ${result.spotDate}`}</small>}</div>
   <div className="stock-rule-status" role="group" aria-label="我目前的持有狀態">
    <span>我目前</span>
    <button type="button" aria-pressed={!held} onClick={()=>setHeld(false)}>沒有持有</button>
    <button type="button" aria-pressed={held} onClick={()=>setHeld(true)}>已持有</button>
   </div>
  </header>
  {!result?<p className="stock-rule-note">取得已收盤日 K 後顯示技術規則結果。</p>:<>
   <div className="stock-rule-verdict">
    {action?<b className="technical-pill" data-tone={tone}>{action}</b>:<span>已取得 {result.bars} 根日 K</span>}
    {result.checks.length>0&&<span>規則合計 <strong>{signed(result.score)} 分</strong></span>}
   </div>
   {(result.support||result.resistance)&&<dl className="stock-rule-metrics">
    {result.support&&<div><dt>近期支撐</dt><dd>{price(result.support.price)}</dd><small>{result.support.label}</small></div>}
    {result.resistance&&<div><dt>近期壓力</dt><dd>{price(result.resistance.price)}</dd><small>{result.resistance.label}</small></div>}
   </dl>}
   {!held&&plan&&<>
    <h3>{plan.setup}</h3>
    <dl className="stock-rule-metrics">
     {plan.entryRange&&<div><dt>買進區間</dt><dd>{price(plan.entryRange[0])}～{price(plan.entryRange[1])}</dd></div>}
     {plan.stop!==null&&<div><dt>停損參考</dt><dd>{price(plan.stop)}</dd>{plan.stopBasis&&<small>{plan.stopBasis}下一檔</small>}</div>}
     {plan.target!==null&&<div><dt>第一目標</dt><dd>{price(plan.target)}</dd>{plan.targetBasis&&<small>{plan.targetBasis}</small>}</div>}
     {plan.rr!==null&&<div><dt>現價潛在賺賠比</dt><dd>{plan.rr.toFixed(2)} 倍</dd></div>}
    </dl>
    <p className="stock-rule-note" data-tone={plan.noChase?'bearish':undefined}>{plan.reason}</p>
   </>}
   {held&&<>
    {result.defense.length>0&&<ul className="stock-rule-defense">
     {result.defense.map(line=><li key={line.label} data-tone={line.broken?'bearish':undefined}>
      {line.label} <b>{price(line.price)}</b> · {line.broken?'失守':'守穩'}
     </li>)}
    </ul>}
    {result.highReversal&&<p className="stock-rule-note" data-tone="bearish">已出現高檔變盤訊號，留意減碼。</p>}
    <div className="stock-rule-cost">
     <label>持有成本（選填）<input type="number" min="0" step="any" inputMode="decimal" value={cost} onChange={event=>setCost(event.target.value)} placeholder="元"/></label>
     {gain!==null&&Number.isFinite(gain)&&<b>現價損益 {gain>0?'+':''}{gain.toFixed(2)}%</b>}
    </div>
    <p className="stock-rule-note">獲利達 7% 以上改以 5／10／20 日線或大量 K 低點設移動停利。
     {trailingActive&&result.trailing&&` 目前可參考 ${result.trailing.label} ${price(result.trailing.price)}。`}
    </p>
   </>}
   {result.checks.length>0&&<details className="stock-rule-details">
    <summary>逐條計分與價位依據</summary>
    <ul>{result.checks.map(rule=><li key={rule.label}>
     <div><b>{rule.label}</b><strong data-tone={rule.points>0?'bullish':rule.points<0?'bearish':'neutral'}>{signed(rule.points)} 分</strong></div>
     <p>{rule.reason}</p>
    </li>)}</ul>
   </details>}
   <p className="stock-rule-note">參考《抓住飆股輕鬆賺》與《抓住K線獲利無限》的觀念，分數與門檻為本站規則設定。</p>
  </>}
 </section>;
}
