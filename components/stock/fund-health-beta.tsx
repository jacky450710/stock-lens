import type {FlowAnalysis} from '@/lib/flow-analysis';

export function priceInstitutionLabel(flow:FlowAnalysis){
 if(flow.quoteDate!==flow.displayDate)return '行情與法人日期不同，暫不判讀';
 if(flow.provisional)return '盤中行情，等待收盤確認';
 if(flow.net===null||flow.pct===null)return '資料不足，暫不判讀';
 if(flow.net===0||flow.pct===0)return '價格或法人方向中性';
 return flow.net>0?(flow.pct>0?'資金價格共振':'法人承接 / 價格尚未同步'):(flow.pct>0?'價格強但法人偏賣':'資金價格共弱');
}
export const formatInstitutionalLots=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?`${n>0?'+':n<0?'-':''}${Math.round(Math.abs(n)/1000).toLocaleString('zh-TW')} 張`:'資料不足';
const signed=formatInstitutionalLots;
export function FundHealthBeta({flow,records=[]}:{flow:FlowAnalysis;records?:any[]}){
 const today=[...flow.latestInvestors,{label:'三大法人',net:flow.net}];
 return <><section className="panel" aria-label="資金體檢 Beta">
  <div className="panel-head"><h2>資金體檢 Beta</h2><span>法人日 {flow.displayDate||'未取得'}</span></div>
  <h3>{flow.quoteDate===flow.displayDate?'今日法人方向':'最新法人方向'}</h3><div className="rows">{today.map(g=><div key={g.label}><span>{g.label}</span><b className={g.net!==null&&g.net>0?'red':g.net!==null&&g.net<0?'green':''}>{signed(g.net)}</b></div>)}</div>
  {flow.quoteDate===flow.displayDate&&<><h3>價格 × 法人</h3><p>{priceInstitutionLabel(flow)}</p><p className="footnote">行情日 {flow.quoteDate} · 法人日 {flow.displayDate}。方向描述，不代表買賣建議。</p></>}
 </section></>;
}
