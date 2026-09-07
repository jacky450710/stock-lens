'use client';
import {useEffect,useState} from 'react';
export function LivePrice({id,fallback,change,pct}:{id:string;fallback:any;change:number;pct:number}){
 const [quote,setQuote]=useState<any>(null),[error,setError]=useState(''),[clock,setClock]=useState(Date.now());
 useEffect(()=>{let stopped=false,timer:ReturnType<typeof setTimeout>,controller:AbortController|null=null;setQuote(null);setError('');
  async function update(){if(stopped)return;if(document.hidden){timer=setTimeout(update,15000);return}controller=new AbortController();
   try{const r=await fetch(`/api/quote?id=${encodeURIComponent(id)}`,{cache:'no-store',signal:controller.signal}),q=await r.json();if(!r.ok)throw Error(q.error);if(!stopped){setQuote(q);setError(q.failed?'報價連線中斷，保留最後成交價':'')}}catch(e:any){if(!stopped&&e.name!=='AbortError')setError('報價暫時無法更新，將自動重試')}
   if(!stopped){setClock(Date.now());timer=setTimeout(update,15000)}
  }
  if(id)update();return()=>{stopped=true;clearTimeout(timer);controller?.abort()};
 },[id]);
 const price=quote?.price??fallback?.close,diff=quote?(quote.previous?quote.price-quote.previous:null):change,percent=quote?(quote.previous?diff/quote.previous*100:null):pct;
 const format=(n:any)=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
 const old=quote&&clock-Date.parse(quote.time)>120000;
 return <><div className={'price '+(diff>=0?'red':'green')}>{format(price)}<span>TWD</span></div><div className={'change '+(diff>=0?'red':'green')}>{format(diff)} ({format(percent)}%)</div><div className="quote-date">{quote?`成交時間 ${new Date(quote.time).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}`:fallback?`日線價格 ${fallback.date} · 正在取得最新報價`:'請使用上方搜尋列'}</div>{id&&<p className="quote-date" role="status">{error|| (quote?`${quote.source} · ${quote.delayed?'可能延遲':old?'最近成交（非當下報價）':'最新成交'} · 每 15 秒查詢`:'正在連接報價來源…')}</p>}<small>日 K、技術分析及法人籌碼依各區塊標示的資料日判讀。</small></>;
}
