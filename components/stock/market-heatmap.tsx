"use client";
import {MarketDataStatus} from './market-data-status';
import {emptyIndustryMessage} from '@/lib/market-display-status';
import {useEffect,useMemo,useRef,useState,type MouseEvent} from 'react';
import {binaryTreemap,heatmapTileThreshold,heatmapLayout} from '@/lib/heatmap-layout';
import {prepareHeatmapUniverse,heatmapSelection,heatmapIndustryAvailability,heatmapIndustryFilters,heatmapPreferences,heatmapDateNotice,HEATMAP_PREFERENCES_KEY,type HeatmapLimit,type HeatmapMarket} from '@/lib/heatmap-universe';
import {drawHeatmap,heatmapHit,heatmapAmount as amount,heatmapTone as tone,heatmapChangeLabel} from '@/lib/heatmap-canvas';
import {INDUSTRY_FILTERS,matchesIndustry} from '@/lib/industry-classification';
import {tileCompanyLabel} from '@/lib/heatmap-labels';
import {classificationFor} from '@/lib/classification-snapshot';
export {binaryTreemap,heatmapTileThreshold,tone};
export const heatmapFilters=INDUSTRY_FILTERS.map(f=>({...f,matches:(s:any)=>matchesIndustry(classificationFor(s.symbol),f.id)}));

