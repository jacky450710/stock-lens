import {adjustedWindow} from './adjusted-window';
import {readSourceFundamentals} from './fundamental-read-transport';
import {disclosureDate,parseDatedValuations,normalizedCompanyProfile,hydrateValuation} from './fundamental-normalization';
import {readDecisionEtf} from './decision-etf';
import {validateBeforeWrite,markDatasetPublished} from './dataset-publication';
import {validateDataset,type DatasetKind} from './publication-gate';
import {revenueSeries,revenueTrends,readRevenueHistory,refreshRevenueHistory,revenueNeedsRefresh} from './revenue-history';
export {revenueSeries,revenueTrends,readRevenueHistory} from './revenue-history';
import {chineseStockName,visibleIndustry} from './stock-display';
import {refreshInstitutionalHistory,mergeInstitutionalDays} from './institutional-history-store';
import {attachReadyInstitutional} from './institutional-reader';
import {readStockNews} from './stock-news-cache';
import {officialIndustryName} from './market-themes';
import {canonicalFromStock} from './institutional-canonical';
import {stockAnomalySnapshot} from './institutional-anomaly-snapshot';
import {analyzeFlow} from './flow-analysis';
import {env} from 'cloudflare:workers';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {latestCompletedDate} from './data-integrity';
import {analyze,type Bar} from './analysis';
import {adjustDailyBars,type AdjustmentAction} from './timeframes';

