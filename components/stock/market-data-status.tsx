import {heatmapStatus} from '@/lib/market-display-status';
export function MarketDataStatus({snapshot,dates}:{snapshot:any;dates:any}){
 const status=heatmapStatus(snapshot,dates);
 return <div className="market-data-status"><p className="market-date-line" role="status">{status.label}{status.notice&&<small> · {status.notice}</small>}</p><details><summary>資料狀態</summary><dl>{status.markets.map(m=><div key={m.market}><dt>{m.name}</dt><dd>{m.date||'尚無可信資料'} · {m.completeness==='complete'?'已驗證完整':'部分資料'}{m.count!=null?' · '+m.count+' 筆':''}</dd></div>)}</dl><p>{dates.warning||'依各市場已發布的可信資料顯示。'}</p><p>{snapshot.source}</p>{snapshot.remoteMarket?.verified&&<p>TWSE 原始已驗證快照 {snapshot.remoteMarket.recordCount} 筆；前收日 {snapshot.remoteMarket.referenceProof?.date||'未驗證'}，未知漲跌維持灰色。</p>}{snapshot.upstreamUnavailable&&<p>來源暫不可用，保留已驗證舊資料，未標成最新。</p>}</details></div>;
}
