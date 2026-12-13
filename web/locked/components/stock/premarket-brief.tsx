'use client';
import {withRequestTimeout} from '@/lib/request-timeout';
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

type Quote={
 symbol:string;name:string;close?:number|null;change?:number|null;changePercent?:number|null;
 date?:string;quoteTime?:string;retained?:boolean;mode?:string;unavailable?:boolean;source?:string;
};
type ReportView=ReturnType<typeof buildPremarketReport>;

function shortDate(date?:string){
 const match=typeof date==='string'&&date.match(/^\d{4}-(\d{2})-(\d{2})/);
 return match?match[1]+'/'+match[2]:'';
}
const price=(n:unknown,digits=2)=>finite(n)?pmNumber(n,digits):'—';
const delta=(n:unknown,suffix='')=>finite(n)?pmSigned(n,suffix):'—';
function Percent({value}:{value:unknown}){
 return <span className={'pm-percent '+tone(value)}>{delta(value,'%')}</span>;
}

function Kpi({name,quote,night=false,pending=false}:{
 name:string;quote?:Partial<Quote>&{quoteDate?:string;quoteMode?:string};night?:boolean;pending?:boolean;
}){
 const date=shortDate(quote?.quoteDate||quote?.date);
 const available=finite(quote?.close);
 const status=!available?'待更新':pending?'待更新':quote?.retained?'沿用':
  night?(quote?.quoteMode==='latest'?'最新':'收盤'):quote?.mode==='latest'?'最新':'';
 return <div className="pm-kpi">
  <div className="pm-kpi-heading"><span>{name}</span>{date&&<time>{date}</time>}</div>
  <strong>{price(quote?.close,night?0:2)}</strong>
  <div className="pm-kpi-bottom">
   <Percent value={quote?.changePercent}/>
   {status&&<span>{status}</span>}
  </div>
 </div>;
}

function PremarketKpis({view}:{view:ReportView}){
 return <>
  <div className="pm-kpi-grid">
   {view.markets.slice(0,5).map((q:Quote)=><Kpi key={q.symbol} name={q.name} quote={q}/>)}
   <Kpi name="台指期夜盤" quote={view.night} night pending={view.nightPending}/>
  </div>
  <p className="pm-concise">{view.conclusion.rhythm}</p>
  <div className="pm-cutoff">截至 {stamp(view.dataCutoff)}（台北）· 來源可能延遲</div>
 </>;
}

function MarketTable({markets}:{markets:Quote[]}){
 return <div className="pm-table-scroll"><table className="pm-markets">
  <thead><tr><th>名稱 / 代號</th><th>收盤／最新價</th><th>漲跌點</th><th>漲跌幅</th><th>資料日</th></tr></thead>
  <tbody>{markets.map(q=>{
   const status=!finite(q.close)?'待更新':q.retained?'沿用':q.mode==='latest'?'最新':'收盤';
   return <tr key={q.symbol}>
    <th scope="row">{q.name}<small><span>{q.symbol}</span><span className="pm-mobile"> · {status} {shortDate(q.date)}</span></small></th>
    <td className="pm-last">{price(q.close)}<small className="pm-wide">{status}</small>
     <span className={'pm-mobile '+tone(q.change)}>{delta(q.change)}</span>
    </td>
    <td className={'pm-wide '+tone(q.change)}>{delta(q.change)}</td>
    <td className="pm-return"><Percent value={q.changePercent}/></td>
    <td className="pm-wide">{q.date||'尚未取得'}<small>{q.unavailable?'該交易日收盤待更新':q.quoteTime?stamp(q.quoteTime):q.source||'等待可核對來源'}</small></td>
   </tr>;
  })}</tbody>
 </table></div>;
}

