'use client';
import {RefreshCw} from 'lucide-react';
import {useMemo,useState} from 'react';
import {SectorRotationPlayback} from './sector-rotation-playback';
import {useNasAnalytics,refreshNasAnalytics} from '@/lib/nas-analytics-client';
import {nasFundFlow} from '@/lib/nas-fund-flow';
import {FundFlowMap} from './fund-flow-map';
export function NasFundFlowMap({onPick}:{onPick:(symbol:string)=>void}){
 const [replay,setReplay]=useState(false);
 const {snapshot,stocks,loading,loaded,total,error}=useNasAnalytics(),flow=useMemo(()=>snapshot?nasFundFlow(snapshot,stocks):{days:[],rows:[],date:'',priceDates:''},[snapshot,stocks]);
 return <section className="nas-fund-flow compact-flow"><header className="compact-market-heading"><h2>資金流向</h2><button className="compact-market-refresh" aria-label="重新讀取資金流向" title="重新讀取資金流向" onClick={()=>void refreshNasAnalytics(true)}><RefreshCw size={18} className={loading?'spin':''}/></button></header><p className="compact-flow-status" role="status">行情 {flow?.priceDates||snapshot?.date||'讀取中'} · 法人 {flow?.date||snapshot?.settledDate||snapshot?.date||'讀取中'} <span>R2 {loaded}/{total||'…'}{loading?' 續讀中':''}</span></p><><FundFlowMap days={flow.days} rows={flow.rows} date={flow.date} source="NAS R2 · 法人淨股數 × 最新收盤價估算" fetchedAt={snapshot?.generatedAt||''} publishedSectors={snapshot} rankingStocks={stocks} historyLoading={loading} nasCashFlow onPick={onPick}/></><button className="td-card td-replay-entry" onClick={()=>setReplay(true)}>板塊資金輪動回放 ›</button>{replay&&<SectorRotationPlayback snapshot={snapshot||{generationId:'',date:'',generatedAt:'',quotes:[],sectors:[],calendar:[],masterCount:0,shardCount:0}} stocks={stocks} loading={loading} onPick={onPick} onClose={()=>setReplay(false)}/>} {error&&<details><summary>R2 讀取狀態</summary>{error}</details>}</section>;
}
