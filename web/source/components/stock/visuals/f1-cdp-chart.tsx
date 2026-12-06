'use client';
import {useMemo} from 'react';
import {Flag,CarFront} from 'lucide-react';
import {f1CdpView} from '@/lib/stock-visual-data';
import {formatPrice} from '@/lib/price-format';
export function F1CdpChart({data}:{data:any}){
 const view=useMemo(()=>f1CdpView(data),[data]);
 if(!view)return <p className="visual-empty">資料不足</p>;
 return <div className="visual-body"><div className="f1-course" role="img" aria-label={`目前股價 ${formatPrice(view.current,data.id)}；${view.sentence}`}><p className="f1-current-price">目前股價 <b>{formatPrice(view.current,data.id)}</b></p><div className="f1-track"><span className="f1-current" style={{left:view.marker+'%'}} data-price={view.current}><CarFront size={22}/></span>{view.checkpoints.map(p=><span key={p.key} className={'f1-checkpoint checkpoint-'+p.state} style={{left:p.position+'%'}}><Flag size={15}/></span>)}</div><div className="f1-checkpoint-labels">{view.checkpoints.map(p=><div key={p.key}><b>{p.key}</b><span>{p.name}</span><strong>{formatPrice(p.price,data.id)}</strong><small>{p.state}</small></div>)}</div></div><p className="f1-current-state">{view.sentence}</p><p className="visual-note">CDP 基準 {view.baseDate} · 行情 {view.priceDate}{view.flat?' · 五價位重合':''}</p></div>;
}
