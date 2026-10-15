"use client";
import {useEffect,useMemo,useRef,useState,type MouseEvent} from 'react';
import {primaryAnomalySignal} from '@/lib/institutional-anomaly';
import {binaryTreemap,heatmapTileThreshold,heatmapLayout} from '@/lib/heatmap-layout';
import {prepareHeatmapUniverse,heatmapSelection,heatmapIndustryFilters,heatmapPreferences,heatmapDateNotice,HEATMAP_PREFERENCES_KEY,type HeatmapLimit,type HeatmapMarket} from '@/lib/heatmap-universe';
import {drawHeatmap,heatmapHit,heatmapAmount as amount,heatmapTone as tone} from '@/lib/heatmap-canvas';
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
 const dates=useMemo(()=>heatmapDateNotice(universe,market),[universe,market]);
 const height=width<=760?(expanded?1240:limit==='all'?1080:limit===200?980:limit===100?800:640):(expanded?1000:720);
 const layout=useMemo(()=>heatmapLayout(selection.stocks,width,height,width<=760,expanded),[selection.stocks,width,height,expanded]);
 const picked=useMemo(()=>selection.stocks.find(s=>s.symbol===selected)||null,[selection.stocks,selected]);
 const signal=useMemo(()=>picked?primaryAnomalySignal(anomalies.find(r=>String(r.id)===picked.symbol)?.anomaly):null,[picked,anomalies]);
 const list=useMemo(()=>!listOpen?[]:selection.stocks.filter(s=>!query||s.name.includes(query)||s.symbol.includes(query)),[listOpen,selection.stocks,query]);
 useEffect(()=>{setSelected(null);setListCount(50);},[filter,market,limit,focus]);
 useEffect(()=>{
  const element=canvas.current;if(!element||!host.current)return;const ctx=element.getContext('2d');if(!ctx)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);element.width=Math.ceil(width*dpr);element.height=Math.ceil(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
  const style=getComputedStyle(host.current),get=(key:string,fallback:string)=>style.getPropertyValue(key).trim()||fallback;
  drawHeatmap(ctx,layout,{card:get('--mm-card','#142B46'),text:get('--mm-text','#F4F8FF'),line:get('--mm-border','#142B46'),accent:get('--mm-mint','#53E7BD'),softText:'#102f30',strongText:'#ffffff','down-5':'#087d56','down-3':'#18a66e','down-1':'#75cfa4',flat:document.documentElement.dataset.theme==='light'?'#8c98a5':'#566372','up-1':'#ea8b8f','up-3':'#e94f5d','up-5':'#c91532'},selected);
 },[layout,width,height,selected,themeTick]);
 function chooseFilter(id:string){setFilter(id);setFocus(null);setExpanded(false);}
 function hit(event:MouseEvent<HTMLCanvasElement>){const rect=event.currentTarget.getBoundingClientRect();return heatmapHit(layout,(event.clientX-rect.left)*width/rect.width,(event.clientY-rect.top)*height/rect.height);}
 return <section className="market-heatmap-card heatmap-v26">
  <div className="heatmap-title"><div><span>MARKET HEATMAP</span><h3>📊 成交值熱力圖</h3><p>方塊大小＝實際成交值｜顏色＝漲跌幅</p></div><div><button className="heatmap-refresh" disabled={refreshing} onClick={()=>onRefresh?.()}>{refreshing?'讀取中…':'↻ 重新讀取快照'}</button><b>{dates.label}</b><small>{snapshot.source}</small></div></div>
  <div className="heatmap-controls"><div role="group" aria-label="顯示股票數量">{([50,100,200,'all'] as const).map(n=><button key={n} aria-pressed={limit===n} onClick={()=>setLimit(n)}>{n==='all'?'全部':n}</button>)}</div><div role="group" aria-label="交易市場">{([['all','上市＋上櫃'],['TWSE','上市'],['TPEx','上櫃']] as const).map(([id,label])=><button key={id} aria-pressed={market===id} onClick={()=>{setMarket(id);setFocus(null);}}>{label}</button>)}</div></div>
  {dates.warning&&<p className="heatmap-date-warning" role="status">{dates.warning}</p>}
  {!dates.warning&&(market==='all'?['TWSE','TPEx']:[market]).some(m=>snapshot.marketCoverage?.[m]?.completeness&&snapshot.marketCoverage[m].completeness!=='complete')&&<p className="heatmap-date-warning">使用最近可信資料；僅納入具有可驗證成交值與漲跌幅的股票。</p>}
  {snapshot.upstreamUnavailable&&<p className="heatmap-date-warning">共用來源暫時無法連線，以下保留本站最近可信資料。</p>}
  {!snapshot.universeVersion&&<p className="heatmap-date-warning">先顯示最近可信快照；完整市場母體尚待確認。</p>}
  <div className="heatmap-filters" role="group" aria-label="產業快速篩選">{filters.filter(f=>['all','fine:散熱／熱管理','fine:PCB','fine:CCL','theme:AI 伺服器','theme:矽光子'].includes(f.id)).map(f=><button key={f.id} aria-pressed={filter===f.id} onClick={()=>chooseFilter(f.id)}>{f.label}</button>)}</div>
  <details className="heatmap-more-filters"><summary>官方產業／細產業／題材篩選</summary><label className="taxonomy-filter-label">選擇分類<select aria-label="熱力圖產業篩選" value={filter} onChange={e=>chooseFilter(e.target.value)}>{['all','official','fine','theme'].map(level=><optgroup key={level} label={level==='all'?'市場':level==='official'?'官方產業':level==='fine'?'核心／次要業務':'已驗證題材'}>{filters.filter(f=>f.id==='all'?level==='all':f.id.startsWith(level+':')).map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>)}</select></label></details>
  <div className="heatmap-scope" aria-live="polite"><b>顯示 {selection.stocks.length}／{selection.eligibleCount} 檔</b><span>可信母體 {universe.length} 檔 · 納入成交值 {amount(selection.turnover)}</span>{focus&&<button onClick={()=>setFocus(null)}>← 取消 {focus} 聚焦</button>}</div>
  {filter.startsWith('theme:')&&<p className="heatmap-pool-note">此題材觀察池的公司也可能具有其他題材；每家公司成交值只計一次。</p>}
  <div ref={host} className="heatmap-canvas" style={{height:selection.stocks.length?height:80}}><canvas ref={canvas} style={{width:'100%',height:selection.stocks.length?height:80}} role="img" aria-label={`成交值熱力圖，${selection.stocks.length} 檔。可點選方塊，或展開股票清單查詢完整資料。`} onClick={event=>{const stock=hit(event);if(stock)setSelected(stock.symbol);}} onMouseMove={event=>{const stock=hit(event);event.currentTarget.title=stock?`${stock.name} ${stock.symbol}｜${amount(stock.turnoverValue)}｜${stock.changePercent.toFixed(2)}%｜${stock.tradeDate||stock.dataDate}`:'';}}/>{!selection.stocks.length&&<p className="heatmap-canvas-empty">此條件目前沒有可用的可信成交值資料。</p>}</div>
  {picked&&<div className="heatmap-picked" role="status"><div><strong>{tileCompanyLabel(picked.name,picked.symbol)}</strong><span>{picked.symbol} · {picked.market==='TWSE'?'上市':'上櫃'}</span></div><dl><div><dt>成交值</dt><dd>{amount(picked.turnoverValue)}</dd></div><div><dt>漲跌幅</dt><dd className={picked.changePercent>0?'red':picked.changePercent<0?'green':''}>{picked.changePercent>0?'+':''}{picked.changePercent.toFixed(2)}%</dd></div><div><dt>細產業</dt><dd>{picked.classification?.primaryIndustry||picked.classification?.officialSector||'其他／待分類'}</dd></div><div><dt>行情日</dt><dd>{picked.tradeDate||picked.dataDate}</dd></div></dl>{signal&&<p>{signal.label}</p>}<button onClick={()=>onPick(picked.symbol)}>開啟 {tileCompanyLabel(picked.name,picked.symbol)} 個股分析 →</button></div>}
  <details className="heatmap-sector-roster"><summary>產業群組（{layout.groups.length}）· 點選聚焦完整產業</summary><div>{layout.groups.map(g=><button key={g.item.name} onClick={()=>{setFocus(g.item.name);setExpanded(false);}}><strong>{g.item.name}</strong><span>{g.item.stocks.length} 檔 · {amount(g.item.total)}</span></button>)}</div></details>
  <details className="heatmap-stock-list" onToggle={e=>setListOpen(e.currentTarget.open)}><summary>股票清單與完整名稱（{selection.stocks.length} 檔）</summary>{listOpen&&<><label>查詢已顯示股票<input aria-label="熱力圖股票搜尋" value={query} onChange={e=>{setQuery(e.target.value);setListCount(50);}} placeholder="公司名稱或股票代號"/></label><ul>{list.slice(0,listCount).map(s=><li key={s.symbol}><button onClick={()=>setSelected(s.symbol)}><strong>{tileCompanyLabel(s.name,s.symbol)}</strong><span>{s.symbol} · {amount(s.turnoverValue)} · {s.tradeDate||s.dataDate}</span></button><button aria-label={`分析 ${tileCompanyLabel(s.name,s.symbol)} ${s.symbol}`} onClick={()=>onPick(s.symbol)}>分析 →</button></li>)}</ul>{list.length>listCount&&<button onClick={()=>setListCount(n=>n+50)}>載入更多（已列 {Math.min(listCount,list.length)}／{list.length} 檔）</button>}</>}</details>
  <div className="heatmap-footer"><div className="heatmap-legend">{[['down-5','-5%'],['down-3','-3%'],['down-1','<0%'],['flat','0%'],['up-1','>0%'],['up-3','+3%'],['up-5','+5%']].map(([color,label])=><span key={color}><i className={color}/>{label}</span>)}</div><button onClick={()=>setExpanded(v=>!v)}>{expanded?'收合繪圖高度':'展開繪圖高度'} →</button></div>
 </section>;
}
