import catalog from './data/stocks.json';
// Ordinary Taiwan shares only. Listed ETFs, depositary receipts and overseas
// identifiers never acquire a Taiwan-lot unit just because they contain digits.
const ordinary=new Set(catalog.stocks.filter(s=>/^[1-8]\d{3}$/.test(s.id)&&['上市','上櫃'].includes(s.market)).map(s=>s.id));
export const isTaiwanOrdinaryShare=(symbol:string)=>ordinary.has(String(symbol));
export function formatEtfQuantity(value:unknown,symbol:string,signed=false){
 if(typeof value!=='number'||!Number.isFinite(value))return '—';
 const unit=isTaiwanOrdinaryShare(symbol)?'張':'股',n=unit==='張'?value/1000:value;
 const magnitude=Math.abs(n),tiny=magnitude>0&&magnitude<.001;
 const text=tiny?'<0.001':magnitude.toLocaleString('zh-TW',{maximumFractionDigits:3});
 return (n<0?'−':signed&&n>0?'+':'')+text+' '+unit;
}
export function hasEtfChange(row:any){return row?.comparable!==false&&row?.direction!=='unverified'&&typeof row?.sharesDelta==='number'&&Number.isFinite(row.sharesDelta)&&row.sharesDelta!==0;}
export function etfVisibleRows(rows:any[],side:'changes'|'buy'|'sell'|'all'='changes'){
 return rows.filter(r=>side==='all'||hasEtfChange(r)&&(side==='changes'||side==='buy'&&r.sharesDelta>0||side==='sell'&&r.sharesDelta<0));
}
export const ETF_OBSERVATION_NOTICE='本區統計以 Stock Lens 精選熱門 ETF 為範圍，並非全市場 ETF 資金流向。加減碼依已驗證持股資料的前後期差異計算，僅代表持股變化，不等同實際交易買賣紀錄。';
