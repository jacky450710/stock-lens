import {useMemo,useState} from 'react';
import {ChartCandlestick,ChevronDown} from 'lucide-react';
import {stockChartView} from '@/lib/stock-chart-state';
import {CHART_RANGES,visibleBarCount} from '@/lib/chart-range';
import {formatPrice,formatVolume} from '@/lib/price-format';
import {trustedVisual} from '@/lib/stock-visual-data';
import {useChartWidth} from '@/components/stock/visuals/chart-frame';
import {DeductionPanel} from '@/components/stock/deduction-panel';
import {PatternPanel} from '@/components/stock/pattern-panel';
import type {Timeframe} from '@/lib/timeframes';

function IndicatorLine({series,bar=false}:{series:(number|null)[][];bar?:boolean}){
 const values=series.flat().filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));
 if(!values.length)return <p className="visual-empty">目前僅有部分資料</p>;
 const low=Math.min(0,...values),high=Math.max(0,...values),y=(v:number)=>90-(v-low)/(high-low||1)*70;
 return <svg viewBox="0 0 300 105" className="premium-indicator-plot" aria-label="既有技術指標走勢" role="img">
  <line x1="0" x2="300" y1={y(0)} y2={y(0)} className="visual-zero"/>
  {series.map((s,j)=>bar?s.map((v,i)=>v===null?null:<rect key={i} x={i*300/s.length} y={Math.min(y(v),y(0))} width={Math.max(1,300/s.length-2)} height={Math.abs(y(v)-y(0))} className={v<0?'candle-down':'candle-up'}/>):<path key={j} className={'indicator-line indicator-line-'+j} d={s.map((v,i)=>v===null?'':(i===0||s[i-1]===null?'M':'L')+(i*300/Math.max(1,s.length-1))+','+y(v)).join(' ')}/>)}
 </svg>;
}

