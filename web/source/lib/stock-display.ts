import catalog from './data/stocks.json';
export function chineseStockName(symbol:string,...names:unknown[]){
 const entry=catalog.stocks.find(s=>s.id===symbol);
 return [entry?.name,...names,entry?.fullName].find(n=>typeof n==='string'&&/[\u3400-\u9fff]/.test(n)) as string||symbol;
}
export function visibleIndustry(industry:unknown){return typeof industry==='string'&&industry.trim()&&!/未取得|未判定|unavailable|unknown/i.test(industry)?industry:null;}