export function MarketHeatmap({snapshot,onPick,onRefresh,refreshing=false,anomalies=[]}:{snapshot:any;onPick:(id:string)=>void;onRefresh?:()=>void;refreshing?:boolean;anomalies?:any[]}){
 const host=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null);
 const [width,setWidth]=useState(360),[expanded,setExpanded]=useState(false),[filter,setFilter]=useState('all'),[market,setMarket]=useState<HeatmapMarket>('all'),[limit,setLimit]=useState<HeatmapLimit>(100),[loaded,setLoaded]=useState(false),[focus,setFocus]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null),[themeTick,setThemeTick]=useState(0),[listOpen,setListOpen]=useState(false),[listCount,setListCount]=useState(50),[query,setQuery]=useState('');
 useEffect(()=>{try{const p=heatmapPreferences(JSON.parse(localStorage.getItem(HEATMAP_PREFERENCES_KEY)||'null'));setLimit(p.limit);setMarket(p.market);}catch{}setLoaded(true);},[]);
 useEffect(()=>{if(loaded)try{localStorage.setItem(HEATMAP_PREFERENCES_KEY,JSON.stringify({limit,market}));}catch{}},[loaded,limit,market]);
 useEffect(()=>{if(!host.current)return;const observer=new ResizeObserver(([e])=>setWidth(e.contentRect.width));observer.observe(host.current);return()=>observer.disconnect();},[]);
 useEffect(()=>{const observer=new MutationObserver(()=>setThemeTick(v=>v+1));observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});return()=>observer.disconnect();},[]);
 const universe=useMemo(()=>prepareHeatmapUniverse(snapshot?.stocks||[]),[snapshot?.stocks]);
 const filters=useMemo(()=>heatmapIndustryFilters(universe),[universe]);
 const selection=useMemo(()=>heatmapSelection(universe,filter,market,limit,focus),[universe,filter,market,limit,focus]);
 const availability=useMemo(()=>heatmapIndustryAvailability(universe,filter,market),[universe,filter,market]);
 const dates=useMemo(()=>heatmapDateNotice(universe,market),[universe,market]);
 const height=width<=760?(expanded?1240:limit==='all'?1080:limit===200?980:limit===100?800:640):(expanded?1000:720);
 const layout=useMemo(()=>heatmapLayout(selection.stocks,width,height,width<=760,expanded),[selection.stocks,width,height,expanded]);
 const list=useMemo(()=>!listOpen?[]:selection.stocks.filter(s=>!query||s.name.includes(query)||s.symbol.includes(query)),[listOpen,selection.stocks,query]);
 useEffect(()=>{setSelected(null);setListCount(50);},[filter,market,limit,focus]);
 useEffect(()=>{
  const element=canvas.current;if(!element||!host.current)return;const ctx=element.getContext('2d');if(!ctx)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);element.width=Math.ceil(width*dpr);element.height=Math.ceil(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
  const style=getComputedStyle(host.current),get=(key:string,fallback:string)=>style.getPropertyValue(key).trim()||fallback;
  drawHeatmap(ctx,layout,{card:get('--mm-card','#142B46'),text:get('--mm-text','#F4F8FF'),line:get('--mm-border','#142B46'),accent:get('--mm-mint','#53E7BD'),unknown:document.documentElement.dataset.theme==='light'?'#64748b':'#35465c',softText:'#102f30',strongText:'#ffffff','down-5':'#087d56','down-3':'#18a66e','down-1':'#75cfa4',flat:document.documentElement.dataset.theme==='light'?'#8c98a5':'#566372','up-1':'#ea8b8f','up-3':'#e94f5d','up-5':'#c91532'},selected);
 },[layout,width,height,selected,themeTick]);
 function pickStock(id:string){setSelected(id);onPick(id);}
 function chooseFilter(id:string){setFilter(id);setFocus(null);setExpanded(false);}
 function hit(event:MouseEvent<HTMLCanvasElement>){const rect=event.currentTarget.getBoundingClientRect();return heatmapHit(layout,(event.clientX-rect.left)*width/rect.width,(event.clientY-rect.top)*height/rect.height);}
 return <section className="market-heatmap-card heatmap-v26">
  <div className="heatmap-title"><div><span>MARKET HEATMAP</span><h3>📊 成交值熱力圖</h3><p>{snapshot?.containsEstimatedTurnover?'方塊大小＝上市實際／上櫃含估算成交值｜顏色＝漲跌幅':'方塊大小＝實際成交值｜顏色＝漲跌幅'}</p></div><div><button className="heatmap-refresh" disabled={refreshing} onClick={()=>onRefresh?.()}>{refreshing?'讀取中…':'↻ 重新讀取快照'}</button></div></div>
  <div className="heatmap-controls"><div role="group" aria-label="顯示股票數量">{([50,100,200,'all'] as const).map(n=><button key={n} aria-pressed={limit===n} onClick={()=>setLimit(n)}>{n==='all'?'全部':n}</button>)}</div><div role="group" aria-label="交易市場">{([['all','上市＋上櫃'],['TWSE','上市'],['TPEx','上櫃']] as const).map(([id,label])=><button key={id} aria-pressed={market===id} onClick={()=>{setMarket(id);setFocus(null);}}>{label}</button>)}</div></div>
  <MarketDataStatus snapshot={snapshot} dates={dates}/>
  {market!=='TWSE'&&!!snapshot?.supplementalOtcQuotes&&<details className="heatmap-stock-list" open={market==='TPEx'}><summary>上櫃報價 {snapshot.supplementalOtcQuotes.quoteCount}／{snapshot.supplementalOtcQuotes.requested} 檔 · 成交值另驗證</summary><p>{snapshot.supplementalOtcQuotes.reason}</p><ul>{snapshot.supplementalOtcQuotes.quotes.map((q:{id:string;name:string;price:number;tradeDate:string})=><li key={q.id}><button onClick={()=>pickStock(q.id)}><strong>{q.name} {q.id}</strong><span>{q.price.toLocaleString()} 元 · {q.tradeDate}</span></button></li>)}</ul>{snapshot.supplementalOtcQuotes.errors.length>0&&<p>部分來源暫不可用，已保留有效資料。</p>}</details>}
  <div className="heatmap-filters" role="group" aria-label="產業快速篩選">{filters.filter(f=>['all','fine:散熱／熱管理','fine:PCB','fine:CCL','theme:AI 伺服器','theme:矽光子'].includes(f.id)).map(f=><button key={f.id} aria-pressed={filter===f.id} onClick={()=>chooseFilter(f.id)}>{f.label}</button>)}</div>
  <details className="heatmap-more-filters"><summary>官方產業／細產業／題材篩選</summary><label className="taxonomy-filter-label">選擇分類<select aria-label="熱力圖產業篩選" value={filter} onChange={e=>chooseFilter(e.target.value)}>{['all','official','fine','theme'].map(level=><optgroup key={level} label={level==='all'?'市場':level==='official'?'官方產業':level==='fine'?'核心／次要業務':'已驗證題材'}>{filters.filter(f=>f.id==='all'?level==='all':f.id.startsWith(level+':')).map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>)}</select></label></details>
  {availability?.message&&selection.stocks.length>0&&<details className="heatmap-pool-note"><summary>分類資料狀態</summary><p>{availability.message}</p></details>}
  <div className="heatmap-scope" aria-live="polite"><b>顯示 {selection.stocks.length}／{selection.eligibleCount} 檔</b><span>可信母體 {universe.length} 檔 · 納入{snapshot?.containsEstimatedTurnover?'實際／估算':''}成交值 {amount(selection.turnover)}</span>{focus&&<button onClick={()=>setFocus(null)}>← 取消 {focus} 聚焦</button>}</div>
  {filter.startsWith('theme:')&&<p className="heatmap-pool-note">此題材觀察池的公司也可能具有其他題材；每家公司成交值只計一次。</p>}
  <div ref={host} className="heatmap-canvas" style={{height:selection.stocks.length?height:80}}><canvas ref={canvas} style={{width:'100%',height:selection.stocks.length?height:80}} role="img" aria-label={`成交值熱力圖，${selection.stocks.length} 檔。點選方塊直接顯示完整個股分析，也可使用股票清單。`} onClick={event=>{const stock=hit(event);if(stock)pickStock(stock.symbol);}} onMouseMove={event=>{const stock=hit(event);event.currentTarget.title=stock?`${stock.name} ${stock.symbol}｜${stock.turnoverEstimated?'估算 ':''}${amount(stock.turnoverValue)}｜${heatmapChangeLabel(stock.changePercent)}｜${stock.tradeDate||stock.dataDate}`:'';}}/>{!selection.stocks.length&&<p className="heatmap-canvas-empty">{availability?.message||emptyIndustryMessage(selection.eligibleCount,universe.length,false)}</p>}</div>
  <details className="heatmap-sector-roster"><summary>產業群組（{layout.groups.length}）· 點選聚焦完整產業</summary><div>{layout.groups.map(g=><button key={g.item.name} onClick={()=>{setFocus(g.item.name);setExpanded(false);}}><strong>{g.item.name}</strong><span>{g.item.stocks.length} 檔 · {amount(g.item.total)}</span></button>)}</div></details>
  <details className="heatmap-stock-list" onToggle={e=>setListOpen(e.currentTarget.open)}><summary>股票清單與完整名稱（{selection.stocks.length} 檔）</summary>{listOpen&&<><label>查詢已顯示股票<input aria-label="熱力圖股票搜尋" value={query} onChange={e=>{setQuery(e.target.value);setListCount(50);}} placeholder="公司名稱或股票代號"/></label><ul>{list.slice(0,listCount).map(s=><li key={s.symbol}><button onClick={()=>pickStock(s.symbol)}><strong>{tileCompanyLabel(s.name,s.symbol)}</strong><span>{s.symbol} · {s.turnoverEstimated?'估算 ':''}{amount(s.turnoverValue)} · {s.tradeDate||s.dataDate}</span></button><button aria-label={`分析 ${tileCompanyLabel(s.name,s.symbol)} ${s.symbol}`} onClick={()=>pickStock(s.symbol)}>分析 →</button></li>)}</ul>{list.length>listCount&&<button onClick={()=>setListCount(n=>n+50)}>載入更多（已列 {Math.min(listCount,list.length)}／{list.length} 檔）</button>}</>}</details>
  <div className="heatmap-footer">{universe.some(s=>s.changePercent===null)&&<span>深灰：前收未驗證（非 0%）</span>}<div className="heatmap-legend">{[['down-5','-5%'],['down-3','-3%'],['down-1','<0%'],['flat','0%'],['up-1','>0%'],['up-3','+3%'],['up-5','+5%']].map(([color,label])=><span key={color}><i className={color}/>{label}</span>)}</div><button onClick={()=>setExpanded(v=>!v)}>{expanded?'收合繪圖高度':'展開繪圖高度'} →</button></div>
 </section>;
}