export function PremarketOutlook({view}:{view:ReportView}){
 const {night,nightPending}=view;
 const drivers=['^SOX','TSM','NVDA'].map(symbol=>view.markets.find((q:Quote)=>q.symbol===symbol));
 return <>
  <section className="pm-panel pm-conclusion">
   <h2>今日結論</h2>
   {finite(night?.close)?<>
    <div className="pm-night-label">
     台指期夜盤{night.quoteMode==='latest'?'最新':'收盤'} · {shortDate(night.quoteDate||night.date)}{nightPending?' · 待更新':''}
    </div>
    <div className={'pm-night-price '+tone(night.changePercent??night.change)}>
     <strong>{price(night.close,0)}</strong>
     <span>{delta(night.change,' 點')}</span>
     <Percent value={night.changePercent}/>
    </div>
   </>:<div className="pm-night-label">台指期夜盤報價尚未取得</div>}
   <p>{view.conclusion.rhythm}</p>
   <div className="pm-drivers">{drivers.map(q=>q&&
    <span key={q.symbol} className={tone(q.changePercent)}>{q.name} <b>{delta(q.changePercent,'%')}</b></span>
   )}</div>
  </section>
  <section className="pm-panel"><h2>1. 國際股市與 ADR 表現</h2>
   <MarketTable markets={view.markets}/>
  </section>
  <section className="pm-panel"><h2>2. 台指期夜盤與開盤預測</h2>
   <div className="pm-table-scroll"><table className="pm-observations">
    <thead><tr><th>項目</th><th>價格 / 變化</th><th>比較基準</th></tr></thead>
    <tbody>{view.nightTable.map((row:{item:string;value:string;comparison:string})=>
     <tr key={row.item}><th scope="row">{row.item}</th><td>{row.value}</td><td>{row.comparison}</td></tr>)}</tbody>
   </table></div>
   <dl className="pm-levels">{view.nightLevels.map((row:{label:string;value:string})=>
    <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
  </section>
  <section className="pm-panel"><h2>3. 今日 3 大盤前焦點</h2>
   <ol className="pm-focus">{view.focus.map((item:{title:string;fact:string;impact:string})=>
    <li key={item.title}><h3>{item.title}</h3><p>{item.fact}</p><p><b>可能影響</b>　{item.impact}</p></li>)}</ol>
  </section>
  <section className="pm-panel"><h2>4. 重點觀測族群與指標</h2>
   <div className="pm-table-scroll"><table className="pm-observations">
    <thead><tr><th>指標 / 族群</th><th>數值 / 狀態</th><th>觀察重點</th></tr></thead>
    <tbody>{view.watch.map((row:{indicator:string;value:string;observation:string})=>
     <tr key={row.indicator}><th scope="row">{row.indicator}</th><td>{row.value}</td><td>{row.observation}</td></tr>)}</tbody>
   </table></div>
  </section>
  <p className="pm-footnote">各市場的交易日可能不同。夜盤日報與即時報價有時間差，請留意各項資料日期。</p>
 </>;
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
 const refreshButton=<button type="button" className="pm-refresh" aria-busy={busy} aria-label={busy?'更新中':'重新整理'} onClick={e=>{e.stopPropagation();void refresh();}} disabled={busy}><RefreshCw size={14} className={busy?'spin':''}/>{busy?'更新中':'重新整理'}</button>;
 return <>
  <section className="td-notes td-premarket pm-preview" onClick={()=>setOpen(true)}>
   <header><h3>盤前重點</h3>{refreshButton}</header>
   {report?<PremarketKpis view={view}/>:<p className="pm-concise">暫無盤前摘要，可按重新整理取得最新報價。</p>}
   {message&&<p className="pm-status" role="status">{message}</p>}
   <button type="button" className="pm-open" aria-haspopup="dialog">完整市場重點與開盤展望 <ArrowRight size={15}/></button>
  </section>
  {open&&typeof document!=='undefined'&&createPortal(
   <div className="pm-detail" role="dialog" aria-modal="true" aria-label="市場重點與開盤展望">
    <div className="pm-detail-inner">
     <header className="pm-detail-header">
      <button type="button" onClick={()=>setOpen(false)} aria-label="返回今日" autoFocus><ArrowLeft size={19}/></button>
      <h1>市場重點與開盤展望</h1>
      {refreshButton}
      <small>資料截止時間 {stamp(view.dataCutoff)}（台北）</small>
     </header>
     {message&&<p className="pm-status" role="status">{message}</p>}
     <PremarketOutlook view={view}/>
    </div>
   </div>,document.body)}
 </>;
}
