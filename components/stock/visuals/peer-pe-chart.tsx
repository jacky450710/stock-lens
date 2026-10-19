'use client';
import {useMemo} from 'react';
import {peerPeRangeView} from '@/lib/stock-visual-data';
import {ChartFrame,chartNumber} from './chart-frame';
export function PeerPeChart({data,comparison}:{data:any;comparison:any}){
 const view=useMemo(()=>peerPeRangeView(data,comparison),[data,comparison]);
 return <ChartFrame className="peer-pe-visual" title="本益比參考" date={view?.dataDate}><div className="pe-range-chart">{!view?<p className="visual-empty">同業樣本不足</p>:<><p className="visual-important">目前本益比 <b>{chartNumber(view.pe)}x</b></p><p>同產業合理 {chartNumber(view.q1)}x～{chartNumber(view.q3)}x</p><div className="pe-range-track" role="img" aria-label={`目前 PE ${view.pe} 倍；同業 Q1 ${view.q1} 到 Q3 ${view.q3} 倍，位於${view.state}`}><span className="pe-low-zone" style={{width:view.q1Position+'%'}}/><span className="pe-fair-zone" style={{left:view.q1Position+'%',width:(view.q3Position-view.q1Position)+'%'}}/><span className="pe-high-zone" style={{left:view.q3Position+'%',width:(100-view.q3Position)+'%'}}/><i className="pe-current-marker" data-pe={view.pe} style={{left:view.marker+'%'}}/><i className="pe-quartile" style={{left:view.q1Position+'%'}}/><i className="pe-quartile" style={{left:view.q3Position+'%'}}/></div><div className="pe-zone-labels"><span>低估區</span><span>合理區</span><span>偏高區</span></div><p className="visual-note">{view.sampleCount} 家同業 · {view.stale?'最近有效資料':'同業資料'} {view.peerDate}</p></>}</div></ChartFrame>;
}
