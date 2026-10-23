
'use client';
import {chartTimeLabel} from '@/lib/intraday-candles';
export function IntradayChartStatus({snapshot,busy,error,onRetry,interval=60}:{snapshot:any;interval?:15|60;busy:boolean;error:string;onRetry:()=>void}){
 const bars=snapshot?.bars||[],last=bars.at(-1),first=bars[0];
 const short=(value:string)=>chartTimeLabel(value),full=(value:string)=>new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false});
 return <div className="intraday-compact-status" style={{margin:'4px 14px 0'}}>
  <div style={{display:'flex',gap:8,alignItems:'start'}}><details style={{flex:1,minWidth:0}}><summary style={{minHeight:44,display:'flex',alignItems:'center',gap:6,cursor:'pointer',fontSize:14,lineHeight:1.5,color:'var(--mm-secondary)'}}><span>{last?`${interval}分K｜${short(last.date||last.startTime)}｜${bars.length}根`:busy?`${interval}分K｜讀取中`:`${interval}分K｜暫無資料`}</span><small style={{whiteSpace:'nowrap',fontSize:12}}>詳情⌄</small></summary>
  <div style={{fontSize:14,lineHeight:1.55,color:'var(--mm-secondary)',overflowWrap:'anywhere'}}><p>來源：{snapshot?.source||'尚未取得可信資料'}</p><p>資料區間：{first?full(first.date||first.startTime):'—'} ～ {last?full(last.endTime||last.date):'—'}</p><p>Asia/Taipei · 正常交易時段 · 已完成與盤中暫估狀態依原始資料標記。</p>{snapshot?.fetchedAt&&<p>讀取時間：{full(snapshot.fetchedAt)}</p>}{bars.length>0&&bars.length<60&&<p>不足60根，MA60／長週期分析資料不足。</p>}{error&&<p>來源狀態：{error}</p>}</div></details>
  <button aria-label={`重新讀取${interval}分資料`} disabled={busy} onClick={onRetry} style={{minHeight:44,minWidth:44,padding:'8px 10px',fontSize:14,background:'var(--mm-card)',color:'var(--mm-text)',border:'1px solid var(--mm-border)',borderRadius:10}}>更新</button></div>
  {(busy||error||snapshot?.stale||snapshot?.bars?.some((b:any)=>b.provisional||b.completeness==='partial'))&&<p role="status" style={{fontSize:14,lineHeight:1.5,margin:'2px 0 6px',color:'var(--mm-secondary)'}}>{error?'來源暫不可用，詳情可查看原因。':busy?'更新中，先保留最近可信資料。':snapshot?.stale?'最近有效資料，尚未更新。':'含暫估或部分K棒，完整狀態見選取提示。'}</p>}
 </div>;
}
