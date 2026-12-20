'use client';

import {useMemo,useState} from 'react';
import {stockBullBear,type Direction} from '@/lib/stock-bull-bear';
import './stock-bull-bear.css';

const sides=[['bull','多方'],['bear','空方']] as const;
const categories=[['chips','籌碼面'],['price','價量面']] as const;
const filters=[['all','全部'],...sides] as const;

export function StockBullBear({input}: {input:Parameters<typeof stockBullBear>[0]}){
 const [filter,setFilter]=useState<Direction|'all'>('all');
 const conditions=useMemo(()=>stockBullBear(input),[input]);
 const bull=conditions.filter(row=>row.side==='bull').length,bear=conditions.length-bull;
 const advantage=bull>bear?'bull':bear>bull?'bear':'even';
 const headline=advantage==='bull'?'多方優勢':advantage==='bear'?'空方優勢':conditions.length?'多空拉鋸':'尚無符合的條件';
 return <section className="fund-card fund-financial stock-bull-bear" aria-label="多空條件總覽">
  <div className="fund-heading"><h2>多空條件總覽</h2>{input.date&&<span>資料基準 {input.date}</span>}</div>
  <strong className="stock-bull-bear-headline" data-side={advantage}>{headline}</strong>
  <p className="stock-bull-bear-count"><b data-side="bull">多方 符合 {bull} 項</b><span> · </span><b data-side="bear">空方 符合 {bear} 項</b></p>
  <div className="stock-bull-bear-bar" aria-hidden="true">
   {bull>0&&<span data-side="bull" style={{flexGrow:bull}}/>}
   {bear>0&&<span data-side="bear" style={{flexGrow:bear}}/>}
  </div>
  <div className="stock-bull-bear-filter" role="group" aria-label="篩選多空條件">
   {filters.map(([key,label])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}
  </div>
  <div className="stock-bull-bear-columns" data-filter={filter}>
   {sides.filter(([side])=>filter==='all'||filter===side).map(([side,title])=><section key={side} data-side={side} className="stock-bull-bear-column">
    <h3>{title}條件</h3>
    {categories.map(([key,label])=>{
     const items=conditions.filter(row=>row.side===side&&row.category===key);
     return <div className="stock-bull-bear-group" key={key}>
      <h4>{label}</h4>
      {items.length>0?<ul>{items.map(item=><li key={item.id}>
       <b>{item.label}</b><small>{item.detail}</small>
      </li>)}</ul>:<small>目前無符合條件</small>}
     </div>;
    })}
   </section>)}
  </div>
  <p className="fund-footnote">條件逐項計數，資料缺漏與中性訊號不計。連買賣以交易日為準，融資增加列為槓桿風險。週 K／月 K 僅採完整區間。</p>
 </section>;
}
