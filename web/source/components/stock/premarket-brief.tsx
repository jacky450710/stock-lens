'use client';
import {withRequestTimeout} from '@/lib/request-timeout';
import {useEffect,useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,ArrowRight,RefreshCw} from 'lucide-react';
import {buildPremarketReport,finite,pmNumber,pmSigned} from '@/lib/premarket-report';
import type {ChipsReport} from '@/lib/index-tape';
import type {ForeignReading} from '@/lib/today-market-summary';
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

function PremarketKpi({name,quote,night=false,pending=false}:{
 name:string;quote?:Partial<Quote>&{quoteDate?:string;quoteMode?:string};night?:boolean;pending?:boolean;
}){
 const date=shortDate(quote?.quoteDate||quote?.date);
 const available=finite(quote?.close);
 const change=quote?.change;
 const changePercent=quote?.changePercent;
 const direction=tone(finite(change)?change:changePercent)||'pm-flat';
 const status=!available?'待更新':pending?'待更新':quote?.retained?'沿用':
  night?(quote?.quoteMode==='latest'?'最新':'收盤'):quote?.mode==='latest'?'最新':'';
 return <div className="pm-kpi">
  <div className="pm-kpi-heading"><span>{name}</span>{date&&<time>{date}</time>}</div>
  <strong>{price(quote?.close,night?0:2)}</strong>
  <div className="pm-kpi-bottom">
   <div className={'pm-kpi-move '+direction}>
    {finite(change)&&<span className="pm-kpi-change">{night?signedPoints(change)+'點':delta(change)}</span>}
    <span className="pm-percent">{delta(changePercent,'%')}</span>
   </div>
   {status&&<span>{status}</span>}
  </div>
 </div>;
}

function PremarketKpis({view}:{view:ReportView}){
 return <>
  <div className="pm-kpi-grid">
   {view.markets.slice(0,5).map((q:Quote)=><PremarketKpi key={q.symbol} name={q.name} quote={q}/>)}
   <PremarketKpi name="台指期夜盤" quote={view.night} night pending={view.nightPending}/>
  </div>
  <p className="pm-concise">{view.conclusion.rhythm}</p>
  <div className="pm-cutoff">截至 {stamp(view.dataCutoff)}（台北）· 來源可能延遲</div>
 </>;
}

type Context={chips?:ChipsReport;foreign?:ForeignReading|null};
type Night={
 contractMonth:string;date:string;quoteDate?:string;quoteMode?:string;retained?:boolean;
 open?:number;high?:number;low?:number;close?:number;change?:number;changePercent?:number;
 reference?:number;dayDate?:string;dayClose?:number;dayHigh?:number;dayLow?:number;daySettlement?:number;
};
const positive=(n:unknown):n is number=>finite(n)&&n>0;
const points=(v:unknown)=>positive(v)?price(v,0):'—';
const signedPoints=(v:unknown)=>finite(v)?(v>0?'+':'')+price(v,Number.isInteger(v)?0:2):'—';
const range=(low:unknown,high:unknown)=>positive(low)&&positive(high)&&high>=low?points(low)+'–'+points(high):'—';

function MarketTable({title,markets}:{title:string;markets:Quote[]}){
 const live=markets.some(q=>q.mode==='latest');
 return <table className="pm-markets">
  <caption>{title}</caption>
  <thead><tr><th>名稱 / 代號</th><th>{live?'最新價':'收盤'}</th><th>漲跌點數</th><th>漲跌幅</th></tr></thead>
  <tbody>{markets.map(q=>
   <tr key={q.symbol}>
    <th scope="row">{q.symbol==='^IXIC'?'Nasdaq':q.name}
     <small>{q.symbol}{q.retained?' · 沿用':q.mode==='latest'?' · 盤中':''}</small>
    </th>
    <td>{price(q.close)}</td>
    <td className={tone(q.change)}>{delta(q.change)}</td>
    <td className={tone(q.changePercent)}>{delta(q.changePercent,'%')}</td>
   </tr>)}</tbody>
 </table>;
}

