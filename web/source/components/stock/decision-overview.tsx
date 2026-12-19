'use client';
import {useMemo} from 'react';
import {DecisionState} from './decision-state';
import {radarTone} from '@/lib/sector-leaders';
import {decisionOverview,type Dimension} from '@/lib/decision-scoring';
const keys=['trend','institutional','momentum','fundamentals','risk'];
function Radar({dimensions,tone}:{dimensions:Dimension[];tone:string}){
 const point=(i:number,value:number)=>{const angle=-Math.PI/2+i*Math.PI*2/5;return [160+Math.cos(angle)*86*value/100,125+Math.sin(angle)*86*value/100]};
 const full=dimensions.every(d=>d.score!==null);
 return <svg className={"decision-radar radar-"+tone} viewBox="0 0 320 265" role="img" aria-label="趨勢、籌碼、動能、基本面與風險五維評分；風險越低越好，空缺表示尚無資料"><title>五維評分（0–100），風險越低越好</title>{[25,50,75,100].map(value=><polygon key={value} points={keys.map((_,i)=>point(i,value).join(',')).join(' ')} className="radar-grid"/>)}{dimensions.map((d,i)=><g key={d.key}><line x1="160" y1="125" x2={point(i,100)[0]} y2={point(i,100)[1]} className="radar-grid"/><text x={point(i,139)[0]} y={point(i,139)[1]} textAnchor="middle" dominantBaseline="middle">{d.label} {d.score??'—'}</text></g>)}{full&&<polygon points={dimensions.map((d,i)=>point(i,d.score!).join(',')).join(' ')} className="radar-value"/>}{dimensions.map((d,i)=>d.score===null?null:<circle key={d.key} cx={point(i,d.score)[0]} cy={point(i,d.score)[1]} r="4" className="radar-dot"/>)}<text x="160" y="255" textAnchor="middle" className="radar-note">風險越低越好 · 空缺項目不填分</text></svg>;
}
export function DecisionOverview({data,news,variant="full"}:{data:any;news?:any;variant?:"summary"|"detail"|"full"}){
 const view=useMemo(()=>decisionOverview(data,news),[data,news]);
 return <section className="panel decision-overview" aria-label="Stock Lens 決策總覽"><div className="panel-head"><h2>Stock Lens 決策總覽</h2></div><div className="decision-body"><div className="decision-score"><div><span>綜合評分</span><strong>{view.total??'—'}<small> / 100</small></strong></div><b className="decision-state">{view.label}</b></div><small className="reading-key">綜合評分越高，代表越多面向偏強。請同時留意資料完整度。</small><div className="decision-quality"><p className="decision-confidence">分析可信度 <b>{view.confidence}%</b></p><p className="decision-complete-score">資料完整度 <b>{view.dataCompleteness}%</b></p></div>{data?.bars?.at(-1)?.date&&<p className="decision-date">截至 {data.bars.at(-1).date} 收盤資料</p>}<Radar dimensions={view.dimensions} tone={radarTone(view.total,view.dimensions.find(d=>d.key==='risk')?.score??null)}/><p className="decision-summary">{view.summary}</p><details className="decision-details"><summary>查看評分原因與資料完整度</summary><ul className="decision-completeness">{view.completeness.map(c=><li key={c.key}><span>{c.label}</span><b>{c.status==='complete'?'✓ 完整':c.status==='partial'?'△ 部分資料':'— 尚無資料'}</b></li>)}</ul><p>可信度依已驗證資料與可計算指標的完整度計算。風險分越高，綜合評分扣分越多；缺資料的維度不填分。</p><div className="decision-dimensions">{view.dimensions.map(d=><div key={d.key}><h3>{d.label} <b>{d.score??'—'}</b></h3>{d.reasons.length?<ul>{d.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>:<p>尚無足夠的有效資料</p>}</div>)}</div><p>趨勢 25% · 籌碼 25% · 動能 20% · 基本面 20% · 風險 10%。缺資料時依可用維度重新分配權重。</p></details><DecisionState data={data} overview={view} compact={variant==="summary"}/>{variant!=="summary"&&<div className="decision-scenarios"><h3>接下來觀察</h3>{view.scenarios.map((scenario,i)=>{
  const [trigger,...observations]=scenario.condition.split(' → ');
  return <article key={scenario.key} className={'scenario scenario-'+scenario.key}>
   <h4><span aria-hidden="true">{['↗','↔','↘'][i]}</span>{scenario.name}</h4>
   <dl>
    <div><dt>觸發條件</dt><dd className="scenario-condition">{trigger}</dd></div>
    {observations.length>0&&<div><dt>觀察重點</dt><dd className="scenario-observation">{observations.join(' → ')}</dd></div>}
   </dl>
  </article>;
 })}<p className="scenario-note">以上為條件式觀察劇本，不代表價格預測或投資建議。</p></div>}</div></section>;
}