export type Dataset<T=unknown>={status:'ready'|'stale'|'building'|'unavailable';source:string|null;dataDate:string|null;stale:boolean;validation?:import('./publication-gate').Validation;errorReason:string|null;value:T|null;fallbackUsed:boolean};
const num=(v:unknown)=>{if(v===null||v===undefined||String(v).trim()===''||/^[-—]+$/.test(String(v)))return null;const n=Number(String(v).replaceAll(',',''));return Number.isFinite(n)?n:null};
export const isoDate=disclosureDate;
export function dataset<T>(value:T|null,source:string|null,dataDate:string|null,errorReason:string|null=null,stale=false,fallbackUsed=false):Dataset<T>{return {value,source,dataDate,errorReason,stale,fallbackUsed,status:value===null?'unavailable':stale?'stale':'ready'}}
export function normalizeValuation(row:any,source:string,latest:string|null,fallbackUsed=false){
 const dataDate=isoDate(row.Date||row.date||row['日期']||row['資料日期']),stale=!dataDate||!!latest&&dataDate<latest;
 return {pe:dataset(num(row.PEratio??row.PriceEarningRatio??row.PER??row['本益比']),source,dataDate,null,stale,fallbackUsed),pb:dataset(num(row.PBratio??row.PriceBookRatio??row.PBR??row['股價淨值比']),source,dataDate,null,stale,fallbackUsed),yield:dataset(num(row.DividendYield??row.YieldRatio??row.dividend_yield??row['殖利率(%)']??row['殖利率']),source,dataDate,null,stale,fallbackUsed)};
}
export function companyProfile(row:any,symbol:string,market:string,source:string){const p=normalizedCompanyProfile(row,symbol,market,source);return {...p,industry:officialIndustryName(row['產業別']||row.IndustryCode)||String(row['產業別']||row.industry||'')}}
export type CorporateAction=AdjustmentAction&{kind:string;revision:string};
export function corporateSeries(raw:Bar[],actions:CorporateAction[]){
 const sorted=[...raw].sort((a,b)=>a.date.localeCompare(b.date));if(!sorted.length)return [];
 const last=sorted.at(-1)!.date,byDate=new Map<string,CorporateAction[]>();
 for(const a of actions){if(a.date>last||!Number.isFinite(a.factor)||a.factor<=0)continue;const group=byDate.get(a.date)||[];if(!group.some(x=>x.kind===a.kind))group.push(a);byDate.set(a.date,group)}
 const valid=[...byDate.values()].flatMap(group=>{const composite=group.find(x=>x.kind==='ex_rights_dividend');if(composite)return [composite];return group});
 return adjustDailyBars(sorted,valid);
}
export function actionFromReference(r:any,kind:string,source:string):CorporateAction|null{const date=isoDate(r.date||r.Date||r['除權息日期']),beforePrice=num(r.before_price??r.beforePrice??r['除權息前收盤價']),afterPrice=num(r.after_price??r.afterPrice??r['除權息參考價']);if(!date||!beforePrice||!afterPrice||beforePrice<=0||afterPrice<=0)return null;return {date,beforePrice,afterPrice,factor:afterPrice/beforePrice,kind,source,revision:JSON.stringify([date,beforePrice,afterPrice,kind])}}
const headers={Accept:'application/json','User-Agent':'StockLensV2/2.0'};
const inflight=new Map<string,Promise<any>>();
async function json(url:string){const r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error(`HTTP_${r.status}`);const j=await r.json();if(j.status&&j.status!==200)throw Error('PROVIDER_UNAVAILABLE');return j}
async function fm(dataset:string,symbol:string,start:string){const u=new URL('https://api.finmindtrade.com/api/v4/data');u.search=new URLSearchParams({dataset,data_id:symbol,start_date:start}).toString();const token=(env as any).FINMIND_TOKEN;const r=await fetch(u,{headers:{...headers,...(token?{Authorization:`Bearer ${token}`}:{})},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`FINMIND_HTTP_${r.status}`);const j=await r.json();if(j.status!==200||!Array.isArray(j.data))throw Error('FINMIND_UNAVAILABLE');return j.data}
async function official(symbol:string,market:string,kind:'valuation'|'profile'|'revenue'){
 const listed=market!=='上櫃',host=listed?'https://openapi.twse.com.tw/v1/':'https://www.tpex.org.tw/openapi/v1/';
 const path=kind==='valuation'?(listed?'exchangeReport/BWIBBU_ALL':'tpex_mainboard_peratio_analysis'):kind==='profile'?(listed?'opendata/t187ap03_L':'mopsfin_t187ap03_O'):(listed?'opendata/t187ap05_L':'mopsfin_t187ap05_O');
 const key=`v2:official:${listed?'TWSE':'TPEx'}:${kind}`,hit=await readSnapshot<any[]>(key);
 let rows=hit?.data;if(!rows||Date.now()-(hit?.updatedAt||0)>3600000||kind==='valuation'&&!rows.some(r=>isoDate(r.Date||r.date||r['日期']))){try{const requested=latestCompletedDate(),j=kind==='valuation'&&listed?parseDatedValuations(await json('https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date='+requested.replaceAll('-','')+'&selectType=ALL&response=json'),requested):await json(host+path);if(!Array.isArray(j))throw Error('OFFICIAL_SCHEMA_INVALID');rows=j;await writeSnapshot(key,j,kind==='valuation'?isoDate(j[0]?.Date||j[0]?.date)||null:null)}catch(e){if(!rows)throw e}}
 return {row:rows.find(r=>String(r.Code||r['證券代號']||r['公司代號']||r.SecuritiesCompanyCode)==symbol),source:listed?'TWSE / MOPS':'TPEx / MOPS'};
}
async function actionsFor(symbol:string,market:string,raw:Bar[]){
 const suffix=market==='上櫃'?'TWO':'TW',start=raw[0].date;
 // Read corporate events, never an external adjusted-price series.
 const url=`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}.${suffix}?period1=${Math.floor(new Date(start+'T00:00:00Z').getTime()/1000)}&period2=${Math.floor(Date.now()/1000)}&interval=1d&events=div%2Csplits`;
 const settled=await Promise.allSettled([fm('TaiwanStockDividendResult',symbol,start),fm('TaiwanStockCapitalReductionReferencePrice',symbol,start),json(url)]);
 const actions:CorporateAction[]=[];const errors:string[]=[];
 settled.slice(0,2).forEach((r,i)=>{if(r.status==='fulfilled'){for(const row of r.value as any[]){const a=actionFromReference(row,i?'capital_reduction':'ex_rights_dividend',`FinMind ${i?'TaiwanStockCapitalReductionReferencePrice':'TaiwanStockDividendResult'}`);if(a)actions.push(a)}}else errors.push(i?'capital_actions_unavailable':'dividend_actions_unavailable')});
 const yahoo=settled[2];let eventCoverage=false;
 if(yahoo.status==='fulfilled'){const r=(yahoo.value as any)?.chart?.result?.[0];if(r?.meta?.symbol!==`${symbol}.${suffix}`)throw Error('CORPORATE_ACTION_SYMBOL_MISMATCH');eventCoverage=Array.isArray(r.timestamp)&&r.timestamp.length>0&&r.timestamp.some((t:number)=>new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})>=raw.at(-1)!.date)&&r.timestamp.some((t:number)=>new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})<=raw[0].date);if(!eventCoverage)throw Error('CORPORATE_EVENT_COVERAGE_UNVERIFIED');for(const [kind,events] of Object.entries(r.events||{})){for(const event of Object.values(events as any) as any[]){const date=new Date(event.date*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),previous=raw.filter(b=>b.date<date).at(-1);if(!previous)continue;const factor=kind==='splits'?num(event.denominator)!/num(event.numerator)!:(previous.close-Number(event.amount))/previous.close;if(!Number.isFinite(factor)||factor<=0)throw Error('INVALID_CORPORATE_ACTION_FACTOR');actions.push({date,beforePrice:previous.close,afterPrice:previous.close*factor,factor,kind:kind==='splits'?'split_reverse_split_par_value':'cash_dividend',source:'Yahoo Finance corporate events',revision:JSON.stringify(event)})}}}else errors.push('split_events_unavailable');
 // A validated corporate-events response is a usable independent fallback.
 // Provider quota failures must not veto another complete events source.
 if(!eventCoverage)throw Error('CORPORATE_ACTION_COVERAGE_INCOMPLETE: '+errors.join(', '));
 return actions.sort((a,b)=>a.date.localeCompare(b.date));
}
function binding(){const db=(env as any).DB as D1Database|undefined;if(!db)throw Error('D1_UNAVAILABLE');return db}
export async function readAdjusted(symbol:string){const r=await binding().prepare('SELECT trade_date AS date,open,high,low,close,volume,adjustment_factor AS adjustmentFactor,corporate_action_revision AS corporateActionRevision,source FROM adjusted_price_history WHERE symbol=? ORDER BY trade_date').bind(symbol).all();return r.results as any[]}
export async function persistPrices(symbol:string,raw:Bar[],actions:CorporateAction[]){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(actions)));const revision=Array.from(new Uint8Array(hash)).map(v=>v.toString(16).padStart(2,'0')).join('');const adjusted=corporateSeries(raw,actions),db=binding(),updated=new Date().toISOString();await validateBeforeWrite('adjustedPrice',symbol,{adjusted,revision},{raw});for(let i=0;i<adjusted.length;i+=40)await db.batch(adjusted.slice(i,i+40).map(b=>db.prepare('INSERT INTO adjusted_price_history (symbol,trade_date,open,high,low,close,volume,adjustment_factor,corporate_action_revision,source,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,trade_date) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume,adjustment_factor=excluded.adjustment_factor,corporate_action_revision=excluded.corporate_action_revision,source=excluded.source,updated_at=excluded.updated_at').bind(symbol,b.date,b.open,b.high,b.low,b.close,b.volume,b.adjustmentFactor,revision,'raw OHLC + corporate actions',updated)));await markDatasetPublished('adjustedPrice',symbol);return {adjusted,revision,actions,technical:adjusted.length?analyze(adjusted,symbol,'day','adjusted'):null}}
const adjustedInflight=new Map<string,Promise<any>>();
export async function refreshAdjusted(base:any){
 const id=String(base.id);if(adjustedInflight.has(id))return adjustedInflight.get(id);
 const task=(async()=>{if(!base.bars?.length)throw Error('RAW_PRICE_UNAVAILABLE');const actions=await actionsFor(id,base.market,base.bars);const value=await persistPrices(id,base.bars,actions);await writeSnapshot(`corporate-actions:${id}`,{symbol:id,actions,revision:value.revision,coverageStart:base.bars[0].date,coverageEnd:base.bars.at(-1).date},base.bars.at(-1).date);const saved=(await readSnapshot<any>(`v2:detail:${id}`))?.data||{};await writeSnapshot(`v2:detail:${id}`,{...saved,datasets:{...saved.datasets,adjustedPrice:dataset(value,'persisted adjusted daily history',base.bars.at(-1).date)}},base.bars.at(-1).date);return value})().finally(()=>adjustedInflight.delete(id));adjustedInflight.set(id,task);return task;
}
export async function refreshDetail(base:any){const id=base.id,key=`v2:detail:${id}`;if(inflight.has(id))return inflight.get(id);const task=(async()=>{
 let previous=(await readSnapshot<any>(key))?.data||{};const latest=base.bars?.at(-1)?.date||null,start=new Date(Date.now()-3*366*86400000).toISOString().slice(0,10),ds:any={...previous.datasets};
 const jobs=[async()=>{let v;try{const o=await official(id,base.market,'valuation');if(!o.row)throw Error('OFFICIAL_NO_VALUATION');v=normalizeValuation(o.row,o.source,latest);if(!validateDataset('valuation',v).valid)throw Error('OFFICIAL_NO_VALUES')}catch{const rows=await fm('TaiwanStockPER',id,new Date(Date.now()-45*86400000).toISOString().slice(0,10));if(!rows.length)throw Error('VALUATION_UNAVAILABLE');v=normalizeValuation(rows.sort((a:any,b:any)=>a.date.localeCompare(b.date)).at(-1),'FinMind TaiwanStockPER',latest,true)}for(const metric of ['pe','pb','yield'] as const){if(v[metric].value===null&&previous.datasets?.valuation?.value?.[metric]?.value!==null&&previous.datasets?.valuation?.value?.[metric]?.value!==undefined)v[metric]={...previous.datasets.valuation.value[metric],stale:true,status:'stale',fallbackUsed:true}}const date=v.pe.dataDate||v.pb.dataDate||v.yield.dataDate;await validateBeforeWrite('valuation',id,v);await binding().prepare('INSERT INTO valuation_snapshots (symbol,trade_date,payload,updated_at) VALUES (?,?,?,?) ON CONFLICT(symbol,trade_date) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(id,date||'',JSON.stringify(v),Date.now()).run();await markDatasetPublished('valuation',id);return dataset(v,'valuation snapshot',date,null,Object.values(v).some((x:any)=>x.stale))},
 async()=>{const history=await refreshRevenueHistory({id,market:base.market});const last=history.rows.at(-1);return dataset({rows:history.rows,...revenueTrends(history.rows)},history.source,last?.month||null,history.errorReason,!!history.errorReason,history.source?.startsWith('FinMind')||false)},
 async()=>{const o=await official(id,base.market,'profile');if(!o.row)throw Error('COMPANY_PROFILE_UNAVAILABLE');const p=companyProfile(o.row,id,base.market,o.source);if(!p.name||!p.business&&!p.industry)throw Error('COMPANY_PROFILE_INCOMPLETE');await binding().prepare('INSERT INTO company_profiles (symbol,payload,source,data_date,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET payload=excluded.payload,source=excluded.source,data_date=excluded.data_date,updated_at=excluded.updated_at').bind(id,JSON.stringify(p),p.source,p.dataDate,Date.now()).run();return {...dataset(p,p.source,p.dataDate),updatedAt:new Date().toISOString()}},
 async()=>{if(!base.bars?.length)throw Error('RAW_PRICE_UNAVAILABLE');const p=await refreshAdjusted(base);return dataset(p,'D1 raw OHLC + corporate actions',latest)},
 async()=>{const history=await refreshInstitutionalHistory(base),fresh=await attachReadyInstitutional(base);if(!fresh.institutionalHistoryDays)throw Error(history.errorReason||'INSTITUTIONAL_HISTORY_UNAVAILABLE');return dataset({flowAnalysis:fresh.flowAnalysis,anomaly:fresh.institutionalAnomaly,records:fresh.institutionalAnomalies,days:fresh.institutionalHistory,calendarDates:fresh.institutionalCalendar,historyDays:fresh.institutionalHistoryDays,unit:'shares'},fresh.institutionalSource,fresh.institutionalDataDate,history.errorReason||null,!!history.errorReason||fresh.institutionalDataDate<latest)}];
 const names=['valuation','revenue','companyProfile','adjustedPrice','institutional'],results=await Promise.allSettled(jobs.map(f=>f()));results.forEach((r,i)=>{const name=names[i];if(r.status==='fulfilled')ds[name]=r.value;else {const reason=r.reason instanceof Error?r.reason.message:'DATASET_UNAVAILABLE';ds[name]=previous.datasets?.[name]?.value?{...previous.datasets[name],stale:true,status:'stale',errorReason:reason}:dataset(null,null,null,reason)}});
 ds.rawPrice=dataset(base.bars||null,base.source,latest);ds.technical=dataset(base.bars?.length?analyze(base.bars,id):null,'raw OHLC',latest);if(!ds.institutional)ds.institutional=dataset(null,null,null,'INSTITUTIONAL_NOT_READY');
 const data={datasets:ds,market:base.market,updatedAt:Date.now()};await writeSnapshot(key,data,latest);return data;
 })().finally(()=>inflight.delete(id));inflight.set(id,task);return task}
export async function detailSnapshot(base:any,options:{sharedRead?:boolean}={}){
 const [saved,fresh,news,storedAdjusted,storedRevenue,etfDecisionFlow]=await Promise.all([readSnapshot<any>(`v2:detail:${base.id}`),attachReadyInstitutional(base).catch(()=>base),readStockNews(base.id).catch(()=>({news:[],status:'unavailable',stale:true,needsRefresh:false,errorReason:'NEWS_READ_UNAVAILABLE'})),readAdjusted(base.id).catch(()=>[]),readRevenueHistory(base.id).catch(()=>({rows:[],source:null,updatedAt:0})),readDecisionEtf(String(base.id),base.bars?.at(-1)?.date||null).catch(()=>null)]);
 const ds:any={...Object.fromEntries(['rawPrice','adjustedPrice','technical','institutional','valuation','revenue','companyProfile'].map(k=>[k,dataset(null,null,null,'SNAPSHOT_NOT_READY')])),...saved?.data?.datasets};
 const latest=base.bars?.at(-1)?.date||null;
 // The tables are authoritative published stores too, not just v2:detail JSON.
 const [valuationRow,profileRow,officialProfiles]=await Promise.all([
  Promise.resolve().then(()=>binding().prepare('SELECT trade_date,payload FROM valuation_snapshots WHERE symbol=? AND trade_date<=? ORDER BY trade_date DESC LIMIT 1').bind(String(base.id),latestCompletedDate()).first<any>()).catch(()=>null),
  Promise.resolve().then(()=>binding().prepare('SELECT payload,source,data_date,updated_at FROM company_profiles WHERE symbol=?').bind(String(base.id)).first<any>()).catch(()=>null),
  ds.companyProfile?.value?Promise.resolve(null):readSnapshot<any[]>(`v2:official:${base.market==='上櫃'?'TPEx':'TWSE'}:profile`)
 ]);
 if(valuationRow)try{const v=hydrateValuation(JSON.parse(valuationRow.payload),valuationRow.trade_date),validation=validateDataset('valuation',v);if(v&&validation.valid&&(!ds.valuation?.value||valuationRow.trade_date>=(ds.valuation.dataDate||'')))ds.valuation={...dataset(v,'validated valuation store',valuationRow.trade_date,null,!!latest&&valuationRow.trade_date<latest),validation};}catch{}
 let profile:any=null;
 if(profileRow)try{const raw=JSON.parse(profileRow.payload);if(raw.symbol===String(base.id)&&raw.validation?.valid!==false&&!raw.validation?.publicationFailed)profile=companyProfile({...raw,dataDate:raw.dataDate||profileRow.data_date},String(base.id),base.market,profileRow.source);}catch{}
 if(!profile&&!ds.companyProfile?.value&&Array.isArray(officialProfiles?.data)){const row=officialProfiles.data.find((r:any)=>String(r['公司代號']||r.SecuritiesCompanyCode||r.Code)===String(base.id));if(row)profile=companyProfile(row,String(base.id),base.market,base.market==='上櫃'?'TPEx / MOPS':'TWSE / MOPS');}
 if(profile&&(profile.business||profile.industry)&&(!ds.companyProfile?.value||!ds.companyProfile.value.business||(profile.dataDate||'')>=(ds.companyProfile.dataDate||'')))ds.companyProfile={...dataset(profile,profile.source,profile.dataDate),updatedAt:profileRow?.updated_at?new Date(profileRow.updated_at).toISOString():null};
 let upstreamStatus:string|null=null;
 if(options.sharedRead&&(env as any).PREMIUM_DATA_UPSTREAM)try{const shared=await readSourceFundamentals(String(base.id));for(const key of ['valuation','revenue','companyProfile']){const incoming=shared.datasets?.[key],current=ds[key];if(!incoming?.value||incoming.validation?.valid===false||incoming.validation?.publicationFailed)continue;if(key!=='companyProfile'&&!validateDataset(key as DatasetKind,incoming.value,{symbol:String(base.id)}).valid)continue;if(!current?.value||(incoming.dataDate||'')>=(current.dataDate||''))ds[key]=incoming;}upstreamStatus='trusted-source';}catch{upstreamStatus='source_unavailable_retained_local';}
 const v=ds.valuation?.value,p=ds.companyProfile?.value;
 const retainedInstitutional=ds.institutional?.value;
 const institutionalDays=mergeInstitutionalDays(retainedInstitutional?.days||[],fresh.institutionalHistory||[]);
 const institutionalCalendar=[...new Set<string>([...(retainedInstitutional?.calendarVerified===true?retainedInstitutional.calendarDates||[]:[]),...(fresh.institutionalCalendarVerified===true?fresh.institutionalCalendar||[]:[])])].sort();
 const calendarVerified=retainedInstitutional?.calendarVerified===true||fresh.institutionalCalendarVerified===true;
 const flow=institutionalDays.length?analyzeFlow(base.bars||[],base.chips||[],fresh.institutionalSource||ds.institutional?.source,new Date(),institutionalDays,calendarVerified?institutionalCalendar:undefined):fresh.flowAnalysis;
 const historyDays=institutionalDays.filter(d=>[d.foreign,d.trust,d.dealer,d.total].every(Number.isFinite)).length;
 const institutionalDate=flow?.displayDate||ds.institutional?.dataDate||base.institutionalDataDate||null;
 if(flow?.latestInvestors?.some((g:any)=>g.net!==null))ds.institutional=dataset({...retainedInstitutional,flowAnalysis:flow,days:institutionalDays,calendarDates:institutionalCalendar,calendarVerified,historyDays,unit:'shares',anomaly:fresh.institutionalAnomaly||retainedInstitutional?.anomaly,records:fresh.institutionalAnomalies||retainedInstitutional?.records},fresh.institutionalSource||ds.institutional?.source,institutionalDate,ds.institutional?.errorReason||null,!!latest&&institutionalDate<latest);
 const raw=base.bars||[],window=adjustedWindow(raw,{adjusted:storedAdjusted},String(base.id),base.market),adjusted=window?.adjusted||null;
 if(window)ds.adjustedPrice=dataset({adjusted,revision:window.revision},'persisted adjusted daily history',window.through,null,!window.validation.complete);
 const needsRevenueRefresh=await revenueNeedsRefresh(String(base.id),storedRevenue).catch(()=>true);
 const revenue=revenueSeries([...storedRevenue.rows,...(ds.revenue?.value?.rows||[])]).slice(-36);
 if(revenue.length)ds.revenue=dataset({...ds.revenue?.value,rows:revenue,...revenueTrends(revenue)},revenue.at(-1)?.source||ds.revenue?.source||storedRevenue.source,revenue.at(-1).month,ds.revenue?.errorReason||null,!!ds.revenue?.stale,!!ds.revenue?.fallbackUsed);
 const response:any={...base,fundamentalSourceStatus:upstreamStatus,marketDate:latest,institutionalDate,valuationDate:ds.valuation?.dataDate||null,revenueMonth:ds.revenue?.dataDate||null,companyProfileUpdatedAt:ds.companyProfile?.updatedAt||null,
 datasets:{...ds,technical:dataset(base.analysis||(base.bars?.length?analyze(base.bars,base.id):null),'raw OHLC',latest),rawPrice:dataset(base.bars||null,base.source,latest,base.rawPriceStale?'PRICE_SOURCE_REFRESH_FAILED':null,!!base.rawPriceStale),adjustedPrice:adjusted?ds.adjustedPrice:{...dataset(null,null,null,ds.adjustedPrice?.errorReason||'ADJUSTED_PRICE_BUILDING'),status:'building'},news:{...dataset(news,'news snapshot',news.news?.[0]?.publishedAt?.slice(0,10)||null,news.errorReason||null,news.stale),status:news.status}},
 flowAnalysis:flow||base.flowAnalysis,institutionalHistoryDays:historyDays,institutionalDataDate:institutionalDate,institutionalAnomaly:fresh.institutionalAnomaly||ds.institutional?.value?.anomaly||base.institutionalAnomaly,institutionalAnomalies:fresh.institutionalAnomalies||ds.institutional?.value?.records||base.institutionalAnomalies,
 per:v?{date:v.pe?.dataDate||v.pb?.dataDate,PER:v.pe?.value??null,PBR:v.pb?.value??null,dividend_yield:v.yield?.value??null}:null,valuation:v||null,revenue:ds.revenue?.value?.rows||[],revenueHistory:ds.revenue?.value?.rows||[],needsRevenueRefresh,revenueTrends:ds.revenue?.value?revenueTrends(ds.revenue.value.rows):null,company:p||null,name:chineseStockName(String(base.id),p?.name,base.name),industry:visibleIndustry(p?.industry||base.industry),secondaryPending:false,adjustedBars:adjusted,adjustmentVersion:ds.adjustedPrice?.value?.revision||null,news:news.news,newsSnapshot:news,needsInstitutionalRefresh:historyDays<40||institutionalDate!==latest,
 needsDetailRefresh:needsRevenueRefresh||!saved||Date.now()-saved.updatedAt>3600000||!adjusted||Object.values(ds).some((d:any)=>d?.status==='unavailable')};
 const kinds:DatasetKind[]=['rawPrice','adjustedPrice','institutional','valuation','revenue'];
 const failures=await Promise.all(kinds.map(kind=>readSnapshot<any>(`validation-failure:${kind}:${base.id}`)));
 const marketFailures=await Promise.all(kinds.map(kind=>readSnapshot<any>(`validation-failure:${kind}:market`)));
 const snapshotFailures=await Promise.all([readSnapshot<any>(`publication-failure:stock:${base.id}`),readSnapshot<any>(`publication-failure:v2:detail:${base.id}`)]);
 // A rejected candidate never became current. Keep independently validated
 // retained datasets usable, but partial/stale. An aggregate detail failure
 // must not invalidate unrelated revenue or valuation table publications.
 const applies=(f:any)=>!!f&&!f.resolvedAt&&(!/:(TWSE|TPEx):/.test(f.snapshotKey||'')||(f.snapshotKey||'').includes(':'+(base.market==='上櫃'?'TPEx':'TWSE')+':'));
 kinds.forEach((kind,i)=>{const d=response.datasets[kind],latestAttemptFailed=applies(failures[i]?.data)||applies(marketFailures[i]?.data)||(kind==='rawPrice'&&applies(snapshotFailures[0]?.data));const validation=validateDataset(kind,d.value,{symbol:String(base.id),market:base.market,raw:kind==='adjustedPrice'&&window?window.raw:raw});if(kind==='adjustedPrice'&&window)Object.assign(validation,window.validation);if(latestAttemptFailed&&validation.valid){d.stale=true;d.status='stale';d.errorReason=d.errorReason||'LATEST_CANDIDATE_REJECTED_RETAINED_TRUSTED';}d.latestAttemptFailed=latestAttemptFailed;d.validation={...validation,complete:validation.complete&&!latestAttemptFailed,ratio:latestAttemptFailed?Math.min(.5,validation.ratio):validation.ratio,publicationFailed:d.value!=null&&!validation.valid};});
 response.detailPublicationWarning=applies(snapshotFailures[1]?.data)?{status:'latest_candidate_rejected',reason:'DETAIL_PUBLICATION_REJECTED',retainedTrustedData:true}:null;
 response.etfDecisionFlow=etfDecisionFlow;
 return response;
}
export async function persistedHistory(id:string,build=false){const base=(await readSnapshot<any>(`stock:${id}`))?.data;if(!base?.bars?.length)throw Error('RAW_PRICE_UNAVAILABLE');let d=await detailSnapshot(base);if(build&&!d.adjustedBars){await refreshAdjusted(base);d=await detailSnapshot(base)}return {symbol:id,raw:base.bars,adjusted:d.adjustedBars,adjustmentStatus:d.adjustedBars?'VALIDATED':'BUILDING',adjustmentSource:'D1 raw OHLC + corporate actions',adjustmentVersion:d.adjustmentVersion,latestDataDate:base.bars.at(-1)?.date,warnings:d.adjustedBars?[]:['還原 K 正在建立，目前先顯示一般 K']}}
