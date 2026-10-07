import {readSnapshot,writeSnapshot} from './server-snapshot';
import bootstrap from './data/etf-universe-official.json';
import {EtfMaster,taipeiToday,validateUniverse} from './etf-model';
export const TWSE_ETF_MASTER='https://www.twse.com.tw/zh/ETFortune/ajaxProductsResult';
export const TPEX_SCHEMA='https://www.tpex.org.tw/openapi/swagger.json';
export type Universe={market:'TWSE'|'TPEx';rows:EtfMaster[];fetchedAt:string;source:string};
export async function etfJson(url:string,headers:Record<string,string>={}){const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'StockLens/2.0',...headers},cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error(`ETF_SOURCE_HTTP_${response.status}`);return response.json()}
const category=(code:string)=>code.endsWith('D')||code.endsWith('B')?'債券型':code.endsWith('T')?'多資產':code.endsWith('U')?'期貨型':code.endsWith('L')?'槓桿型':code.endsWith('R')?'反向型':'股票型';
export function normalizeMaster(rows:any[],market:Universe['market'],source:string,fetchedAt:string,activeCodes?:Set<string>,passiveCodes?:Set<string>):EtfMaster[]{
 return rows.flatMap(r=>{const code=String(r.stockNo||r.SecuritiesCompanyCode||r.SecuritiesCode||r.Code||r['證券代號']||r['基金代號']||'').trim(),name=String(r.stockName||r.SecuritiesCompanyName||r.SecuritiesName||r.Name||r['證券簡稱']||r['基金名稱']||'').trim(),issuer=String(r.issuer||r.Issuer||r['發行人']||r['投信公司名稱']||''),listingDate=String(r.listingDate||r.ListingDate||r['上櫃日期']||'').replaceAll('.','-').replaceAll('/','-');
  if(!/^00\d{2,4}[A-Z]?$/.test(code)||!name||!issuer||listingDate&&listingDate>taipeiToday()||/終止|下市|下櫃/.test(String(r.status||r.Status||'')))return [];
  let kind:'active'|'passive';if(activeCodes?.has(code))kind='active';else if(passiveCodes?.has(code))kind='passive';else if(activeCodes||passiveCodes)throw Error('ETF_OFFICIAL_CLASSIFICATION_MISSING');else kind=/[AD]$/.test(code)?'active':'passive';
  return [{etfCode:code,etfName:name,issuer,kind,listedMarket:market,category:category(code),benchmark:r.indexName||r.Benchmark||r['標的指數']||null,strategy:r.strategy||r['投資策略']||null,status:'listed' as const,listingDate:listingDate||null,source,fetchedAt}];
 });
}
async function twseMaster():Promise<Universe>{
 const [all,a,p]=await Promise.all([etfJson(TWSE_ETF_MASTER),etfJson(TWSE_ETF_MASTER+'?managerType=Active'),etfJson(TWSE_ETF_MASTER+'?managerType=Passive')]);
 if([all,a,p].some(j=>j.status!=='success'||!Array.isArray(j.data)))throw Error('ETF_TWSE_MASTER_INVALID');
 const active=new Set<string>(a.data.map((r:any)=>r.stockNo)),passive=new Set<string>(p.data.map((r:any)=>r.stockNo));if([...active].some(c=>passive.has(c)))throw Error('ETF_CLASSIFICATION_CONFLICT');
 const fetchedAt=new Date().toISOString();return {market:'TWSE',rows:normalizeMaster(all.data,'TWSE',TWSE_ETF_MASTER,fetchedAt,active,passive),source:TWSE_ETF_MASTER,fetchedAt};
}
async function tpexMaster():Promise<Universe>{
 // Discover the official endpoint from its schema; never invent an API route or classify ordinary stocks as ETFs.
 const schema=await etfJson(TPEX_SCHEMA),candidates=Object.entries(schema.paths||{}).filter(([,v]:any)=>v.get&&/ETF/.test(JSON.stringify(v.get))&&/基本資料|商品資訊|基金基本|基金發行資料/.test(JSON.stringify(v.get)));
 if(!candidates.length)throw Error('ETF_TPEX_MASTER_ENDPOINT_UNAVAILABLE');
 for(const [path] of candidates){if(!/^\/[^?#]+$/.test(path))continue;const source='https://www.tpex.org.tw/openapi'+path,raw=await etfJson(source),fetchedAt=new Date().toISOString(),rows=normalizeMaster(Array.isArray(raw)?raw:raw.data||[],'TPEx',source,fetchedAt);if(rows.length)return {market:'TPEx',rows,source,fetchedAt}}
 throw Error('ETF_TPEX_MASTER_UNAVAILABLE');
}
let pending:Promise<any>|null=null;
export async function readUniverse(){const markets=await Promise.all(['TWSE','TPEx'].map(m=>readSnapshot<Universe>('etf:universe:'+m)));return markets.flatMap(r=>r?.data?.rows||[])}
export async function bootstrapUniverse(){if((await readUniverse()).length)return;const captured=Date.parse(bootstrap.fetchedAt);if(Date.now()-captured>7*86400000) return;
 const value:Universe={market:'TWSE',source:bootstrap.source,fetchedAt:bootstrap.fetchedAt,rows:normalizeMaster(bootstrap.data,'TWSE',bootstrap.source,bootstrap.fetchedAt,new Set(bootstrap.activeCodes),new Set(bootstrap.passiveCodes))};validateUniverse(value);await writeSnapshot('etf:universe:TWSE',value,new Date(bootstrap.fetchedAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}));
}
export function refreshUniverse(force=false):Promise<any>{if(pending)return pending;pending=(async()=>{const outcomes=[];for(const [market,fetcher]of [['TWSE',twseMaster],['TPEx',tpexMaster]] as const){const old=await readSnapshot<Universe>('etf:universe:'+market),failed=await readSnapshot<any>('etf:refresh:universe:'+market);if(!force&&failed&&Date.now()-failed.updatedAt<3600000&&(!old||failed.updatedAt>old.updatedAt)){outcomes.push({market,status:'unavailable',reason:failed.data.reason});continue}if(!force&&old&&Date.now()-Date.parse(old.data.fetchedAt)<24*3600000){outcomes.push({market,status:'cached'});continue}try{const value=await fetcher();validateUniverse(value);await writeSnapshot('etf:universe:'+market,value,taipeiToday());outcomes.push({market,status:'ready',count:value.rows.length})}catch(e){const reason=e instanceof Error?e.message:'ETF_MASTER_FAILED';await writeSnapshot('etf:refresh:universe:'+market,{market,reason,checkedAt:new Date().toISOString()},null);outcomes.push({market,status:'unavailable',reason})}}return outcomes})().finally(()=>pending=null);return pending}
