export function PeerPeReference({comparison}: {comparison:any}){
 const f=(v:number)=>v.toLocaleString('zh-TW',{maximumFractionDigits:1});
 return <div className="peer-pe-reference"><span>同產業本益比參考</span><div>{!comparison?<span>同業資料載入中</span>:comparison.status==='complete'?<><b>同業 Q1～Q3 {f(comparison.q1)}～{f(comparison.q3)} 倍</b><small>中位數 {f(comparison.median)} 倍 · {comparison.sampleCount} 家可比較同業</small><small>{comparison.comparisonGroup||(comparison.subSector==='待分類'?comparison.primarySector:comparison.subSector)} · {comparison.stale?'最近有效資料':'資料日'} {comparison.dataDate}{comparison.latestDataDate!==comparison.dataDate&&`～${comparison.latestDataDate}`}</small></>:<><b>同業樣本不足</b><small>{comparison.comparisonGroup||'可比較核心業務待確認'} · {comparison.sampleCount} 家有效樣本</small></>}</div></div>;
}
