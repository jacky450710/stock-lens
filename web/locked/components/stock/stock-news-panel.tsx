'use client';
import {useEffect,useState} from 'react';
import {readApiJson} from '@/lib/client-api-error';
import type {StockNews} from '@/lib/stock-news';

export function StockNewsPanel({symbol,active,data}:{symbol:string;active:boolean;data:any}){
 const [fresh,setFresh]=useState<any>(null),[status,setStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
 useEffect(()=>{
  if(!active||!symbol)return;
  const controller=new AbortController();
  setStatus('loading');
  void fetch('/api/stock-news?'+new URLSearchParams({id:symbol}),{signal:controller.signal,cache:'no-store'})
   .then(readApiJson).then(value=>{
    if(controller.signal.aborted)return;
    if(value.symbol!==symbol||!Array.isArray(value.news))throw Error('NEWS_RESPONSE_INVALID');
    setFresh(value);setStatus(value.status==='unavailable'?'unavailable':'ready');
   }).catch(()=>{if(!controller.signal.aborted)setStatus('unavailable');});
  return ()=>controller.abort();
 },[symbol,active]);
 const snapshot=fresh?.news?.length||fresh?.status==='ready'?fresh:data;
 const now=Date.now(),articles:StockNews[]=(snapshot?.news||[]).filter((a:StockNews)=>{
  const age=now-Date.parse(a.publishedAt||a.date);
  return age>=0&&age<=14*86400000&&/^https:\/\//i.test(a.url);
 }).slice(0,6);
 return <section className="panel" aria-label="產業時事與新聞"><div className="panel-head"><h2>📰 產業時事與新聞</h2><span>近 14 日</span></div>
  {articles.length?<ul className="stock-story-list">{articles.map(article=><li key={article.url}><a href={article.url} target="_blank" rel="noopener noreferrer">
   <div className="stock-story-meta"><span>{article.scope==='industry'?'產業時事':'個股新聞'}</span><span>{article.source}</span>
    <time dateTime={article.publishedAt||article.date}>{new Date(article.publishedAt||article.date).toLocaleDateString('zh-TW',{timeZone:'Asia/Taipei'})}</time></div>
   <strong>{article.title}</strong></a></li>)}</ul>:<p className="pad" role="status">{status==='loading'?'正在取得個股與產業新聞…':status==='unavailable'?'新聞來源暫時無法更新。':'近 14 日未找到相關個股或產業新聞。'}</p>}
 </section>;
}
