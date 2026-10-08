import {decisionOverview,cdpLevels} from '@/lib/decision-scoring';
import {formatPrice,formatVolume} from '@/lib/price-format';
export function F1Cdp({data,levelsOnly=false}:{data:any;levelsOnly?:boolean}){
 const bar=data?.bars?.at(-1),levels=cdpLevels(bar),view=levelsOnly?null:decisionOverview(data);
 return <section className="panel f1-cdp"><div className="panel-head"><h2>{levelsOnly?'CDP 五價位':'F1 闖 CDP'}</h2><span>{bar?.date||'等待行情'}</span></div>{levels?<><div className="rows">{Object.entries(levels).map(([label,value])=><div key={label}><span>{({AH:'上壓 AH',NH:'近壓 NH',CDP:'中軸 CDP',NL:'近撐 NL',AL:'下撐 AL'} as Record<string,string>)[label]}</span><b>{formatPrice(value,data?.id)}</b></div>)}</div>{!levelsOnly&&<div className="pad">{view!.scenarios.map(s=><p key={s.key}><b>{s.name}</b> · {s.condition}</p>)}</div>}</>:<p className="pad">取得有效行情後顯示 CDP 觀察價位。</p>}</section>;
}
export function SevenSteps({data}:{data:any}){
 const view=decisionOverview(data),steps=[...view.dimensions.map(d=>({label:d.label==='風險'?'風險檢查':d.label+'觀察',detail:d.reasons[0]||'待補有效資料'})),{label:'資料完整度',detail:`${view.dataCompleteness}%`},{label:'觀察條件',detail:view.scenarios[0]?.condition||'待補有效行情'}];
 return <section className="panel"><div className="panel-head"><h2>七步選好股</h2><span>研究檢核</span></div><ol className="stock-seven-steps">{steps.map(s=><li key={s.label}><b>{s.label}</b><span>{s.detail}</span></li>)}</ol></section>;
}
export function StockEtfEvidence({data}:{data:any}){
 const value=data?.value,funds=value?.funds||[],buy=funds.filter((f:any)=>f.sharesDelta>0),sell=funds.filter((f:any)=>f.sharesDelta<0);
 const resonance=(rows:any[])=>rows.some(f=>f.kind==='active')&&rows.some(f=>f.kind==='passive');
 return <section className="panel"><div className="panel-head"><h2>ETF 個股動向與共振</h2><span>{value?.currentDate&&`持股資料 ${value.currentDate}`}</span></div><div className="pad">{funds.length?<>{resonance(buy)&&<p>主動 + 被動同步加碼</p>}{resonance(sell)&&<p>主動 + 被動同步減碼</p>}<div className="stock-etf-evidence">{funds.map((f:any)=><article key={f.etfCode}><b>{f.etfCode} · {f.kind==='active'?'主動式':'被動式'}</b><span>{f.sharesDelta>0?'加碼方向':f.sharesDelta<0?'減碼方向':'持平'} {formatVolume(Math.abs(f.sharesDelta))} 股</span><small>{f.previousDate} → {f.currentDate}</small></article>)}</div></>:<p>目前沒有可比較的完整 ETF 持股資料。</p>}</div></section>;
}