function NightSession({night:n,pending}:{night?:Night|null;pending:boolean}){
 const live=n?.quoteMode==='latest';
 const day=n?.dayClose,close=n?.close;
 const diff=positive(day)&&positive(close)?close-day:null;
 const high=n?.high,low=n?.low;
 const settlement=n?.daySettlement;
 return <section className="pm-panel">
  <h2>2 | 台指期夜盤與開盤預測</h2>
  <table className="pm-ohlc" aria-label="台指期夜盤行情">
   <thead><tr><th>合約 / 時段</th><th>開</th><th>高</th><th>低</th><th>{live?'最新':'收'}</th><th>官方漲跌</th></tr></thead>
   <tbody><tr>
    <th scope="row">{n?'TX '+n.contractMonth:'台指期'}<small>{shortDate(n?.quoteDate||n?.date)} 夜盤</small></th>
    {[n?.open,high,low,close].map((v,i)=><td key={i}>{positive(v)?String(v):'—'}</td>)}
    <td className={tone(n?.changePercent??n?.change)}>{signedPoints(n?.change)}<b>{delta(n?.changePercent,'%')}</b></td>
   </tr></tbody>
  </table>
  <dl className="pm-points">
   <div><dt>官方版</dt><dd>夜盤{live?'最新':'收盤'} {points(close)}，前盤結算 {points(settlement)}
    {!positive(settlement)&&positive(n?.reference)&&<small>官方參考價 {points(n.reference)}，結算價未提供</small>}
   </dd></div>
   <div><dt>另計</dt><dd>日盤 {points(day)} → 夜盤 {points(close)}
    {finite(diff)&&positive(day)&&<span className={tone(diff)}>（{signedPoints(diff)} / {delta(diff/day*100,'%')}）</span>}
   </dd></div>
   <div><dt>期貨波動區間</dt><dd><span>夜 {range(low,high)}</span> / <span>日 {range(n?.dayLow,n?.dayHigh)}</span></dd></div>
   <div><dt>防守 / 壓力</dt><dd>短線支撐 {points(low)} / 壓力 {points(high)}</dd></div>
  </dl>
  <p className="pm-source">來源：期交所{n?.dayDate&&'・日盤 '+shortDate(n.dayDate)}{n?.date&&'・夜盤交易日 '+shortDate(n.date)}{pending?'・待更新，僅供回顧':n?.retained?'・沿用上次報價':''}</p>
 </section>;
}

function IndicatorTable({view,chips,foreign}:{view:ReportView}&Context){
 const {values,targetTradeDate,futuresTradeDate}=chips??{};
 const spot=view.observations?.foreignSpot;
 const latest=[foreign,{amount:values?.foreign,date:targetTradeDate},spot]
  .filter(v=>typeof v?.date==='string'&&v.date&&finite(v.amount)).sort((a,b)=>b.date.localeCompare(a.date))[0];
 const amount=(n:unknown)=>finite(n)?delta(n/1e8,' 億'):'—';
 const fx=view.macro.find((q:Quote)=>q.symbol==='TWD=X');
 const yield10=view.macro.find((q:Quote)=>q.symbol==='^TNX');
 const rows=[
  {label:'外資現貨',value:amount(latest?.amount),net:latest?.amount,date:latest?.date,base:'上市'},
  {label:'投信現貨',value:amount(values?.trust),net:values?.trust,date:targetTradeDate,base:'上市'},
  {label:'三大法人合計',value:amount(values?.total),net:values?.total,date:targetTradeDate,base:'上市'},
  {label:'USD/TWD',value:price(fx?.close,3),date:fx?.date,base:'台幣'},
  {label:'美債 10 年殖利率',value:finite(yield10?.close)?price(yield10.close,3)+'%':'—',date:yield10?.date,base:'美國'},
 ];
 const openInterest=values?.foreignTx;
 const position=view.observations?.foreignFutures;
 const net=finite(openInterest)?openInterest:position?.value;
 if(finite(net))rows.push({label:'外資台指淨未平倉',value:signedPoints(net)+' 口',net,
  date:finite(openInterest)?(futuresTradeDate===undefined?targetTradeDate:futuresTradeDate):position.date,base:'期交所'});
 return <>
  <table className="pm-indicators">
   <thead><tr><th>指標</th><th>最新值</th><th>基準 / 日期</th></tr></thead>
   <tbody>{rows.map(row=><tr key={row.label}>
    <th scope="row">{row.label}</th><td className={tone(row.net)}>{row.value}</td>
    <td>{row.base} {row.value==='—'?'—':shortDate(row.date)||'—'}</td>
   </tr>)}</tbody>
  </table>
  <p className="pm-source">現貨為上市買賣超{latest?.scope==='外資（含外資自營商）'?'，外資含外資自營商':''}。匯率、殖利率取自 Yahoo Finance。</p>
 </>;
}

