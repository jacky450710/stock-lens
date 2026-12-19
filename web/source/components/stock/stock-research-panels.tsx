import {formatEtfQuantity,etfVisibleRows} from '@/lib/etf-presentation';
import {EtfObservationNotice} from './etf-notice';
import {F1CdpChart} from './visuals/f1-cdp-chart';
import {decisionOverview,cdpLevels} from '@/lib/decision-scoring';
import {formatPrice,formatVolume} from '@/lib/price-format';
export function F1Cdp({data,levelsOnly=false}:{data:any;levelsOnly?:boolean}){
 const bar=data?.bars?.at(-1),levels=cdpLevels(bar);
 const labels={AH:'上壓',NH:'近壓',CDP:'中軸',NL:'近撐',AL:'下撐'};
 return <section className="panel f1-cdp"><div className="panel-head">
  <h2>{levelsOnly?'CDP 五價位':'F1 闖 CDP'}</h2>
  <span>{bar?.date?(levelsOnly?'基準日 ':'')+bar.date:'等待行情'}</span>
 </div>{levelsOnly&&levels?<dl className="technical-cdp-levels">
  {(Object.keys(labels) as (keyof typeof labels)[]).map(key=><div key={key} data-level={key}>
   <dt>{labels[key]} <small>{key}</small></dt><dd>{formatPrice(levels[key],data?.id)}</dd>
  </div>)}
 </dl>:levelsOnly?<p className="pad">取得有效行情後顯示 CDP 觀察價位。</p>:<F1CdpChart data={data}/>}</section>;
}
export function SevenSteps({data}:{data:any}){
 const view=decisionOverview(data),steps=[...view.dimensions.map(d=>({label:d.label==='風險'?'風險檢查':d.label+'觀察',detail:d.reasons[0]||'待補有效資料'})),{label:'資料完整度',detail:`${view.dataCompleteness}%`},{label:'觀察條件',detail:view.scenarios[0]?.condition||'待補有效行情'}];
 return <section className="panel"><div className="panel-head"><h2>七步選好股</h2><span>研究檢核</span></div><ol className="stock-seven-steps">{steps.map(s=><li key={s.label}><b>{s.label}</b><span>{s.detail}</span></li>)}</ol></section>;
}
export function StockEtfEvidence({data,holdings=[],coverage}:any){
 const value=data?.value,verified=!!data?.present&&value?.validation?.valid===true;
 const all=verified&&Array.isArray(value?.funds)?value.funds.filter(Boolean):[],funds=etfVisibleRows(all);
 holdings=Array.isArray(holdings)?holdings.filter(Boolean):[];
 if(!funds.length&&!holdings.length){
  const message=all.length?'本期持股數量未變動。':
   coverage?.date&&coverage?.etfCode?coverage.etfCode+' '+coverage.date+' 公告未列此股。':
   coverage?.comparisonStatus==='no-universe'?'尚無可用的 ETF 持股清單。':
   coverage?.comparisonStatus==='not-comparable'?'持股變動尚待公司行動資料核對。':
   coverage?.validatedPairs===0?'尚缺兩期完整持股資料。':
   coverage?.eligiblePairs>0&&coverage?.matchingFunds===0?'本期可比較的 ETF 未列此股。':
   '暫無可核對的兩期持股資料。';
  return <p className="dataset-date"><strong>ETF 個股動向與共振</strong> · {message}</p>;
 }
 const resonance=(side:number)=>funds.some((f:any)=>f.kind==='active'&&Math.sign(f.sharesDelta)===side)&&funds.some((f:any)=>f.kind==='passive'&&Math.sign(f.sharesDelta)===side);
 return <section className="panel stock-etf-evidence"><div className="panel-head"><h2>ETF 個股動向與共振</h2><span>{value?.currentDate||'完整比較待補'}</span></div><div className="pad">
 {holdings.map((h:any)=><article className="etf-stock-change" key={h.etfCode}><div><b>{h.etfCode} {h.etfName}</b><span>{h.date} 持股</span></div><strong>{formatEtfQuantity(h.shares,value?.symbol)}</strong><small>{Number.isFinite(h.weight)?h.weight+'% 權重':''}</small></article>)}
 {resonance(1)&&<p>主動 + 被動 ETF 同步加碼</p>}{resonance(-1)&&<p>主動 + 被動 ETF 同步減碼</p>}
 {funds.map((f:any)=><article className="etf-stock-change" key={f.etfCode}><div><b>{f.etfCode} {f.etfName||''}</b><span>{f.kind==='active'?'主動式':'被動式'} · {f.sharesDelta>0?'加碼方向':'減碼方向'}</span></div><strong className={f.sharesDelta>0?'etf-add':'etf-reduce'}>{formatEtfQuantity(f.sharesDelta,value.symbol,true)}</strong><small>{f.previousDate} → {f.currentDate}{f.stale?' · 最近有效資料':''}</small><details><summary>其他持股資訊</summary><p>權重變化 {typeof f.weightDelta==='number'?f.weightDelta.toLocaleString('zh-TW',{maximumFractionDigits:3})+' 個百分點':'待確認'}</p><p>{f.adjustmentStatus==='adjusted'?'公司行動已校正':f.adjustmentStatus==='unverified'?'持股股數變化；公司行動仍待確認':'持股比較已驗證'}</p></details></article>)}
 {!funds.length&&<p>目前僅有單期持股，暫無可比較的增減。</p>}
 </div><EtfObservationNotice/></section>
}
