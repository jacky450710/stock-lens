import officialSnapshot from './data/official-fundamentals-snapshot.json';
import {officialCompanyBusiness} from './official-company-business';
import {officialPeHistory} from './valuation-history';
import {yahooValuation} from './yahoo-valuation-read';
import {officialPublicRead} from './official-public-read';
import {normalizeOnlineRevenue} from './official-analysis-datasets';
import {readOfficialPeerPe} from './official-market-fundamentals';
import {hydrateValuation,officialValuationMetrics} from './fundamental-normalization';
import {env} from 'cloudflare:workers';
import {classifyStock} from './market-themes';
import catalog,{stockIdentity} from './stock-universe';
import {calculatePeerPe,comparablePeers,type PeerPeSample} from './peer-pe';
import {validateDataset} from './dataset-validation';
import {latestCompletedDate} from './data-integrity';
import {readSnapshot} from './server-snapshot';
function identity(symbol:string){const live=stockIdentity(symbol);if(live)return live;for(const market of ['上市','上櫃'] as const){const row:any=officialSnapshot.profiles[market].find((r:any)=>String(r['公司代號']||r.SecuritiesCompanyCode)===symbol);if(row)return {id:symbol,name:String(row['公司簡稱']||row.CompanyAbbreviation||row.CompanyName||row['公司名稱']),market};}return null;}
async function readPeerComparison(symbol:string){
 try{const market=identity(symbol)?.market==='上櫃'?'上櫃':'上市';const value=await readOfficialPeerPe(symbol,market);if(value.sampleCount||value.companyProfile)return value;}catch{/* The existing verified snapshot comparison remains available. */}
 const classification=classifyStock(symbol,null),asOf=latestCompletedDate(),db=(env as any).DB as D1Database|undefined,samples:PeerPeSample[]=[];
 if(!db)throw Error('PEER_STORE_UNAVAILABLE');
 const candidates=new Map<string,any>(),failures=new Map<string,any>();
 const failedKeys=(await db.prepare('SELECT key FROM data_snapshots WHERE key>=? AND key<? LIMIT 3000').bind('validation-failure:valuation:','validation-failure:valuation:\uffff').all<any>()).results||[];
 // Read failure payloads only when a scoped marker actually exists, not one D1 lookup per peer.
 const relevant=new Set<string>();
 const ids=catalog.stocks.filter(s=>s.id!==symbol&&comparablePeers(classification,classifyStock(s.id,null))).map(s=>s.id);
 for(const id of ids)relevant.add('validation-failure:valuation:'+id);for(let i=0;i<failedKeys.length;i+=8)await Promise.all(failedKeys.slice(i,i+8).filter((r:any)=>relevant.has(r.key)).map(async(r:any)=>failures.set(r.key.slice('validation-failure:valuation:'.length),(await readSnapshot<any>(r.key))?.data)));
 for(let i=0;i<ids.length;i+=80){const part=ids.slice(i,i+80),result=await db.prepare(`SELECT v.symbol,v.trade_date,v.payload FROM valuation_snapshots v WHERE v.symbol IN (${part.map(()=>'?').join(',')}) AND v.trade_date=(SELECT MAX(p.trade_date) FROM valuation_snapshots p WHERE p.symbol=v.symbol AND p.trade_date<=?)`).bind(...part,asOf).all<{symbol:string;trade_date:string;payload:string}>();
  for(const row of result.results||[])try{const value=hydrateValuation(JSON.parse(row.payload),row.trade_date);if(value)candidates.set(row.symbol,{value,date:row.trade_date});}catch{}
 }
 // The existing published official array contains verified peers even before any
 // user has visited their stock page. No provider request or per-peer ETL here.
 const idSet=new Set(ids);
 for(const market of ['TWSE','TPEx']){const saved=await readSnapshot<any[]>(`v2:official:${market}:valuation`);if(!Array.isArray(saved?.data))continue;for(const row of saved.data){const id=String(row.Code||row.SecuritiesCompanyCode||row['證券代號']||''),value=officialValuationMetrics(row,market+' official valuation');if(!idSet.has(id)||!value)continue;const date=value.pe.dataDate||value.pb.dataDate;if(!candidates.has(id)||date>candidates.get(id).date)candidates.set(id,{value,date});}}
 for(const [id,{value:v,date}]of candidates){const metric=v.pe,validation=validateDataset('valuation',v),failed=failures.get(id);samples.push({symbol:id,pe:metric?.value??null,eps:v.eps??null,classification:classifyStock(id,null),dataDate:metric?.dataDate||date,source:metric?.source||'',validated:validation.valid&&metric?.validation?.valid!==false,publicationFailed:!!(metric?.validation?.publicationFailed||failed&&!failed.resolvedAt)});}

 return calculatePeerPe(symbol,classification,samples,asOf);
}

/** Fundamentals reuse the bulk tables and signed Reader; no new API or writer. */
export async function readPeerPe(symbol:string){
 const stock=identity(symbol),market=stock?.market==='上櫃'?'上櫃':'上市';
 const comparisonJob=readPeerComparison(symbol),businessJob=officialCompanyBusiness(symbol,market),historyJob=officialPeHistory(symbol,market,stock?.name||symbol);
 const revenueSource=market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O':'https://openapi.twse.com.tw/v1/opendata/t187ap05_L';
 const revenueJob=officialPublicRead(revenueSource).then((raw:unknown)=>normalizeOnlineRevenue(raw,symbol,revenueSource));
 const valuationJob=comparisonJob.then(async(c:any)=>{if(c.valuation?.pe?.value>0)return c.valuation;try{const vendor=await yahooValuation(symbol,market);return {...c.valuation,...vendor,pb:c.valuation?.pb?.value!=null?c.valuation.pb:vendor.pb,yield:c.valuation?.yield?.value!=null?c.valuation.yield:vendor.yield};}catch{return c.valuation||null;}});
 const [comparison,business,history,revenue,valuation]=await Promise.allSettled([comparisonJob,businessJob,historyJob,revenueJob,valuationJob]);
 if(comparison.status==='rejected')throw comparison.reason;const value:any=comparison.value,profile=value.companyProfile;
 const companyProfile=business.status==='fulfilled'&&profile?{...profile,mainBusiness:business.value.mainBusiness,business:business.value.mainBusiness,description:business.value.mainBusiness,industrySourceUrl:profile.sourceUrl,sourceUrl:business.value.sourceUrl,businessEvidence:business.value}:profile;
 return {...value,symbol,market,companyProfile,valuation:valuation.status==='fulfilled'?valuation.value:value.valuation,valuationHistory:history.status==='fulfilled'?history.value:null,latestRevenue:revenue.status==='fulfilled'?revenue.value:null,needsRefresh:!companyProfile?.mainBusiness,detailErrors:[['business',business],['history',history],['revenue',revenue],['valuation',valuation]].flatMap(([dataset,r]:any)=>r.status==='rejected'?[{dataset,errorCode:r.reason instanceof Error&&/^[A-Z0-9_]+$/.test(r.reason.message)?r.reason.message:'PUBLIC_FUNDAMENTAL_UNAVAILABLE'}]:[])};
}
