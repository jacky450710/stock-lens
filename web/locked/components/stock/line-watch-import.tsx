'use client';

import {useMemo,useState} from 'react';
import catalogue from '@/lib/stock-universe';
import {chineseStockName} from '@/lib/stock-display';
import {formatPrice} from '@/lib/price-format';
import {stocksInLineMessage,type LineStock} from '@/lib/line-stock-parser';
import {DECISION_SCORE_BATCH,useDecisionScores} from '@/lib/decision-score-client';
import {useMarketSession} from '@/lib/market-session';
import type {TodaySnapshot} from '@/lib/today-dashboard-model';
import {DecisionScoreBadge} from './decision-score-badge';
import {openTechnicalStock} from './stock-detail-tabs';
import './line-watch-import.css';

const maxInput=12000;

export function LineWatchImport({snapshot,watch,onToggleWatch,onPick}:{
 snapshot:TodaySnapshot|null;watch:string[];onToggleWatch:(symbol:string)=>void;onPick:(symbol:string)=>void;
}){
 const [text,setText]=useState('');
 const [parsed,setParsed]=useMarketSession<LineStock[]|null>('line-watch-results',null);
 const [inputUsed,setInputUsed]=useState('');
 const [open,setOpen]=useState(true);
 const generation=snapshot?.generationId||'';
 const [requested,setRequested]=useState({generation:'',limit:DECISION_SCORE_BATCH});
 const limit=requested.generation===generation?requested.limit:DECISION_SCORE_BATCH;
 const quotes=useMemo(()=>new Map((Array.isArray(snapshot?.quotes)?snapshot.quotes:[])
  .filter(quote=>typeof quote?.symbol==='string').map(quote=>[quote.symbol,quote])),[snapshot?.quotes]);
 const stockList=useMemo(()=>{
  const listed:LineStock[]=catalogue.stocks.map(stock=>({
   symbol:stock.id,name:chineseStockName(stock.id,stock.name),market:stock.market==='上市'?'TWSE':'TPEx',
  }));
  for(const quote of quotes.values())listed.push({symbol:quote.symbol,name:quote.name,market:quote.market});
  return listed;
 },[quotes]);
 const interpreted=useMemo(()=>inputUsed?stocksInLineMessage(inputUsed,stockList):
  Array.isArray(parsed)?parsed.filter(stock=>typeof stock?.symbol==='string'&&['TWSE','TPEx'].includes(stock.market)):[],[parsed,inputUsed,stockList]);
 const batches=interpreted.slice(0,limit).map(stock=>({...stock,quoteDate:quotes.get(stock.symbol)?.date,
  quotePrice:quotes.get(stock.symbol)?.close}));
 const readScore=useDecisionScores(open?batches.map(({market,symbol,quoteDate,quotePrice})=>({market,symbol,quoteDate,quotePrice})):[],
  generation,snapshot?.quoteDate||snapshot?.date||'');
 const rows=batches.map(row=>({...row,score:readScore(row)})).sort((a,b)=>(b.score?.value??-1)-(a.score?.value??-1));
 const pending=!!generation&&rows.some(row=>row.score===undefined);

 return <details className="line-watch-import" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>貼上 LINE 訊息抓股</summary>
  <form onSubmit={event=>{
   event.preventDefault();
   const input=text.trim();
   setInputUsed(input);setParsed(stocksInLineMessage(input,stockList));setRequested({generation,limit:DECISION_SCORE_BATCH});
  }}>
   <textarea aria-label="LINE 訊息" value={text} onChange={event=>setText(event.target.value)} maxLength={maxInput}
    rows={3} placeholder="貼上 LINE 訊息，例如 台積電（2330）、中鋼、股號 2002"/>
   <div className="line-watch-actions">
    <button type="submit" disabled={!text.trim()}>解析個股</button>
    <button type="button" onClick={()=>{setText('');setParsed(null);setInputUsed('');setRequested({generation,limit:DECISION_SCORE_BATCH});}}>清除</button>
   </div>
  </form>
  {parsed&&<p className="line-watch-status" role="status">{interpreted.length?
   `辨識 ${interpreted.length} 檔 · 評析分數依已載入結果排序`:'未辨識到上市或上櫃股號或簡稱。'}</p>}
  {rows.length>0&&<ul className="line-watch-results">
   {rows.map(row=>{
    const quote=quotes.get(row.symbol);
    const selected=Array.isArray(watch)&&watch.includes(row.symbol);
    const change=quote?.pct;
    const changeTone=change==null||!Number.isFinite(change)||change===0?'neutral':change>0?'up':'down';
    const price=formatPrice(quote?.close,row.symbol);
    return <li key={row.symbol}>
     <button type="button" className="line-watch-stock" onClick={()=>openTechnicalStock(row.symbol,rows.map(item=>item.symbol),'LINE 訊息抓股',onPick)}>
      <b>{chineseStockName(row.symbol,row.name)} <small>{row.symbol}</small></b><span>K 線與評析 ↗</span>
     </button>
     <div className="line-watch-quote"><b>{price}</b><span data-direction={changeTone}>
      {change==null||!Number.isFinite(change)?'—':`${change>0?'+':''}${change.toFixed(2)}%`}
     </span></div>
     <DecisionScoreBadge score={row.score?.value} date={row.score?.date}/>
     <button type="button" className="line-watch-star" aria-pressed={selected} onClick={()=>onToggleWatch(row.symbol)}>
      {selected?'已自選':'+自選'}
     </button>
    </li>;
   })}
  </ul>}
  {interpreted.length>limit&&<button className="line-watch-more" type="button" disabled={pending}
   onClick={()=>setRequested({generation,limit:limit+DECISION_SCORE_BATCH})}>載入下一批（{rows.length}/{interpreted.length}）</button>}
 </details>;
}
