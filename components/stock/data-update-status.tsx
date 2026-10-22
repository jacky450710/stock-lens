'use client';
import {useEffect,useState} from 'react';
import {stockQuery} from '@/lib/stock-client-cache';
const names:Record<string,string>={'price:TWSE':'上市行情','price:TPEx':'上櫃行情','institutional:TWSE':'上市法人','institutional:TPEx':'上櫃法人',etf:'ETF',replication:'可信資料同步'};
export function DataUpdateStatus(){
 const [data,setData]=useState<any>(null);
 useEffect(()=>{let active=true;const read=()=>{if(document.hidden)return;void stockQuery('data-update-status','/api/data-status',{cache:'no-store'},5000).then(j=>{if(active)setData(j)}).catch(()=>{});};read();document.addEventListener('visibilitychange',read);return()=>{active=false;document.removeEventListener('visibilitychange',read)}},[]);
 if(!data?.states?.length)return null;
 const published=data.remoteMarket?.status==='verified'?data.remoteMarket:null;
 return <details className="member-card data-update-status"><summary>資料更新狀態 · {data.latestOnlineTradeDate||published?.date||data.latestEffectiveTradeDate||'正在確認'}</summary><div className="member-info">{data.states.filter((s:any)=>names[s.dataset]).map((s:any)=>{const live=data.officialOnline?.find((r:any)=>r.dataset===s.dataset);return <div key={s.dataset}><b>{names[s.dataset]}</b><p>{live?.tradeDate||(s.dataset==='price:TWSE'&&published?published.date:s.effectiveTradeDate)||'尚未確認有效日期'} · {live?(live.networkSucceeded?'官方線上新取得（partial）':live.errorCode?'官方查詢失敗，保留可信資料':'可信快取（未重新取數）'):s.dataset==='price:TWSE'&&published?'已發布行情（partial）':s.recovering?'背景補齊中':s.status==='retry'?'保留可信資料，等待重試':s.completeness==='complete'?'已驗證':'部分資料'}</p>{s.dataset==='price:TWSE'&&published&&s.effectiveTradeDate!==published.date&&<small>原儲存快照 {s.effectiveTradeDate||'尚未確認'}；新報價為唯讀發布資料。</small>}{live&&<small>歷史儲存至 {s.effectiveTradeDate||'尚未確認'}；本次線上查詢未寫入歷史。{live.errorCode?' '+live.errorCode:''}</small>}{live?.lastSuccessAt&&<small>官方最後成功取得 {new Date(live.lastSuccessAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}</small>}{s.lastSuccessAt&&<small>原更新工作最近完成 {new Date(s.lastSuccessAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}</small>}</div>})}</div></details>;
}
