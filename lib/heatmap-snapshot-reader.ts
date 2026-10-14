import {env} from 'cloudflare:workers';
import {readSnapshot} from './server-snapshot';
import {canonicalMarketRecord} from './canonical-market';
import {validateTrustedRow} from './trusted-market-snapshot';
import {latestCompletedDate} from './data-integrity';
import {assertSnapshotIntegrity} from './data-integrity';
import {assertPublication} from './publication-gate';
import {classificationFor} from './classification-snapshot';
import {matchesIndustry,TAXONOMY_VERSION} from './industry-classification';
import {HEATMAP_UNIVERSE_VERSION,heatmapMarket,heatmapClassification} from './heatmap-universe';

const profileSources={TWSE:'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',TPEx:'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O'};
const memo=new Map<string,any>();let pending:{signature:string;task:Promise<any>}|null=null;
export async function readFullHeatmap(fallback:any){
 const db=(env as any).DB as D1Database;if(!db)return fallback?.data||null;
 const meta=await Promise.all((['TWSE','TPEx'] as const).map(async market=>({market,row:await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? ORDER BY data_date DESC LIMIT 1').bind('official-price-day:'+market+':','official-price-day:'+market+':\uffff').first<any>()})));
 const profiles=(await db.prepare('SELECT key,updated_at FROM data_snapshots WHERE key IN (?,?)').bind('v2:official:TWSE:profile','v2:official:TPEx:profile').all<any>()).results||[];
 let trustedMeta:any[]=[];try{trustedMeta=(await db.prepare("SELECT market,trade_date AS date,MAX(validated_at) AS revision,COUNT(*) AS count FROM trusted_market_snapshot_records WHERE completeness='complete' GROUP BY market,trade_date").all<any>()).results||[];}catch{}
 const signature=JSON.stringify([HEATMAP_UNIVERSE_VERSION,meta,profiles,trustedMeta,fallback?.updatedAt||0]);
 if(memo.has(signature))return memo.get(signature);if(pending?.signature===signature)return pending.task;
 const task=(async()=>{
  // Existing official company caches only: no provider fetch, ETL or D1 writes.
  const company=new Map<string,any>();
  const profileInputs=await Promise.all((['TWSE','TPEx'] as const).map(async market=>({market,stored:await readSnapshot<any>('v2:official:'+market+':profile',true)})));
  for(const {market,stored} of profileInputs){if(!Array.isArray(stored?.data)||stored.data.length>3500)continue;
   for(const raw of stored.data){const symbol=String(raw['公司代號']??raw.SecuritiesCompanyCode??raw.symbol??'');if(!/^\d{4,6}$/.test(symbol)||raw.validation?.valid===false)continue;company.set(market+':'+symbol,{...raw,symbol,mainBusiness:raw['主要經營業務']||raw['主要營業項目']||raw.BusinessScope||null,sourceUrl:profileSources[market],dataDate:new Date(stored.updatedAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})});}
  }
  const stocks:any[]=[],coverage:any={};
  for(const {market,row} of meta){
   let value:any=null,sourceDate:string|null=null,retained=false;
   if(row){const stored=await readSnapshot<any>(row.key,true);try{if(!stored||stored.data.validation?.valid===false||stored.data.validation?.publicationFailed||!Array.isArray(stored.data.rows)||stored.data.rows.length>3000||stored.data.tradeDate!==stored.dataDate)throw Error('HEATMAP_SOURCE_INVALID');assertSnapshotIntegrity(row.key,stored.data,stored.dataDate,null);assertPublication(row.key,stored.data,stored.dataDate,null);value=stored.data;sourceDate=stored.dataDate;}catch{retained=true;}}
   const candidates=trustedMeta.filter(m=>heatmapMarket(m.market)===market).sort((a,b)=>b.count-a.count||b.date.localeCompare(a.date));
   // A newer single-stock reference must not replace a whole-market day.
   const trust=candidates.find(m=>m.date===sourceDate)||(!sourceDate?candidates[0]:null);
   const target=sourceDate||trust?.date||null;const replicas:any[]=[];
   if(trust&&trust.date===target)try{const rows=(await db.prepare("SELECT payload FROM trusted_market_snapshot_records WHERE market=? AND trade_date=? AND completeness='complete' LIMIT 3001").bind(trust.market,trust.date).all<any>()).results||[];if(rows.length<=3000)for(const r of rows)try{const raw=JSON.parse(r.payload);replicas.push(validateTrustedRow({...raw,stale:raw.tradeDate<latestCompletedDate()}));}catch{}}catch{}
   const input=[...(value?.rows||fallback?.data?.stocks?.filter((s:any)=>heatmapMarket(s.market)===market)||[]),...replicas];if(target)sourceDate=target;
   const unique=new Map<string,any>();let rejected=0;
   for(const raw of input){
    const symbol=String(raw.symbol||raw.id||'');if(raw.validation?.valid===false||raw.validation?.publicationFailed||raw.status==='invalid'||!/^\d{4,6}$/.test(symbol)||symbol.startsWith('0'))continue;
    if(heatmapMarket(raw.market||value?.market)!==market){rejected++;continue;}
    const date=raw.tradeDate||raw.dataDate||sourceDate||fallback?.data?.dataDate;
    if(sourceDate&&date!==sourceDate)continue;
    const record=canonicalMarketRecord({...raw,symbol,name:raw.name||symbol,market:market==='TWSE'?'上市':'上櫃',tradeDate:date,turnoverValue:raw.turnoverValue??raw.turnover,changePercent:raw.changePercent??raw.changePct,source:raw.source||value?.source||fallback?.data?.source},{symbol,tradeDate:sourceDate||date});
    if(record.status!=='valid'||!/^(TWSE|TPEx|證交所|櫃買)/i.test(record.source)||!(record.turnoverValue!>0)){rejected++;continue;}
    const c=classificationFor(symbol,company.get(market+':'+symbol)),base=classificationFor(symbol);const fields=['officialSectorCode','primaryIndustry','secondaryIndustries','themes','products','classificationConfidence'];const changed=fields.some(key=>JSON.stringify((c as any)[key])!==JSON.stringify((base as any)[key]));unique.set(symbol,{symbol,name:record.name===symbol?(c.name||c.companyName||record.name):record.name,market:record.market,stale:record.tradeDate<latestCompletedDate(),tradeDate:record.tradeDate,dataDate:record.tradeDate,turnoverValue:record.turnoverValue,changePercent:record.changePercent,status:record.status,source:record.source,...(changed?{officialSector:c.officialSector,officialSectorCode:c.officialSectorCode,primaryIndustry:c.primaryIndustry,secondaryIndustries:c.secondaryIndustries,subIndustry:c.subIndustry,themes:c.themes,products:c.products,classificationConfidence:c.classificationConfidence,classificationStatus:c.classificationStatus,classificationVersion:c.classificationVersion,industryInformationStatus:c.industryInformationStatus,sourceReferences:c.sourceReferences?.map(r=>({url:r.url,kind:r.kind,claims:r.claims,verifiedAt:r.verifiedAt}))}:{})});
   }
   // Do not silently mix dates within a market, even in a retained legacy view.
   const date=sourceDate||[...unique.values()].map(s=>s.tradeDate).sort().at(-1)||null;
   const valid=[...unique.values()].filter(s=>s.tradeDate===date);stocks.push(...valid);
   coverage[market]={date,count:valid.length,rejectedCount:rejected,completeness:valid.length?(rejected||retained||!value?'partial':'complete'):'unavailable',retained:retained||!value,source:value?.source||(replicas.length?'已驗證可信行情紀錄':valid.length?'最近可信熱力圖快照':null)};
  }
  if(!stocks.length)return null;
  stocks.sort((a,b)=>b.turnoverValue-a.turnoverValue||a.symbol.localeCompare(b.symbol));
  const dates=Object.values(coverage).map((c:any)=>c.date).filter(Boolean),mixedDates=new Set(dates).size>1;
  const result={...fallback?.data,stocks,count:stocks.length,unavailableCount:Object.values(coverage).reduce((n:number,c:any)=>n+c.rejectedCount,0),dataDate:dates.sort().at(-1),marketDates:{TWSE:coverage.TWSE.date,TPEx:coverage.TPEx.date},marketCoverage:coverage,mixedDates,universeVersion:HEATMAP_UNIVERSE_VERSION,taxonomyVersion:TAXONOMY_VERSION,marketTurnover:stocks.reduce((n,s)=>n+s.turnoverValue,0),source:'TWSE／TPEx 已發布可信快照',fetchedAt:new Date(Math.max(...meta.map(m=>Number(m.row?.updated_at)||0),fallback?.updatedAt||0)).toISOString(),taxonomyCounts:Object.fromEntries(['fine:散熱／熱管理','fine:PCB','fine:CCL','theme:AI 伺服器'].map(f=>[f,stocks.filter(s=>matchesIndustry(heatmapClassification(s),f)).length]))};
  if(memo.size>=1)memo.delete(memo.keys().next().value!);memo.set(signature,result);return result;
 })();pending={signature,task};try{return await task;}finally{if(pending?.task===task)pending=null;}
}