export function PremarketOutlook({view,chips,foreign}:{view:ReportView}&Context){
 const markets:Quote[]=view.markets;
 const n:Night|null=view.night;
 const pct=(symbol:string)=>markets.find(q=>q.symbol===symbol)?.changePercent;
 const sox=pct('^SOX'),tsm=pct('TSM'),nvda=pct('NVDA'),nasdaq=pct('^IXIC');
 const us=markets.slice(0,3).map(q=>q.changePercent).filter(finite);
 const breadth=us.length===3?us.filter(v=>v>0).length+'漲'+us.filter(v=>v<0).length+'跌':'資料未齊';
 const usDate=shortDate(view.usTradeDate);
 const nightDate=shortDate(n?.quoteDate||n?.date);
 const live=n?.quoteMode==='latest';
 const focus=[
  {title:'半導體與台積電',date:usDate,source:'Yahoo Finance',text:
   finite(sox)&&finite(tsm)?'費半 '+delta(sox,'%')+'，台積電 ADR '+delta(tsm,'%')+'。開盤看晶圓代工與封測能否同步。':'報價未齊，開盤留意晶圓代工與封測走勢。'},
  {title:'AI 與大型科技股',date:usDate,source:'Yahoo Finance',text:
   finite(nvda)&&finite(nasdaq)?'輝達 '+delta(nvda,'%')+'，Nasdaq '+delta(nasdaq,'%')+'。留意伺服器供應鏈量能。':'科技股報價未齊，先觀察伺服器供應鏈量能。'},
  {title:'夜盤與現貨',date:nightDate,source:'期交所',text:view.nightPending?'前次夜盤僅供回顧，先觀察現貨開盤方向。':view.conclusion.rhythm},
 ];
 return <>
  <section className={'pm-panel pm-signal '+tone(view.conclusion.direction)}>
   <h2>今日訊號：{view.conclusion.signal}</h2>
   <p>美股 {breadth} · 費半 <b className={tone(sox)}>{delta(sox,'%')}</b> · 台積電 ADR <b className={tone(tsm)}>{delta(tsm,'%')}</b></p>
   {!positive(n?.close)?<p>台指期夜盤報價尚未取得</p>:<>
   <p>台指期夜盤{live?'最新':'收盤'} <b>{points(n?.close)}</b> <b className={tone(n?.change)}>{signedPoints(n?.change)} 點（{delta(n?.changePercent,'%')}）</b></p>
   <p>夜盤區間 <b>{range(n?.low,n?.high)}</b> 點{view.nightPending?'・僅供回顧':'・開盤方向為推估'}</p>
   </>}
  </section>
  <section className="pm-panel">
   <h2>1 | 國際股市與 ADR 表現</h2>
   <MarketTable title="美股四大指數" markets={markets.slice(0,4)}/>
   <MarketTable title="台股連動 ADR 與關鍵科技股" markets={markets.slice(4)}/>
   <p className="pm-source">來源：Yahoo Finance・{markets.some(q=>q.mode==='latest')?'最新':'收盤'} {usDate||'待更新'}</p>
  </section>
  <NightSession night={n} pending={view.nightPending}/>
  <section className="pm-panel"><h2>3 | 今日三大盤前焦點</h2>
   <ol className="pm-focus">{focus.map(f=><li key={f.title}>
    <strong>{f.title}{f.date&&'（'+f.date+'）'}</strong>
    <p>{f.text}</p><small>來源：{f.source}</small>
   </li>)}</ol>
  </section>
  <section className="pm-panel"><h2>4 | 重點觀測族群與指標</h2>
   <ul className="pm-sectors">
    <li><strong>AI 伺服器 / 散熱：</strong>觀察輝達走勢是否帶動台廠成交量。</li>
    <li><strong>半導體 / 先進製程：</strong>比較晶圓代工、封測與費半的強弱。</li>
   </ul>
   <IndicatorTable view={view} chips={chips} foreign={foreign}/>
  </section>
 </>;
}

export function PremarketBrief({report,onChange,onReading,chips,foreign}:Context&{report:any;onChange:(value:any)=>void;onReading?:(busy:boolean)=>void}){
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
     <PremarketOutlook view={view} chips={chips} foreign={foreign}/>
    </div>
   </div>,document.body)}
 </>;
}
