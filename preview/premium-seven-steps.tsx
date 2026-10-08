import {useMemo,useState} from 'react';
import {Building2,BarChart3,Scale,Users,Layers3,Activity,ShieldCheck,ChevronRight,ChevronDown,X} from 'lucide-react';
import {sevenAspectView} from '@/lib/stock-visual-data';
const icons=[Building2,BarChart3,Scale,Users,Layers3,Activity,ShieldCheck];
export function PremiumSevenSteps({data}:{data:any}){
 const view=useMemo(()=>sevenAspectView(data),[data]);
 const [selected,setSelected]=useState<string|null>(null);
 const active=view.nodes.find(n=>n.key===selected);
 return <section className="premium-card premium-seven" aria-labelledby="premium-seven-title">
  <div className="premium-card-heading"><h2 id="premium-seven-title">七大面向評估</h2><span className="premium-overline">合成預覽</span></div>
  <div className="premium-seven-summary"><span>整體評分</span><strong>{view.label}</strong><span className="premium-tap-hint">點節點看依據 <ChevronDown size={14}/></span></div>
  <div className="premium-step-flow">
   <svg className="premium-step-connectors" viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true"><path d="M50 22 H350 Q381 22 381 69 Q381 116 350 116 H150"/><path d="m118 18 5 4-5 4m100-8 5 4-5 4m100-8 5 4-5 4m-37 86-5 4 5 4m-100-8-5 4 5 4"/></svg>
   {view.nodes.map((node,index)=>{const Icon=icons[index],chosen=node.key===selected;return <button type="button" key={node.key} className={'premium-step premium-step-'+node.status} data-node={node.key} style={{gridRow:index<4?1:2,gridColumn:index<4?index+1:8-index}} aria-expanded={chosen} aria-controls="premium-step-evidence" aria-label={node.label+'：'+node.text+'，展開依據'} onClick={()=>setSelected(chosen?null:node.key)}><span className="premium-step-icon"><Icon size={20}/></span><b>{node.label}</b><span className="premium-step-status">{node.text==='分類已確認'?'已確認':node.text==='資料不足'?'待補資料':node.text}</span>{index===3&&<ChevronDown className="premium-corner-arrow" size={14}/>}</button>})}
   <p className="premium-flow-caption"><ChevronRight size={15}/>逐項檢視</p>
  </div>
  {active&&<div className="premium-step-evidence" id="premium-step-evidence" role="region" aria-label={active.label+'評估依據'}><div><h3>{active.label} · {active.text}</h3><button type="button" aria-label="收合評估依據" onClick={()=>setSelected(null)}><X size={18}/></button></div><ul>{active.evidence.length?active.evidence.slice(0,3).map((reason,i)=><li key={i}>{reason}</li>):<li>目前僅有部分資料。</li>}</ul></div>}
 </section>;
}
