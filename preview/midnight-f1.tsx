import {useMemo,useId} from 'react';
import {ArrowRight,Flag,ChevronDown} from 'lucide-react';
import {PremiumRaceCar} from './premium-race-car';
import {f1CdpView} from '@/lib/stock-visual-data';
import {formatPrice} from '@/lib/price-format';
import {useChartWidth} from '@/components/stock/visuals/chart-frame';
export function MidnightF1({data}:{data:any}){
 const view=useMemo(()=>f1CdpView(data),[data]);
 const {ref,width}=useChartWidth(),trackId=useId();
 if(!view)return <p className="visual-empty">資料不足</p>;
 const observe=view.checkpoints.find(p=>p.state==='碰到')||view.checkpoints.find(p=>p.price>view.current)||view.checkpoints.at(-1)!;
 const x=(position:number)=>24+(width-48)*position/100;
 const carCentre=Math.max(96,Math.min(width-96,x(view.marker)));
 return <div className="visual-body midnight-f1-body">
  <div className="midnight-race-header"><div><span>目前股價</span><b>{formatPrice(view.current,data.id)}</b></div><div><span>觀察關卡</span><strong>{observe.key} <ArrowRight size={14}/></strong></div></div>
  <div className="midnight-f1-course" ref={ref} role="img" aria-label={`目前股價 ${formatPrice(view.current,data.id)}；${view.sentence}`}>
   <svg className="midnight-racetrack" viewBox={`0 0 ${width} 140`} aria-hidden="true">
    <defs><linearGradient id={trackId}><stop offset="0" className="race-gradient-low"/><stop offset="50%" className="race-gradient-mid"/><stop offset="100%" className="race-gradient-high"/></linearGradient></defs>
    <ellipse cx={carCentre} cy="86" rx="94" ry="13" className="race-car-aura"/>
    <path className="race-speed-line" d={`M${carCentre-122} 66h47m-37 8h24m-20 8h38`}/>
    <line x1="24" x2={width-24} y1="110" y2="110" className="race-track-shadow"/>
    <line x1="24" x2={width-24} y1="110" y2="110" stroke={`url(#${trackId})`} className="race-track-colour"/>
    <line x1="24" x2={width-24} y1="110" y2="110" className="race-lane"/>
    {view.checkpoints.map((p,i)=><g key={p.key} data-checkpoint={p.key} data-price={p.price} data-position={p.position} className={'race-node race-node-'+i+(p.key===observe.key?' observed':'')}><circle cx={x(p.position)} cy="110" r={p.key===observe.key?10:7}/><circle className="race-node-core" cx={x(p.position)} cy="110" r="3"/></g>)}
    <g className="f1-current" data-price={view.current} data-position={view.marker} data-x={x(view.marker)}><line x1={carCentre} x2={x(view.marker)} y1="93" y2="99"/><PremiumRaceCar x={carCentre-94} y={28}/></g>
   </svg>
   <div className="f1-checkpoint-labels">{view.checkpoints.map(p=><div key={p.key} className={p.key===observe.key?'observed-label':''}><b>{p.key}</b><span>{p.name}</span><strong>{formatPrice(p.price,data.id)}</strong><small>{p.state}</small></div>)}</div>
  </div>
  <p className="f1-current-state"><Flag size={18}/><span>{view.sentence}</span></p>
  <p className="visual-note">CDP 基準 {view.baseDate} · 行情 {view.priceDate}{view.flat?' · 五價位重合':''}</p>
  <details className="premium-details premium-race-details"><summary>查看詳細說明 <ChevronDown size={16}/></summary><p>位置依真實五價位比例顯示。「碰到、站穩、收復、突破、跌破」為觀察條件，不代表交易建議。</p></details>
 </div>;
}
