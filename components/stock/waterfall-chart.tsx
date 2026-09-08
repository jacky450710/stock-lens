'use client';
import {useState} from 'react';
const fmt=(v:number)=>Math.round(v/1000).toLocaleString('zh-TW');
export function WaterfallChart({rows,date,onPick}:{rows:any[];date:string;onPick:(id:string)=>void}){
 const [mode,setMode]=useState<'buy'|'sell'>('buy');
 const sources=[{key:'foreign',label:'外資',color:'#35b7ff'},{key:'trust',label:'投信',color:'#ff9f43'},{key:'dealer',label:'自營商',color:'#b969ff'}] as const;
 const direction=(v:number)=>mode==='buy'?Math.max(0,v):Math.max(0,-v);
 const candidates=[...rows].map(r=>({...r,industry:r.industry||'其他',flowTotal:sources.reduce((sum,s)=>sum+direction(Number(r[s.key])||0),0)})).filter(r=>r.flowTotal>0);
 const groupTotals=new Map<string,number>();for(const r of candidates)groupTotals.set(r.industry,(groupTotals.get(r.industry)||0)+r.flowTotal);
 const topIndustries=[...groupTotals.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name])=>name);
 const selected=candidates.filter(r=>topIndustries.includes(r.industry)).sort((a,b)=>b.flowTotal-a.flowTotal).slice(0,10);
 const industries=topIndustries.map((name,index)=>{const stocks=selected.filter(r=>r.industry===name),bySource=Object.fromEntries(sources.map(s=>[s.key,stocks.reduce((sum,r)=>sum+direction(Number(r[s.key])||0),0)]));return{name,index,stocks,total:stocks.reduce((sum,r)=>sum+r.flowTotal,0),bySource,color:['#24b58a','#ef765b','#587de8','#e4ad35','#9b64dc'][index]}}).filter(g=>g.total>0);
 const maxFlow=Math.max(1,...industries.flatMap(g=>[g.total,...sources.map(s=>g.bySource[s.key])]));
 const sourceY=[150,360,570],groupStep=620/Math.max(1,industries.length),groupY=industries.map((_,i)=>60+groupStep*(i+.5)),stockStep=620/Math.max(1,selected.length),stockY=selected.map((_,i)=>60+stockStep*(i+.5));
 return <div className="waterfall-wrap">
  <div className="waterfall-toolbar"><div><b>法人 → 題材族群 → 個股</b><span>盤後法人資料 · 線條越粗，代表買賣超張數越大</span></div><div className="waterfall-mode" role="group" aria-label="切換資金方向"><button aria-pressed={mode==='buy'} onClick={()=>setMode('buy')}>🔥 買超流入</button><button aria-pressed={mode==='sell'} onClick={()=>setMode('sell')}>❄️ 賣超流出</button></div></div>
  <div className="sector-summary" aria-label={`${mode==='buy'?'買超':'賣超'}族群排行`}>{industries.map((g,i)=><div key={g.name}><i style={{background:g.color}}/><span>#{i+1} {g.name}</span><b>{mode==='buy'?'+':'−'}{fmt(g.total)} 張</b></div>)}</div>
  <div className="waterfall-canvas"><svg viewBox="0 0 1240 720" role="img" aria-label={`${date} 法人、產業族群與個股籌碼資金瀑布圖`}>
   <defs>{sources.map(s=><linearGradient key={s.key} id={`flow-${s.key}`} x1="0" x2="1"><stop offset="0" stopColor={s.color} stopOpacity=".85"/><stop offset="1" stopColor={s.color} stopOpacity=".3"/></linearGradient>)}</defs>
   <text x="38" y="34" className="waterfall-column-label">法人別</text><text x="470" y="34" className="waterfall-column-label">資金集中族群</text><text x="1002" y="34" className="waterfall-column-label">{mode==='buy'?'買超集中個股':'賣超集中個股'}</text>
   {sources.map((s,si)=><g key={s.key} className="waterfall-source"><rect x="34" y={sourceY[si]-34} width="132" height="68" rx="14" fill={s.color}/><text x="100" y={sourceY[si]+7}>{s.label}</text></g>)}
   {industries.flatMap((g,gi)=>sources.map((s,si)=>{const value=g.bySource[s.key];if(!value)return null;const width=3+Math.sqrt(value/maxFlow)*25;return <path key={`${g.name}-${s.key}`} className="waterfall-flow" d={`M 166 ${sourceY[si]} C 285 ${sourceY[si]}, 340 ${groupY[gi]}, 455 ${groupY[gi]}`} stroke={`url(#flow-${s.key})`} strokeWidth={width}/>;}))}
   {industries.map((g,i)=><g key={g.name} className="waterfall-sector"><rect x="455" y={groupY[i]-40} width="185" height="80" rx="15" fill={g.color}/><text x="475" y={groupY[i]-16}>{g.name.slice(0,10)}</text><text x="475" y={groupY[i]+5}>{g.name.slice(10)}</text><text x="475" y={groupY[i]+28} className="waterfall-sector-value">{mode==='buy'?'+':'−'}{fmt(g.total)} 張</text></g>)}
   {selected.map((r,ri)=>{const gi=industries.findIndex(g=>g.name===r.industry),g=industries[gi];if(!g)return null;const width=3+Math.sqrt(r.flowTotal/maxFlow)*25;return <path key={`sector-${r.id}`} className="waterfall-flow waterfall-sector-flow" d={`M 640 ${groupY[gi]} C 755 ${groupY[gi]}, 860 ${stockY[ri]}, 1000 ${stockY[ri]}`} stroke={g.color} strokeWidth={width}/>})}
   {selected.map((r,i)=><g key={r.id} className="waterfall-stock" role="button" tabIndex={0} onClick={()=>onPick(r.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')onPick(r.id)}}><rect x="1000" y={stockY[i]-27} width="205" height="54" rx="14"/><text x="1018" y={stockY[i]-4}>{r.id} {r.name.slice(0,7)}</text><text x="1018" y={stockY[i]+17} className="waterfall-value">{mode==='buy'?'+':'−'}{fmt(r.flowTotal)} 張</text></g>)}
  </svg></div>
  <p>節點張數為圖中代表股合計，完整族群淨買賣超請看上方水位。題材族群依公司公開主要營業項目與分類規則歸納，並非交易所官方題材認定；點選右側個股可查看完整分析。法人買賣超使用 TWSE／TPEx 盤後資料。</p>
 </div>
}
