import {useMemo,useState} from 'react';
import {Building2,BarChart3,Scale,Users,Layers3,Activity,ShieldCheck,ChevronDown,X} from 'lucide-react';
import {premiumAssessment,resolvedIndustry,type PremiumAspect} from '@/lib/premium-assessment';
const icons=[Building2,BarChart3,Scale,Users,Layers3,Activity,ShieldCheck];
function EvidenceNote({text}:{text:string}){const chunks=text.split(/(https?:\/\/[^\s|]+)/g);return <>{chunks.map((part,i)=>/^https?:\/\//.test(part)?<a key={i} href={part} target="_blank" rel="noreferrer">查看來源 · {/twse\.com\.tw|mops/i.test(part)?'TWSE／MOPS':/tpex\.org\.tw/i.test(part)?'TPEx':'公司揭露'}</a>:<span key={i}>{part}</span>)}</>}
export function AspectDetails({aspect}:{aspect:PremiumAspect}){return <div className="premium-assessment-depth">{aspect.details.map(section=><section key={section.title}><h4>{section.title}</h4>{section.rows.length>0&&<dl>{section.rows.map((row,i)=><div key={row.label+i}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>}{section.notes.length>0&&<ul>{section.notes.map((note,i)=><li key={i}><EvidenceNote text={note}/></li>)}</ul>}</section>)}</div>}
export function PremiumAssessmentDetails({data,comparison,assessment:prepared}:{data:any;comparison?:any;assessment?:ReturnType<typeof premiumAssessment>}){
 const assessment=useMemo(()=>prepared||premiumAssessment(data,comparison),[prepared,data,comparison]);
 return <section className="premium-card premium-assessment-full" aria-label="七大面向完整分析">
  <div className="premium-card-heading"><h2>七大面向完整分析</h2><span className="aspect-data-badge">{assessment.label}</span></div>
  <div className="aspect-card-grid">
   {assessment.nodes.map((node,index)=>{
    const Icon=icons[index];
    const quality=node.dataStatus==='complete'?'完整':node.dataStatus==='partial'?'部分資料':'待補資料';
    return <details className="premium-details aspect-card" data-tone={node.status} id={'premium-decision-'+node.key} key={node.key}>
     <summary>
      <span className="aspect-heading"><Icon size={17} aria-hidden="true"/><strong>{node.label}</strong><ChevronDown size={16} aria-hidden="true"/></span>
      <span className="aspect-status"><span className="aspect-tone-badge">{node.text}</span><span className="aspect-data-badge">{quality}</span></span>
      {node.date&&<time dateTime={node.date}>{node.date}</time>}
      {node.metrics.length>0&&<span className="aspect-card-metrics">{node.metrics.slice(0,2).map(metric=><span key={metric.label}><small>{metric.label}</small><b>{metric.value}</b></span>)}</span>}
     </summary>
     <AspectDetails aspect={node}/>
    </details>;
   })}
  </div>
 </section>;
}
export function PremiumCompanyBusiness({data}:{data:any}){const industry=useMemo(()=>resolvedIndustry(data||{}),[data]);return <section className="premium-card premium-company-business"><div className="premium-card-heading"><h2>公司業務與產業</h2></div><div className="premium-industry-tags" aria-label="三層產業分類"><span>{industry.classification.officialSector||'官方產業待確認'}</span><b>{industry.subSector||'核心業務待確認'}</b>{industry.secondary.map((label:string)=><span key={label}>{label}</span>)}{industry.tags.map((label:string)=><i key={label}>{label}</i>)}</div><p>{industry.business||'業務資訊待補'}</p>{industry.products.length>0&&<details className="premium-details"><summary>主要產品與服務</summary><ul>{industry.products.map((p:any,i:number)=><li key={i}>{p}</li>)}</ul></details>}<p className="premium-aspect-quality">分類覆核 {industry.date||'日期待補'}</p><details className="premium-details"><summary>查看分類與業務來源</summary><ul>{industry.classification.sourceReferences?.map((r:any,i:number)=><li key={i}><a href={r.url} target="_blank" rel="noreferrer">{r.title}</a></li>)}</ul></details></section>}
export function PremiumOverviewSignals({data,comparison,onDecision,assessment}:{data:any;comparison?:any;onDecision?:()=>void;assessment?:ReturnType<typeof premiumAssessment>}){const view=useMemo(()=>assessment||premiumAssessment(data,comparison),[assessment,data,comparison]);return <section className="premium-card premium-overview-signals"><div className="premium-card-heading"><h2>重要訊號</h2></div><p>{view.overview.summary}</p><ul>{view.signals.slice(0,3).map((s,i)=><li key={i}>{s}</li>)}</ul><button type="button" className="premium-decision-link" onClick={onDecision}>查看完整決策</button></section>}
export function PremiumSevenSteps({data,comparison,preview=false,onDecision,assessment}:{data:any;comparison?:any;preview?:boolean;onDecision?:(key:string)=>void;assessment?:ReturnType<typeof premiumAssessment>}){
 const view=useMemo(()=>assessment||premiumAssessment(data,comparison),[assessment,data,comparison]);
 const [selected,setSelected]=useState<string|null>(null);
 const active=view.nodes.find(n=>n.key===selected);
 const metrics=active?.metrics||[];
 return <section className="premium-card premium-seven" aria-labelledby="premium-seven-title">
  <div className="premium-card-heading"><h2 id="premium-seven-title">七大面向評估</h2><span className="midnight-state" aria-label={'整體評分：'+view.label}><i/>{view.label}</span></div>
  <div className="premium-seven-summary"><span>七個訊號，一次看懂</span><span className="premium-tap-hint">點選看依據 <ChevronDown size={14}/></span></div>
  <div className="premium-step-flow" aria-label="由左至右，先上排再下排">
   {view.nodes.map((node,index)=>{const Icon=icons[index],chosen=node.key===selected;return <button type="button" key={node.key} className={'premium-step premium-step-'+node.status} data-node={node.key} style={{gridRow:index<4?1:2,gridColumn:index<4?`${index*3+1} / span 3`:`${(index-4)*4+1} / span 4`}} aria-expanded={chosen} aria-controls="premium-step-evidence" aria-label={node.label+'：'+node.text+'，展開依據'} onClick={()=>setSelected(chosen?null:node.key)}><span className="premium-step-icon"><Icon size={23}/></span><b>{node.label}</b><span className="premium-step-status">{node.text==='分類已確認'?'已確認':node.text==='資料不足'?'待補資料':node.text}</span></button>})}
  </div>
  <div className="premium-seven-footnote"><span>{preview?'合成預覽 · 沿用既有評估':'依最新有效資料評估'}</span><span><i/>狀態可追溯</span></div>
  <div className="premium-step-evidence" id="premium-step-evidence" data-aspect={active?.key} role="region" aria-label={active?active.label+'評估依據':'評估依據'} hidden={!active}>
   {active&&<><div className="premium-evidence-title"><h3>{active.label} · {active.text}</h3><button type="button" aria-label="收合評估依據" onClick={()=>setSelected(null)}><X size={18}/></button></div>
    <p className="premium-aspect-conclusion">{active.summary}</p>
    {metrics.length>0&&<div className="midnight-evidence-metrics">{metrics.map(m=><div key={m.label}><span>{m.label}</span><b className="premium-aspect-value">{m.value}</b></div>)}</div>}
    <p className="premium-aspect-quality">{active.key==='industry'?'公司產業資訊：':''}{active.dataStatus==='complete'?'完整資料':active.dataStatus==='partial'?'部分資料':'資料待補'}{active.date?' · '+active.date:''}{active.missing.length?' · 待補：'+active.missing.join('、'):''}</p>
    <details key={active.key} className="premium-details midnight-full-evidence"><summary>完整評估依據 <ChevronDown size={16}/></summary><AspectDetails aspect={active}/></details>
    {onDecision&&<button type="button" className="premium-decision-link" onClick={()=>onDecision(active.key)}>查看完整決策</button>}

   </>}
  </div>
 </section>;
}
