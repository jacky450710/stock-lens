'use client';
import {useEffect,useState} from 'react';
import {stockQuery} from '@/lib/stock-client-cache';
const names:Record<string,string>={'price:TWSE':'上市行情','price:TPEx':'上櫃行情','institutional:TWSE':'上市法人','institutional:TPEx':'上櫃法人',etf:'ETF',replication:'可信資料同步'};
export function DataUpdateStatus(){
 const [data,setData]=useState<any>(null);
 useEffect(()=>{let active=true;const read=()=>{if(document.hidden)return;void stockQuery('data-update-status','/api/data-status',{cache:'no-store'},5000).then(j=>{if(active)setData(j)}).catch(()=>{});};read();document.addEventListener('visibilitychange',read);return()=>{active=false;document.removeEventListener('visibilitychange',read)}},[]);
 if(!data?.states?.length)return null;
 const published=data.remoteMarket?.status==='verified'?data.remoteMarket:null;
 return <details className="member-card data-update-status"><summary>資料更新狀態 · {published?.date||data.latestEffectiveTradeDate||'正在確認'}</summary><div className="member-info">{data.states.filter((s:any)=>names[s.dataset]).map((s:any)=><div key={s.dataset}><b>{names[s.dataset]}</b><p>{s.dataset==='price:TWSE'&&published?published.date:s.effectiveTradeDate||'尚未確認有效日期'} · {s.dataset==='price:TWSE'&&published?'已發布行情（partial）':s.recovering?'背景補齊中':s.status==='retry'?'保留可信資料，等待重試':s.completeness==='complete'?'已驗證':'部分資料'}</p>{s.dataset==='price:TWSE'&&published&&s.effectiveTradeDate!==published.date&&<small>原儲存快照 {s.effectiveTradeDate||'尚未確認'}；新報價為唯讀發布資料。</small>}{s.lastSuccessAt&&<small>原更新工作最近完成 {new Date(s.lastSuccessAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}</small>}</div>)}</div></details>;
}
