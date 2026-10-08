import {useMemo,useState} from 'react';
import {Building2,BarChart3,Scale,Users,Layers3,Activity,ShieldCheck,ChevronDown,X} from 'lucide-react';
import {sevenAspectView} from '@/lib/stock-visual-data';
import {decisionOverview} from '@/lib/decision-scoring';
import {resolveStockData} from '@/lib/stock-resolved';
const icons=[Building2,BarChart3,Scale,Users,Layers3,Activity,ShieldCheck];
export function PremiumSevenSteps({data,preview=false}:{data:any;preview?:boolean}){
 const resolved=useMemo(()=>resolveStockData(data),[data]);
 const view=useMemo(()=>sevenAspectView(resolved),[resolved]);
 const scores=useMemo(()=>decisionOverview(resolved),[resolved]);
 const [selected,setSelected]=useState<string|null>(null);
 const active=view.nodes.find(n=>n.key===selected);
 const metrics: {label:string;value:string;direction?:string}[]=[];
 if(active?.key==='institutional'){
  const ds=resolved.resolvedInstitutionalData;
  const latest=ds.validation.valid&&!ds.validation.publicationFailed?ds.value.days.at(-1):null;
  if(typeof latest?.total==='number')metrics.push({label:'最近法人合計',value:(latest.total/1000).toLocaleString('zh-TW',{maximumFractionDigits:3})+' 張',direction:latest.total>0?'buy':latest.total<0?'sell':'flat'});
  const five=scores.dimensions.find(d=>d.key==='institutional')?.signals.find(s=>s.label==='5 日法人淨買占成交量');
  if(five)metrics.push({label:'5 日法人淨買比',value:five.value.toLocaleString('zh-TW',{maximumFractionDigits:2})+'%',direction:five.value>0?'buy':five.value<0?'sell':'flat'});
 }
 return <section className="premium-card premium-seven" aria-labelledby="premium-seven-title">
  <div className="premium-card-heading"><h2 id="premium-seven-title">七大面向評估</h2><span className="midnight-state" aria-label={'整體評分：'+view.label}><i/>{view.label}</span></div>
  <div className="premium-seven-summary"><span>七個訊號，一次看懂</span><span className="premium-tap-hint">點選看依據 <ChevronDown size={14}/></span></div>
  <div className="premium-step-flow" aria-label="由左至右，先上排再下排">
   {view.nodes.map((node,index)=>{const Icon=icons[index],chosen=node.key===selected;return <button type="button" key={node.key} className={'premium-step premium-step-'+node.status} data-node={node.key} style={{gridRow:index<4?1:2,gridColumn:index<4?`${index*3+1} / span 3`:`${(index-4)*4+1} / span 4`}} aria-expanded={chosen} aria-controls="premium-step-evidence" aria-label={node.label+'：'+node.text+'，展開依據'} onClick={()=>setSelected(chosen?null:node.key)}><span className="premium-step-icon"><Icon size={23}/></span><b>{node.label}</b><span className="premium-step-status">{node.text==='分類已確認'?'已確認':node.text==='資料不足'?'待補資料':node.text}</span></button>})}
  </div>
  <div className="premium-seven-footnote"><span>{preview?'合成預覽 · 沿用既有評估':'依最新有效資料評估'}</span><span><i/>狀態可追溯</span></div>
  <div className="premium-step-evidence" id="premium-step-evidence" role="region" aria-label={active?active.label+'評估依據':'評估依據'} hidden={!active}>
   {active&&<><div className="premium-evidence-title"><h3>{active.label} · {active.text}</h3><button type="button" aria-label="收合評估依據" onClick={()=>setSelected(null)}><X size={18}/></button></div>
    {metrics.length>0&&<div className="midnight-evidence-metrics">{metrics.map(m=><div key={m.label}><span>{m.label}</span><b className={'flow-'+m.direction}>{m.value}</b></div>)}</div>}
    <ul>{active.evidence.length?active.evidence.slice(0,3).map((reason,i)=><li key={i}>{reason.split(' · ')[0]}</li>):<li>目前僅有部分資料。</li>}</ul>
    <details key={active.key} className="premium-details midnight-full-evidence"><summary>完整評估依據 <ChevronDown size={16}/></summary><ul>{active.evidence.map((reason,i)=><li key={i}>{reason}</li>)}</ul></details>
   </>}
  </div>
 </section>;
}
