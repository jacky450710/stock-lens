import {useMemo} from 'react';
import {Scale,ChevronDown} from 'lucide-react';
import {peerPeRangeView} from '@/lib/stock-visual-data';
const peNumber=(n:number)=>n.toLocaleString('zh-TW',{minimumFractionDigits:1,maximumFractionDigits:1});
export function MidnightPeerPe({data,comparison}:{data:any;comparison:any}){
 const view=useMemo(()=>peerPeRangeView(data,comparison),[data,comparison]);
 return <section className="panel peer-pe-visual midnight-peer">
  <div className="panel-head"><h2>本益比參考</h2><span className="midnight-preview-tag">同業分布</span></div>
  <div className="visual-body">{comparison?.sampleCount>0&&<p className="peer-observed-summary">{comparison.comparisonGroup} · {comparison.sampleCount} 家{Number.isFinite(comparison.mean)?` · 平均 ${peNumber(comparison.mean)} 倍`:''}{Number.isFinite(comparison.median)?` · 中位數 ${peNumber(comparison.median)} 倍`:''}{comparison.status!=='complete'?'（小樣本）':''}</p>}{!view?<p className="visual-empty">{comparison?.sampleCount>0?'同業統計已列出；個股本益比尚無可用值，區間圖依來源補齊。':'同業樣本不足'}</p>:<>
   <div className="midnight-pe-metrics"><div><span>目前本益比</span><b>{peNumber(view.pe)}<small>x</small></b></div><div><span>同業 Q1～Q3</span><strong>{peNumber(view.q1)}～{peNumber(view.q3)}<small>x</small></strong></div></div>
   <div className="pe-range-track" role="img" aria-label={`目前 PE ${view.pe} 倍，同業中間 50% 區間 ${view.q1} 到 ${view.q3} 倍`}>
    <span className="pe-low-zone" style={{width:view.q1Position+'%'}}/><span className="pe-fair-zone" style={{left:view.q1Position+'%',width:(view.q3Position-view.q1Position)+'%'}}/><span className="pe-high-zone" style={{left:view.q3Position+'%',width:(100-view.q3Position)+'%'}}/>
    <i className="pe-current-marker" data-pe={view.pe} style={{left:view.marker+'%'}}/><i className="pe-quartile" style={{left:view.q1Position+'%'}}/><i className="pe-quartile" style={{left:view.q3Position+'%'}}/>
   </div>
   <div className="pe-zone-labels"><span>較低區間</span><span>同業中間 50%</span><span>較高區間</span></div>
   <p className="midnight-pe-median">同業中位數 {view.median!=null?peNumber(view.median):'—'}x</p><p className="midnight-pe-date"><Scale size={14}/>{view.sampleCount} 家同業 · {view.peerDate}{view.stale?' · 最近有效資料':''}</p>
   <details className="premium-details"><summary>區間如何解讀 <ChevronDown size={16}/></summary><p>這是已驗證同業樣本的 Q1～Q3 分布，不代表保證合理估值。</p></details>
  </>}</div>
 </section>;
}
