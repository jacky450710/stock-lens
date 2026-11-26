export type Stock={id:string,name:string,fullName:string,market:string};
export const isEtfSymbol=(value:string)=>/^00\d{2,4}[A-Z]?$/.test(value);
export const isStockSymbol=(value:string)=>/^\d{4,6}$/.test(value)||isEtfSymbol(value);
export const catalogSources=[
 {url:'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',market:'上市'},
 {url:'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',market:'上市'},
 {url:'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',market:'上櫃'}
];
export const normalize=(s:string)=>s.normalize('NFKC').replace(/臺/g,'台').replace(/\s+/g,'').toUpperCase();
export function parseStocks(rows:any[],market:string):Stock[]{return rows.map(r=>({id:String(r.Code||r['公司代號']||r.SecuritiesCompanyCode||'').trim(),name:String(r.Name||r['公司簡稱']||r.CompanyAbbreviation||'').trim(),fullName:String(r['公司名稱']||r.CompanyName||r.Name||'').trim(),market})).filter(r=>isStockSymbol(r.id)&&r.name)}
export function matches(stocks:Stock[],q:string){const key=normalize(q);if(!key)return [];return stocks.filter(s=>[s.id,s.name,s.fullName].some(v=>normalize(v).includes(key))).sort((a,b)=>{const rank=(s:Stock)=>[s.id,s.name,s.fullName].some(v=>normalize(v)===key)?0:normalize(s.id).startsWith(key)||normalize(s.name).startsWith(key)?1:2;return rank(a)-rank(b)||a.id.localeCompare(b.id)})}
export function resolve(stocks:Stock[],q:string):{id?:string,error?:string}{const key=normalize(q);const chosen=q.normalize('NFKC').match(/^([0-9A-Z]{4,7})\s+/i);if(chosen&&stocks.some(s=>s.id===chosen[1]&&normalize(q)===normalize(s.id+s.name)))return {id:chosen[1]};if(!key)return {error:'請輸入股號或股名。'};if(isStockSymbol(key))return {id:key};const found=matches(stocks,key),exact=found.filter(s=>[s.name,s.fullName].some(v=>normalize(v)===key));if(exact.length===1)return {id:exact[0].id};if(found.length===1)return {id:found[0].id};return {error:found.length?'有多檔股票符合，請從建議清單選擇股號與名稱。':'找不到符合的股票，請換個名稱或直接輸入股號。'}}
