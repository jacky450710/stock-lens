'use client';
import {withRequestTimeout} from '@/lib/request-timeout';
import {nightLabel} from '@/lib/premarket-report';
import {useEffect,useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,ArrowRight,RefreshCw} from 'lucide-react';
import {buildPremarketReport,finite,pmNumber,pmSigned} from '@/lib/premarket-report';
import './premarket-brief.css';
const stamp=(value:any)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):value||'尚未取得';
const tone=(value:any)=>finite(value)?value>0?'pm-up':value<0?'pm-down':'':'';
let lastRefresh=0;
let latestReport:any=null;
let refreshTask:Promise<any>|null=null;
function refreshPremarketCard(manual=false){
 if(refreshTask)return refreshTask;
 if(!manual&&Date.now()-lastRefresh<60_000)return Promise.resolve(latestReport);
 lastRefresh=Date.now();
 refreshTask=withRequestTimeout(25000,signal=>fetch('/api/today-dashboard?screen=premarket-live&refresh=1',{cache:'no-store',signal})
  .then(async response=>{
   const value=await response.json();
   if(!response.ok||!value?.report)throw Error('最新來源暫不可用');
   latestReport=value.report;
   return latestReport;
  })).finally(()=>{refreshTask=null;});
 return refreshTask;
}
export function PremarketBrief({report,onChange,onReading}:{report:any;onChange:(value:any)=>void;onReading?:(busy:boolean)=>void}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const view=useMemo(()=>buildPremarketReport(report||{}),[report]);
 useEffect(()=>{if(!open)return;const old=document.body.style.overflow;document.body.style.overflow='hidden';const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};document.addEventListener('keydown',escape);return()=>{document.body.style.overflow=old;document.removeEventListener('keydown',escape);};},[open]);
 useEffect(()=>{
  let active=true;
  onReading?.(true);
  void refreshPremarketCard().then(value=>{if(active&&value)onChange(value);}).catch(()=>{}).finally(()=>{if(active)onReading?.(false);});
  return()=>{active=false;};
 },[onChange,onReading]);
 async function refresh(){
  if(busy)return;
  setBusy(true);onReading?.(true);setMessage('');
  try{
   const report=await refreshPremarketCard(true);
   onChange(report);
   setMessage(report.refreshErrors?.length?'部分來源暫不可得，沿用有日期的既有資料。':'已取得最新可用報價。');
  }catch{setMessage('刷新未完成，保留目前資料，可稍後再試。');}
  finally{setBusy(false);onReading?.(false);}
 }
 const refreshButton=<button type="button" className="pm-refresh" onClick={e=>{e.stopPropagation();void refresh();}} disabled={busy}><RefreshCw size={14} className={busy?'spin':''}/>{busy?'更新中':'重新整理'}</button>;
 return <><section className="td-notes td-premarket pm-preview" role="button" tabIndex={0} aria-label="開啟市場重點與開盤展望" onClick={()=>setOpen(true)} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setOpen(true);}}}>
  <header><h3>盤前重點 <small>{report?report.tradeDate+' · '+(report.mode==='latest-available'?'最新可得':'NAS收盤摘要'):'每日07:00 NAS更新'}</small></h3>{refreshButton}</header>
  {report?<><div className="td-premarket-quotes">{view.markets.slice(0,5).map((q:any)=><div key={q.symbol}><span>{q.name}</span><span className="pm-quote-value"><b>{pmNumber(q.close)}</b><b className={tone(q.changePercent)}>{pmSigned(q.changePercent,'%')}</b></span><small>{q.date}{q.retained?' · 沿用':''}</small></div>)}{view.night&&<div><span className="whitespace-nowrap" title={view.night.quoteMode==='latest'?'夜盤最新成交':'夜盤收盤'}>台指期夜盤</span><span className="pm-quote-value"><b>{pmNumber(view.night.close,0)}</b><b className={tone(view.night.changePercent)}>{pmSigned(view.night.changePercent,'%')}</b></span><small>{nightLabel(view.night)}{view.nightPending?' · 最新盤後待更新':''}</small></div>}</div><p className="pm-concise">{view.conclusion.rhythm}</p><small>截至 {stamp(report.generatedAt)} · 來源可能延遲</small></>:<p className="pm-concise">尚無NAS盤前摘要，可按重新整理取得最新可用報價。</p>}
  {message&&<p className="pm-status" role="status">{message}</p>}<span className="pm-open">完整市場重點與開盤展望 <ArrowRight size={13}/></span>
 </section>
 {open&&typeof document!=='undefined'&&createPortal(<div className="pm-detail" role="dialog" aria-modal="true" aria-label="市場重點與開盤展望"><div className="pm-detail-inner"><header className="pm-detail-header"><button type="button" onClick={()=>setOpen(false)} aria-label="返回今日" autoFocus><ArrowLeft size={19}/></button><div><h1>市場重點與開盤展望</h1><small>資料截止時間 {stamp(view.dataCutoff)}（台北）</small></div>{refreshButton}</header>
  {message&&<p className="pm-status" role="status">{message}</p>}
  <section className="pm-panel pm-conclusion"><h2>今日結論</h2><strong>{view.conclusion.summary}</strong><p>{view.conclusion.rhythm}</p><ul>{view.conclusion.drivers.map((text:string)=><li key={text}>{text}</li>)}</ul><small>驅動線索依已取得價格資料整理；未接新聞時不推定事件原因。</small></section>
  <section className="pm-panel"><h2>1. 國際股市與 ADR 表現</h2><div className="pm-table-scroll"><table><thead><tr><th>名稱 / 代號</th><th>收盤／最新價</th><th>漲跌點</th><th>漲跌幅</th><th>資料日</th></tr></thead><tbody>{view.markets.map((q:any)=><tr key={q.symbol}><th>{q.name}<small>{q.symbol}</small></th><td>{pmNumber(q.close)}<small>{!finite(q.close)?'':q.retained?'沿用既有':q.mode==='latest'?'最新可得':'收盤'}</small></td><td className={tone(q.change)}>{pmSigned(q.change)}</td><td className={tone(q.changePercent)}>{pmSigned(q.changePercent,'%')}</td><td>{q.date||'尚未取得'}<small>{q.unavailable?'該交易日收盤待更新':q.quoteTime?stamp(q.quoteTime):q.source||'等待可核對來源'}</small></td></tr>)}</tbody></table></div></section>
  <section className="pm-panel"><h2>2. 台指期夜盤與開盤預測</h2><div className="pm-table-scroll"><table><thead><tr><th>項目</th><th>價格 / 變化</th><th>比較基準</th></tr></thead><tbody>{view.nightTable.map((row:any)=><tr key={row.item}><th>{row.item}</th><td>{row.value}</td><td>{row.comparison}</td></tr>)}</tbody></table></div><dl className="pm-levels">{view.nightLevels.map((row:any)=><div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl></section>
  <section className="pm-panel"><h2>3. 今日 3 大盤前焦點</h2><ol className="pm-focus">{view.focus.map((item:any)=><li key={item.title}><h3>{item.title}</h3><p>{item.fact}</p><p><b>可能影響：</b>{item.impact}</p></li>)}</ol></section>
  <section className="pm-panel"><h2>4. 重點觀測族群與指標</h2><div className="pm-table-scroll"><table><thead><tr><th>指標 / 族群</th><th>數值 / 狀態</th><th>觀察重點</th></tr></thead><tbody>{view.watch.map((row:any)=><tr key={row.indicator}><th>{row.indicator}</th><td>{row.value}</td><td>{row.observation}</td></tr>)}</tbody></table></div></section>
  <p className="pm-footnote">各項數據可能來自不同交易日；夜盤日報不等同即時報價。刷新在後端執行、不寫入R2或會員額度，30秒內重複操作會共用同次結果。</p>
 </div></div>,document.body)}</>;
}
