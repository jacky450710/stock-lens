'use client';

import {useEffect,useMemo,useState} from 'react';
import {cachedIntraday} from '@/lib/intraday-client-cache';
import {BULL_BEAR_CHECKS,stockBullBear,summarizeBullBear,type BullBearInput,type Direction} from '@/lib/stock-bull-bear';
import './stock-bull-bear.css';

const sides=[['bull','多方'],['bear','空方']] as const;
const categories=[['chips','籌碼面'],['price','價量面'],['fundamentals','基本面']] as const;
const filters=[['all','全部'],...sides] as const;

export function StockBullBear({input}: {input:BullBearInput}){
 const [filter,setFilter]=useState<Direction|'all'>('all');
 const [local,setLocal]=useState<{key:string;rows:unknown[]}>();
 const key=input.symbol+':'+input.date;
 useEffect(()=>{
  if(!input.symbol||!input.date)return;
  let active=true;
  void Promise.allSettled([cachedIntraday(input.symbol,15),cachedIntraday(input.symbol,60)]).then(results=>{
   if(active)setLocal({key,rows:results.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[])});
  });
  return()=>{active=false;};
 },[input.symbol,input.date,key]);
 const {conditions,coverage}=useMemo(()=>stockBullBear({...input,
  intraday:[...(input.intraday??[]),...(local?.key===key?local.rows:[])],
 }),[input,local,key]);
 const {bull,bear,advantage,bullShare,bearShare}=summarizeBullBear(conditions);
 const headline=advantage==='bull'?'多方優勢':advantage==='bear'?'空方優勢':'多空拉鋸';
 const visible=sides.filter(([side])=>filter==='all'||filter===side);
 return <section className="fund-card fund-financial stock-bull-bear" aria-label="多空條件總覽">
  <div className="fund-heading"><h2>多空條件總覽</h2>{input.date&&<span>資料基準 {input.date}</span>}</div>
  <strong className="stock-bull-bear-headline" data-side={advantage}>{headline}</strong>
  <p className="stock-bull-bear-count">
   <b data-side="bull"><span aria-hidden="true">● </span>多方 符合 {bull} 項</b>
   <b data-side="bear"><span aria-hidden="true">● </span>空方 符合 {bear} 項</b>
  </p>
  <div className="stock-bull-bear-bar" aria-hidden="true">
   {bull>0&&<span data-side="bull" style={{width:bullShare+'%'}}/>}
   {bear>0&&<span data-side="bear" style={{width:bearShare+'%'}}/>}
  </div>
  <div className="stock-bull-bear-filter" role="group" aria-label="篩選多空條件">
   {filters.map(([key,label])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}
  </div>
  <div className="stock-bull-bear-grid" data-filter={filter}>
   {visible.map(([side,title])=><h3 key={side} data-side={side}>{title}</h3>)}
   {categories.map(([category,label])=>{
    const matched=conditions.filter(row=>row.category===category);
    if(!matched.length)return null;
    return <section key={category} className="stock-bull-bear-group">
     <h4>{label} <small>資料可判定 {coverage[category]}／{BULL_BEAR_CHECKS[category]} 項</small></h4>
     <div className="stock-bull-bear-grid" data-filter={filter}>
      {visible.map(([side])=>{
       const items=matched.filter(row=>row.side===side);
       return <div key={side} data-side={side} className="stock-bull-bear-column">
        {items.length?<ul>{items.map(item=><li key={item.id}>
         <b>{item.label}</b><small>{item.detail}</small>
        </li>)}</ul>:<small>無明顯觸發條件</small>}
       </div>;
      })}
     </div>
    </section>;
   })}
  </div>
  {!conditions.length&&<p className="fund-footnote">{Object.values(coverage).some(Boolean)?'目前無明顯觸發條件。':'目前沒有足夠資料可判定。'}</p>}
  <p className="fund-footnote">條件統計僅供客觀指標彙整，不構成投資建議。</p>
 </section>;
}
