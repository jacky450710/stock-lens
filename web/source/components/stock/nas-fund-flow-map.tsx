'use client';
import {RefreshCw} from 'lucide-react';
import {useMemo} from 'react';
import {useNasAnalytics,refreshNasAnalytics} from '@/lib/nas-analytics-client';
import {nasFundFlow} from '@/lib/nas-fund-flow';
import {FundFlowMap} from './fund-flow-map';
export function NasFundFlowMap({onPick}:{onPick:(symbol:string)=>void}){
 const {snapshot,stocks,loading,loaded,total,error}=useNasAnalytics(),flow=useMemo(()=>snapshot?nasFundFlow(snapshot,stocks):null,[snapshot,stocks]);
 return <section className="nas-fund-flow compact-flow"><header className="compact-market-heading"><h2>資金流向</h2><button className="compact-market-refresh" aria-label="重新讀取資金流向" title="重新讀取資金流向" disabled={loading} onClick={()=>void refreshNasAnalytics(true)}><RefreshCw size={18} className={loading?'spin':''}/></button></header><p className="compact-flow-status" role="status">行情 {flow?.priceDates||snapshot?.date||'讀取中'} · 法人 {flow?.date||snapshot?.settledDate||snapshot?.date||'讀取中'} <span>R2 {loaded}/{total||'…'}{loading?' 續讀中':''}</span></p>{flow&&snapshot&&<><FundFlowMap days={flow.days} rows={flow.rows} date={flow.date} source="NAS R2 · 法人淨股數 × 最新收盤價估算" fetchedAt={snapshot.generatedAt} nasCashFlow onPick={onPick}/></>}{!snapshot&&<p role="status">正在讀取 R2 法人資料 {loaded}/{total} 分片</p>}{error&&<details><summary>R2 讀取狀態</summary>{error}</details>}</section>;
}
