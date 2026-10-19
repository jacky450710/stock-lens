import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CandleChart} from '../components/stock/candle-chart';
import {CdpHourSummaryCard} from '../components/stock/cdp-hour-summary';
import {PremiumRaceCar} from '../preview/premium-race-car';
import {heatmapLayout} from '../lib/heatmap-layout';
import {chart,summary} from './fixture.generated.json';
import type {CdpHourSummary} from '../lib/cdp-hour-summary';
import '../preview/midnight-tokens.css';
import '../preview/resonance.css';
import './ui.css';
// Existing production UI with a generated, synthetic-only fixture. No data transports.
const stocks=[['DEMO-A','示範甲',50,2.1,'半導體'],['DEMO-B','示範乙',27,-1.2,'半導體'],['DEMO-C','示範丙',36,1.4,'電子零組件'],['DEMO-D','示範丁',21,-.8,'電子零組件'],['DEMO-E','示範戊',18,0,'其他']].map(([symbol,name,turnoverValue,changePercent,primarySector])=>({symbol:String(symbol),name:String(name),turnoverValue:Number(turnoverValue),changePercent:Number(changePercent),primarySector:String(primarySector),classificationConfidence:'synthetic'}));
const layout=heatmapLayout(stocks,600,270,true,true);
function App(){const[hover,setHover]=useState<number|null>(null),[selected,setSelected]=useState('示範甲'),[light,setLight]=useState(false);
return <div className={'probe premium-preview '+(light?'light':'')}><header className="mast"><div><b>Stock Lens</b><small>PREMIUM LOCKED · 隔離 UI 測試</small></div><button onClick={()=>setLight(v=>!v)} aria-label="切換展示主題">{light?'夜間':'白天'}</button></header>
<main><aside className="notice" role="status"><strong>合成示範資料 · 非真實行情</strong><p>無資料庫、無會員服務、無外部取數。此頁僅供擁有者驗收畫面，不代表正式網站已恢復。</p></aside>
<section className="card member"><div><h1>Premium Locked</h1><p>會員入口尚未啟用</p></div><button disabled>登入／註冊未啟用</button><p>試用額度與 Admin 皆未啟用，不建立帳號、不寫入資料。</p></section>
<section className="card"><h2>成交值熱力圖</h2><p className="meta">合成示範資料 · 5 檔虛構公司 · 面積依示範成交值</p><svg className="heatmap" viewBox="0 0 600 270" role="group" aria-label="合成示範熱力圖">{layout.groups.map(g=><g key={g.item.name}><rect x={g.x} y={g.y} width={g.width} height={g.height} fill="var(--mm-raised)"/><text x={g.x+6} y={g.y+g.header-5} fontSize="12" fill="var(--mm-text)">{g.item.name} · {g.item.stocks.length}檔</text>{g.tiles.map(t=><g key={t.item.symbol} role="button" tabIndex={0} aria-label={'查看'+t.item.name+'合成分析'} onClick={()=>setSelected(t.item.name)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(t.item.name)}}}><rect x={t.x+1} y={t.y+1} width={Math.max(0,t.width-2)} height={Math.max(0,t.height-2)} fill={t.item.changePercent>0?'#8e3448':t.item.changePercent<0?'#206548':'#394a60'} rx="4"/><text x={t.x+t.width/2} y={t.y+t.height/2-3} textAnchor="middle" fill="#fff" fontSize="18">{t.item.name}</text><text x={t.x+t.width/2} y={t.y+t.height/2+20} textAnchor="middle" fill="#fff" fontSize="14">{t.item.changePercent>0?'+':''}{t.item.changePercent}%</text></g>)}</g>)}</svg></section>
<section className="card" aria-label="合成個股分析"><h2>{selected}｜個股分析展示</h2><p className="meta">以下 2330 代碼與 K 棒均為既有合成 fixture，並非台積電實際行情。</p><nav className="tabs" aria-label="展示內容"><a href="#technical">技術</a><a href="#decision">決策</a><a href="#membership">會員狀態</a></nav><div id="technical"><h3>60 分 K 與成交量</h3><p className="meta">合成示範 · {chart.bars.length} 根 · MA5／10／20／60</p><CandleChart data={chart} count={40} hoverIndex={hover} onHover={setHover}/></div></section>
<section className="card" id="decision"><p className="meta">合成示範資料 · 不構成投資判斷</p><svg viewBox="0 0 340 110" aria-label="既有 F1 視覺展示" role="img"><PremiumRaceCar x={70} y={6} width={200} height={80}/><line x1="15" y1="98" x2="325" y2="98" stroke="var(--mm-mint)"/></svg><CdpHourSummaryCard model={summary as CdpHourSummary}/></section>
<section className="card" id="membership"><h2>安全拒絕邊界</h2><p>會員、登入、額度與管理員操作尚未啟用。所有 /api 路徑固定回傳 503；其他非首頁路徑回傳 404。</p><p className="meta">此展示不連接正式 Source，也不使用 Yahoo／Fugle。</p></section><footer>OWNER-PRIVATE · UI ONLY · NO STORAGE</footer></main></div>}
createRoot(document.getElementById('root')!).render(<App/>);
