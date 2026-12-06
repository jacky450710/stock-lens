import {rememberMarketGood,lastMarketGood} from './market-last-good';
import {personalFinmindAllowed,personalFinmindRows} from './personal-finmind';
import {normalizeFinmindRevenue} from './finmind-fundamentals-normalization';
import {parseOfficialCsv} from './official-market-fundamentals';
import {latestCompletedDate} from './data-integrity';
import {officialPublicRead,officialFundamentalsRead} from './official-public-read';
import {parseMopsRevenue,readRevenueHistory} from './revenue-history';
import {revenueSeries} from './revenue-series';
import {disclosureDate} from './fundamental-normalization';
import {revenueMonths,revenueWindow} from './revenue-window';
const reports=new Map<string,{at:number;bytes:number;task:Promise<any[]>}>();
const safeCode=(e:unknown)=>e instanceof Error&&/^(TimeoutError|AbortError)$/.test(e.name)?'OFFICIAL_PUBLIC_TIMEOUT':e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_REVENUE_UNAVAILABLE';
export function revenueArchiveURL(market:string,month:string){revenueMonths(month);if(!['上市','上櫃'].includes(market))throw Error('REVENUE_MARKET_INVALID');const [y,m]=month.split('-').map(Number);return `https://mopsov.twse.com.tw/nas/t21/${market==='上櫃'?'otc':'sii'}/t21sc03_${y-1911}_${m}_0.html`;}
export async function officialRevenueReport(market:string,month:string){
 const primary=revenueArchiveURL(market,month),hit=reports.get(primary);if(hit&&Date.now()-hit.at<900000)return hit.task;
 const entry={at:Date.now(),bytes:0,task:null as any};
 entry.task=(async()=>{
  try{
   let source=primary,parsed:any[];
   const parse=async(url:string)=>parseMopsRevenue(await officialPublicRead(url,'html',3500),month,true);
   try{parsed=await parse(source);}
   catch(error){
    if(/HTTP_429$/.test(safeCode(error)))throw error;
    source=primary.replace('https://mopsov.twse.com.tw','https://mops.twse.com.tw');
    parsed=await parse(source);
   }
   if(parsed.length>3000)throw Error('MOPS_REVENUE_ROW_LIMIT');
   const rows=new Map<string,any>(),conflicts=new Set<string>(),fetchedAt=new Date().toISOString();
   for(const row of parsed){
    const old=rows.get(row.symbol);
    if(old&&['revenue','priorMonthRevenue','priorYearRevenue'].some(key=>old[key]!==row[key]))conflicts.add(row.symbol);
    else if(!old)rows.set(row.symbol,{...row,market,source,fetchedAt,verified:true});
   }
   for(const symbol of conflicts)rows.delete(symbol);
   const result=[...rows.values()];
   entry.bytes=new TextEncoder().encode(JSON.stringify(result)).byteLength;
   while(reports.size>48||[...reports.values()].reduce((n,e)=>n+e.bytes,0)>8_000_000)reports.delete(reports.keys().next().value!);
   return result;
  }catch(error){reports.delete(primary);throw error;}
 })();
 reports.set(primary,entry);
 while(reports.size>48)reports.delete(reports.keys().next().value!);
 return entry.task;
}
export function normalizeLatestRevenue(raw:unknown,symbol:string,market:string,source:string,today:string){
 const matches=Array.isArray(raw)?raw.filter(r=>String(r?.['公司代號']??r?.Code??r?.SecuritiesCompanyCode).trim()===symbol):[];
 if(matches.length!==1)throw Error('OFFICIAL_REVENUE_SYMBOL_UNAVAILABLE');
 const row=matches[0],asOf=disclosureDate(row['出表日期']??row.ReportDate);
 if(!asOf||asOf>today)throw Error('OFFICIAL_REVENUE_ASOF_INVALID');
 const normalized=revenueSeries([{...row,symbol,market,source,asOfDate:asOf,verified:true,fetchedAt:new Date().toISOString()}])[0];
 if(!normalized||normalized.month>=today.slice(0,7)||!Number.isSafeInteger(normalized.revenue))throw Error('OFFICIAL_REVENUE_MONTH_INVALID');
 return normalized;
}
export async function officialRevenuePage(symbol:string,market:string,anchor?:string,requested?:string[]){
 if(!/^\d{4}$/.test(symbol))throw Error('REVENUE_SYMBOL_INVALID');
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),latestCandidate=revenueMonths(today.slice(0,7),2)[0];
 const key='fund-stock:revenue:'+(market==='上櫃'?'TPEx':'TWSE')+':'+symbol;
 const prior=await lastMarketGood(key,(value:any)=>Array.isArray(value)?revenueSeries(value).filter(row=>
  row.symbol===symbol&&row.market===market&&row.verified===true&&row.source&&Number.isSafeInteger(row.revenue)&&Number.isFinite(Date.parse(row.fetchedAt))):[]);
 const saved=new Map((prior?.value||[]).map(row=>[row.month,row]));
 let publishedRow:any=null;
 if(!anchor&&!(prior&&prior.ageMs<900000&&saved.has(latestCandidate))){
  const otc=market==='上櫃',url=otc?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O':'https://openapi.twse.com.tw/v1/opendata/t187ap05_L';
  try{publishedRow=normalizeLatestRevenue(await officialFundamentalsRead(url),symbol,market,url,today);}
  catch(error){
   if(!/HTTP_429$/.test(safeCode(error))){
    const csv=`https://mopsfin.twse.com.tw/opendata/t187ap05_${otc?'O':'L'}.csv`;
    try{publishedRow=normalizeLatestRevenue(parseOfficialCsv(await officialPublicRead(csv,'csv')),symbol,market,csv,today);}catch{}
   }
  }
 }
 const month=anchor||latestCandidate;
 if(month>latestCandidate||month<revenueMonths(latestCandidate,36)[0])throw Error('REVENUE_ANCHOR_INVALID');
 const expectedMonths=revenueMonths(month);
 // On the initial page return the latest available evidence alongside the month being checked.
 const recent=[...saved.keys(),...(publishedRow?[publishedRow.month]:[])].filter(m=>m!==month&&expectedMonths.includes(m)).sort().slice(-3);
 const pageMonths=requested||(anchor?[month]:[month,...new Set(recent)]);if(!pageMonths.length||pageMonths.length>4||new Set(pageMonths).size!==pageMonths.length||pageMonths.some(m=>!expectedMonths.includes(m)))throw Error('REVENUE_PAGE_INVALID');
 const rows:any[]=[],errors:any[]=[],sourceChecks:any[]=[];let next=0,halt=false;
 await Promise.all(Array.from({length:2},async()=>{while(!halt&&next<pageMonths.length){const m=pageMonths[next++],start=Date.now(),source=revenueArchiveURL(market,m);if(publishedRow?.month===m){rows.push(publishedRow);continue;}if(saved.has(m)&&(requested||prior&&prior.ageMs<900000)){rows.push(saved.get(m));continue;}try{const all=await officialRevenueReport(market,m),row=all.find((r:any)=>r.symbol===symbol);if(!row)throw Error('MOPS_REVENUE_SYMBOL_UNAVAILABLE');rows.push(row);sourceChecks.push({month:m,source:row.source,httpStatus:200,recordCount:all.length,fetchedAt:row.fetchedAt,wallMs:Date.now()-start});}catch(e){const errorCode=safeCode(e);if(/HTTP_429$/.test(errorCode))halt=true;errors.push({month:m,errorCode});sourceChecks.push({month:m,source,errorCode,httpStatus:Number(errorCode.match(/HTTP_(\d{3})/)?.[1])||null,wallMs:Date.now()-start});}}}));
 const fresh=rows.some(row=>row!==saved.get(row.month));
 for(const month of pageMonths)if(!rows.some(row=>row.month===month)&&saved.has(month))rows.push(saved.get(month));
 if(rows.length<pageMonths.length){
  const retained=await readRevenueHistory(symbol).catch(()=>null);
  for(const row of retained?.rows||[]){
   if(!pageMonths.includes(row.month)||row.verified!==true||!row.source||!Number.isFinite(Date.parse(row.fetchedAt||''))||
    rows.some(r=>r.month===row.month)||row.market&&row.market!==market)continue;
   rows.push({...row,market});
  }
 }
 if(errors.length&&personalFinmindAllowed())try{const backup=normalizeFinmindRevenue(await personalFinmindRows('TaiwanStockMonthRevenue',symbol,latestCompletedDate()),symbol);for(const r of backup.rows)if(pageMonths.includes(r.month)&&!rows.some(p=>p.month===r.month)){rows.push({...r,market,verified:true});for(let i=errors.length-1;i>=0;i--)if(errors[i].month===r.month)errors.splice(i,1);sourceChecks.push({month:r.month,source:r.source,status:'validated-provider-or-retained',fetchedAt:r.fetchedAt});}}catch{/* Preserve independently available official rows and explicit missing months. */}
 for(const row of rows)saved.set(row.month,row);
 if(fresh||!prior&&rows.length)await rememberMarketGood(key,[...saved.values()].sort((a,b)=>a.month.localeCompare(b.month)).slice(-24));
 const present=new Set(rows.map(row=>row.month));
 const result={...revenueWindow(rows,symbol,month),market,pageMonths,sourceChecks,errors:errors.filter(e=>!present.has(e.month)),anchorPublished:rows.some(r=>r.month===month),unit:'TWD'};
 console.info(JSON.stringify({event:'official_revenue_page',symbol,market,anchor:month,pageMonths,sourceChecks,errors,rows:rows.map(({month,revenue,priorMonthRevenue,priorYearRevenue})=>({month,revenue,priorMonthRevenue,priorYearRevenue})),persisted:false}));return result;
}
