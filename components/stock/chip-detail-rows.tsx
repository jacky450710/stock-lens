const fmt=(value:any,digits=0)=>typeof value==='number'&&Number.isFinite(value)?value.toLocaleString('zh-TW',{maximumFractionDigits:digits,minimumFractionDigits:digits}):'—';
const signed=(value:any,scale=1)=>typeof value==='number'&&Number.isFinite(value)?`${value>0?'+':''}${fmt(value/scale,0)}`:'—';

export function ChipDetailRows({data}:any){
 if(!data?.margin&&!data?.foreign&&!data?.lending)return <div className="footnote">融資融券、外資持股與借券資料目前未回傳；不以推估值代替。</div>;
 const m=data.margin,f=data.foreign,l=data.lending;
 return <details className="chip-more"><summary>其他個股籌碼</summary><div className="rows">
  <div><span>融資餘額<small>{m?.date||'未取得'} · 日增減 {signed(m?.financeChange)} 張</small></span><b>{m?`${fmt(m.financeBalance)} 張`:'—'}</b></div>
  <div><span>融券餘額<small>{m?.date||'未取得'} · 日增減 {signed(m?.shortChange)} 張</small></span><b>{m?`${fmt(m.shortBalance)} 張`:'—'}</b></div>
  <div><span>券資比<small>融券餘額 ÷ 融資餘額</small></span><b>{m?.shortFinanceRatio===null||m?.shortFinanceRatio===undefined?'—':`${fmt(m.shortFinanceRatio,2)}%`}</b></div>
  <div><span>外資持股<small>{f?.date||'未取得'} · 日增減 {signed(f?.change,1000)} 張</small></span><b>{f?.ratio===null||f?.ratio===undefined?'—':`${fmt(f.ratio,2)}%`}</b></div>
  <div><span>借券成交<small>{l?.date||'未取得'} · {l?.transactions||0} 筆</small></span><b>{l?`${fmt(l.volume)} 張`:'—'}</b></div>
  <div><span>借券平均費率<small>依當日成交量加權</small></span><b>{l?.averageFee===null||l?.averageFee===undefined?'—':`${fmt(l.averageFee,2)}%`}</b></div>
 </div><div className="footnote">來源：{data.source}。融資、融券與借券變化不等於主力方向；分點與集中度需授權資料，未取得時不推估。</div></details>;
}
