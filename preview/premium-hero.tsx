'use client';
import {useState,useEffect} from 'react';
import {Star,Clock3,ArrowUpRight,ArrowDownRight} from 'lucide-react';
import {formatPrice,formatVolume} from '@/lib/price-format';
import {chineseStockName,visibleIndustry} from '@/lib/stock-display';
import {PremiumThemeToggle} from './premium-theme';
export function PremiumHero({data,id,onWatch}:{data:any;id:string;onWatch:()=>void}){
 const [starred,setStarred]=useState(false);
 useEffect(()=>{try{setStarred(JSON.parse(localStorage.getItem('stock-lens-watch')||'[]').includes(id))}catch{setStarred(false)}},[id]);
 const q=data?.resolvedQuoteData?.validation?.valid&&!data?.resolvedQuoteData?.validation?.publicationFailed?data.daily:null;
 const negative=q?.change<0,industry=visibleIndustry(data?.company?.industry||data?.industry);
 return <section className="premium-quote premium-card" aria-label="個股核心行情">
  <div className="premium-stock-heading"><div><span className="premium-stock-code">{id||'台灣市場'}{data?.market?' · '+data.market:''}{industry?' · '+industry:''}</span><h1>{id?chineseStockName(id,data?.name):'選擇股票開始研究'}</h1></div><div className="premium-hero-actions"><button type="button" disabled={!id} className={'premium-star'+(starred?' selected':'')} aria-label={starred?'移除自選':'加入自選'} aria-pressed={starred} onClick={()=>{onWatch();setStarred(s=>!s)}}><Star size={24} fill={starred?'currentColor':'none'}/></button><PremiumThemeToggle/></div></div>
  <div className="premium-quote-price"><strong>{formatPrice(q?.close,id)}</strong><span>TWD</span><span className={'premium-change'+(negative?' negative':'')}>{q?.change!=null&&(negative?<ArrowDownRight size={18}/>:<ArrowUpRight size={18}/>)}{q?.change!=null?(q.change>0?'+':'')+formatPrice(q.change,id):'—'} {q?.changePct!=null?'('+q.changePct.toLocaleString('zh-TW',{maximumFractionDigits:2})+'%)':''}</span></div>
  <div className="premium-quote-stats">{[['開盤',formatPrice(q?.open,id)],['最高',formatPrice(q?.high,id)],['最低',formatPrice(q?.low,id)],['成交量',formatVolume(q?.volume!=null?q.volume/1000:null)]].map(([label,value])=><div key={label}><span>{label}</span><b>{value}{label==='成交量'&&<small>張</small>}</b></div>)}</div>
  <p className="premium-quote-date"><Clock3 size={15}/>行情 {q?.date||'等待可信行情'}{q?.stale&&<span>最近有效資料</span>}</p>
 </section>;
}