/** Reuses the production chart view, aggregation and indicators; changes presentation only. */
export function PremiumTechnical({data}:{data:any}){
 const [timeframe,setTimeframe]=useState<Timeframe>('day'),[mode,setMode]=useState<'raw'|'adjusted'>('raw');
 const [range,setRange]=useState(0),[selected,setSelected]=useState<number|null>(null);
 const view=useMemo(()=>trustedVisual(data.resolvedPriceSeries)&& (mode==='raw'||trustedVisual(data.resolvedDatasets.adjustedPrice))?stockChartView(data,{raw:data.bars,adjusted:data.adjustedBars,adjustmentVersion:data.adjustmentVersion},timeframe,mode):null,[data,timeframe,mode]);
 const {ref,width}=useChartWidth();
 const a=view?.analysis,n=(view?.bars.length||1)-1;
 const count=view?visibleBarCount(view.bars,CHART_RANGES[timeframe][range].months):0;
 const bars=view?.bars.slice(-count)||[],offset=(view?.bars.length||0)-bars.length;
 const active=bars.length?Math.min(selected??bars.length-1,bars.length-1):0,chosen=bars[active];
 const lo=bars.length?Math.min(...bars.map((b:any)=>b.low)):0,hi=bars.length?Math.max(...bars.map((b:any)=>b.high)):1;
 const pad=(hi-lo||hi*.02||1)*.12,low=lo-pad,high=hi+pad;
 const left=54,right=width-10,x=(i:number)=>left+(i+.5)*(right-left)/Math.max(1,bars.length),y=(p:number)=>190-(p-low)/(high-low)*166;
 const maxVolume=Math.max(1,...bars.map((b:any)=>b.volume)),bw=Math.max(1,(right-left)/Math.max(1,bars.length)*.65);
 function change(tf:Timeframe,pm:'raw'|'adjusted'){setTimeframe(tf);setMode(pm);setRange(0);setSelected(null)}
 return <>
  <section className="panel premium-technical-chart"><div className="panel-head"><h2><ChartCandlestick size={20}/>價格與成交量</h2><span>{mode==='adjusted'?'還原':'一般'}{({day:'日',week:'週',month:'月'})[timeframe]} K</span></div>
   <div className="visual-body"><div className="premium-chart-controls">
    <div className="visual-ranges" aria-label="K 線週期">{(['day','week','month'] as const).map(tf=><button key={tf} aria-pressed={tf===timeframe} onClick={()=>change(tf,mode)}>{({day:'日 K',week:'週 K',month:'月 K'})[tf]}</button>)}</div>
    <div className="visual-ranges" aria-label="價格模式">{(['raw','adjusted'] as const).map(pm=><button key={pm} aria-pressed={pm===mode} onClick={()=>change(timeframe,pm)}>{pm==='raw'?'一般':'還原'}</button>)}</div>
   </div>
   <div className="visual-ranges" aria-label="K 線期間">{CHART_RANGES[timeframe].map((r,i)=><button key={r.label} aria-pressed={range===i} onClick={()=>{setRange(i);setSelected(null)}}>{r.label}</button>)}</div>
   {!view||!bars.length?<p className="visual-empty">目前僅有部分資料</p>:<>
    <div className="premium-ma-key">{['m5','m10','m20','m60'].map((k,j)=><span className={'ma-key-'+j} key={k}>{k.toUpperCase().replace('M','MA')} <b>{formatPrice(a[k][n],data.id)}</b></span>)}</div>
    <div ref={ref} className="premium-candle-stage" tabIndex={0} onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();setSelected(Math.max(0,Math.min(bars.length-1,active+(e.key==='ArrowRight'?1:-1))))}}}>
     <svg viewBox={`0 0 ${width} 274`} className="premium-candles" role="img" aria-label={(mode==='adjusted'?'還原':'一般')+' K 線、均線及成交量'}>
      {[0,.5,1].map(f=>{const v=low+(high-low)*f;return <g key={f}><line x1={left} x2={right} y1={y(v)} y2={y(v)} className="visual-grid"/><text x={left-8} y={y(v)+5} textAnchor="end" className="visual-axis">{formatPrice(v,data.id)}</text></g>})}
      {bars.map((b:any,i:number)=><g key={b.date} onPointerDown={()=>setSelected(i)} data-candle-date={b.date}>
       <rect x={x(i)-(right-left)/bars.length/2} y="18" width={(right-left)/bars.length} height="240" fill="transparent"/>
       <line x1={x(i)} x2={x(i)} y1={y(b.high)} y2={y(b.low)} className={b.close>=b.open?'candle-up':'candle-down'}/>
       <rect x={x(i)-bw/2} y={Math.min(y(b.close),y(b.open))} width={bw} height={Math.max(1,Math.abs(y(b.close)-y(b.open)))} className={b.close>=b.open?'candle-up':'candle-down'}/>
       <rect x={x(i)-bw/2} y={248-b.volume/maxVolume*38} width={bw} height={b.volume/maxVolume*38} className={b.close>=b.open?'candle-up volume-bar':'candle-down volume-bar'}/>
      </g>)}
      {['m5','m10','m20','m60'].map((k,j)=><path key={k} className={'ma-line ma-line-'+j} d={a[k].slice(offset).map((v:number|null,i:number)=>v===null?'':(i===0||a[k][offset+i-1]===null?'M':'L')+x(i)+','+y(v)).join(' ')}/>)}
      <line x1={x(active)} x2={x(active)} y1="18" y2="248" className="visual-selection"/>
      <text x={left} y="270" className="visual-axis">{bars[0].date.slice(5)}</text><text x={right} y="270" textAnchor="end" className="visual-axis">{bars.at(-1).date.slice(5)}</text>
     </svg>
    </div>
    <div className="visual-tooltip premium-candle-tooltip"><b>{chosen.date}</b><div>{[['開',chosen.open],['高',chosen.high],['低',chosen.low],['收',chosen.close]].map(([label,value])=><span key={label}>{label} <strong>{formatPrice(value,data.id)}</strong></span>)}<span>成交量 <strong>{formatVolume(chosen.volume/1000)} 張</strong></span></div></div>
   </>}
   </div>
  </section>
  {a&&<>
   <section className="premium-card"><div className="premium-card-heading"><h2>支撐與壓力</h2><span className="premium-inline-badge">{view.bars.at(-1).date}</span></div><div className="premium-support-grid"><div><span>支撐參考</span><b className="flow-sell">{formatPrice(a.support,data.id)}</b></div><div><span>壓力參考</span><b className="flow-buy">{formatPrice(a.resistance,data.id)}</b></div></div></section>
   <section className="premium-card"><div className="premium-card-heading"><h2>KD 動能</h2><span className="premium-inline-badge">9, 3, 3</span></div><div className="premium-support-grid"><div><span>K</span><b>{formatPrice(a.kd[n]?.k)}</b></div><div><span>D</span><b>{formatPrice(a.kd[n]?.d)}</b></div></div><IndicatorLine series={[a.kd.slice(-30).map((r:any)=>r.k),a.kd.slice(-30).map((r:any)=>r.d)]}/></section>
   <section className="premium-card"><div className="premium-card-heading"><h2>MACD</h2><span className="premium-inline-badge">12, 26, 9</span></div><div className="premium-support-grid"><div><span>DIF</span><b>{formatPrice(a.dif[n])}</b></div><div><span>DEA</span><b>{formatPrice(a.dea[n])}</b></div></div><IndicatorLine series={[a.hist.slice(-30)]} bar/></section>
   <details className="premium-card premium-details"><summary>均線扣抵與型態明細 <ChevronDown size={16}/></summary><DeductionPanel data={a.deductions}/><PatternPanel data={{...data,bars:view.bars,analysis:a}}/></details>
  </>}
 </>;
}
