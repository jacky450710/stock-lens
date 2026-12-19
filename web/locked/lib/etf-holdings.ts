import {productionEtfGate,etfPriority,isHotEtf,ETF_PRIORITY_CODES,HOT_ETF_CONFIG} from './etf-production-universe';
import {nextEtfRetry} from './etf-retry-policy';
import {ETF_ADAPTER_VERSION,etfSourceMapping,fetchIssuerReports,SourceAttempt} from './etf-issuers';
import {env} from 'cloudflare:workers';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {bootstrapUniverse,etfJson,readUniverse,refreshUniverse} from './etf-universe';
import {aggregateEtfPairs} from './etf-resonance';
import type {ActionCoverage} from './etf-model';
import {EtfKind,EtfMaster,FullHoldings,HoldingsPair,holdingChanges,stockResonance,taipeiToday,validateHoldings,validatePair} from './etf-model';
export type {EtfKind} from './etf-model';
async function providerHtml(response:Response){
 const bytes=await response.arrayBuffer(),prefix=new TextDecoder().decode(bytes.slice(0,4096));
 const charset=(response.headers.get('Content-Type')+' '+prefix).match(/charset\s*=\s*["']?([a-z0-9_-]+)/i)?.[1]||'utf-8';
 return new TextDecoder(charset).decode(bytes);
}
const plain=(s:string)=>s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<button[\s\S]*?<\/button>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const number=(s:string)=>s.trim()?Number(s.replace(/[,%\s]/g,'').replace(/[−–]/g,'-')):NaN;
const reportDate=(text:string)=>{const m=text.match(/(?:成分股資料基準日|持股資料基準日|資料日期|持股日期)\s*[:：]?\s*(\d{3,4})[\/.年-](\d{1,2})[\/.月-](\d{1,2})/);return m?`${+m[1]<1911?+m[1]+1911:+m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`:null};
// Compatibility parser is not evidence of a complete report and is never published on its own.
export function parseEtfHoldings(html:string){const text=plain(html),rows:any[]=[],re=/(\d{4,6})\s+([^\d]{1,28}?)\s+([\d,]+)\s+([\d.]+)\s*%?\s+([+−–-]?\s*[\d,]+)/g;let m;while((m=re.exec(text))){if(!rows.some(r=>r.id===m![1]))rows.push({id:m[1],name:m[2].trim(),shares:number(m[3]),weight:number(m[4]),delta:number(m[5])})}return {rows,dataDate:reportDate(text)}}
const issuerDomains:[RegExp,RegExp][]=[[/元大/,/\.(yuanta|yuantafunds)\.com(?:\.tw)?$/],[/統一/,/\.ezmoney\.com\.tw$/],[/國泰/,/\.cathaysite\.com\.tw$/],[/富邦/,/\.fubon\.com|\.fubonasset\.com\.tw$/],[/野村/,/\.nomurafunds\.com\.tw$/],[/復華/,/\.fhtrust\.com\.tw$/],[/群益/,/\.capitalfund\.com\.tw$/],[/台新/,/\.taishinfunds\.com\.tw$/],[/中信|中國信託/,/\.ctbcinvestments\.com\.tw$/],[/凱基/,/\.kgi\.com\.tw$/],[/安聯/,/\.allianzgi\.com$/],[/永豐/,/\.sitc\.com\.tw$/],[/兆豐/,/\.megafunds\.com\.tw$/],[/第一金/,/\.fsitc\.com\.tw$/]];
export function parseFullHoldingsHtml(html:string,fund:EtfMaster,source:string):FullHoldings{
 const text=plain(html),heading=plain(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||text.slice(0,800));if(!heading.includes(fund.etfCode))throw Error('ETF_REPORT_IDENTITY_UNVERIFIED');
 const dataDate=reportDate(text);if(!dataDate)throw Error('ETF_REPORT_DATE_MISSING');
 const expectedCount=Number(text.match(/成分股\s*[（(]\s*(\d+)\s*檔/)?.[1])||null;
 const reportedEquityWeight=number(text.match(/股票權重\s*([\d.]+)%/)?.[1]||'')||null;
 let officialSource:string|null=null;
 for(const m of html.matchAll(/官方來源[\s\S]{0,120}?href=["'](https:[^"']+)["']/gi)){try{const host='.'+new URL(m[1]).hostname;if(issuerDomains.some(([issuer,domain])=>issuer.test(fund.issuer)&&domain.test(host)))officialSource=m[1]}catch{/* Unverified URLs are not source evidence. */}}
 if(/官方來源/.test(text)&&!officialSource)throw Error('ETF_ISSUER_EVIDENCE_MISSING');
 const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(m=>m[1]);const table=tables.find(t=>/持有股數/.test(plain(t))&&/股票代號/.test(plain(t)));if(!table)throw Error('ETF_FULL_TABLE_MISSING');
 const rows=[];for(const tr of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){const cells=[...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>plain(m[1]));if(cells.length<4||!/^\d{4,6}$/.test(cells[0]))continue;rows.push({id:cells[0],name:cells[1].replace(new RegExp('\\s*'+cells[0]+'$'),'').trim(),shares:number(cells[2]),weight:number(cells[3])})}
 const report:FullHoldings={etfCode:fund.etfCode,dataDate,source,officialSource,scope:'all-equity-holdings',coverageEvidence:'declared-full-report-count',expectedCount,reportedEquityWeight,rows,completeness:expectedCount?'complete':'partial',fetchedAt:new Date().toISOString()};validateHoldings(report);return report;
}
// MoneyDJ's explicitly labelled all-holdings page contains its full table in the
// initial document. Do not use Basic0007 (top holdings), pagination fragments or PCF deltas.
export function parseMoneyDjFull(html:string,fund:EtfMaster,source:string):FullHoldings{
 const text=plain(html);if(!text.includes(fund.etfCode+'.TW')||!text.includes('全部持股'))throw Error('ETF_FULL_TABLE_CONTRACT_INVALID');
 const dataDate=reportDate(text);if(!dataDate)throw Error('ETF_REPORT_DATE_MISSING');
 const tables=[...html.matchAll(/<table\b(?=[^>]*class=["'][^"']*\bdatalist\b)[^>]*>([\s\S]*?)<\/table>/gi)].map(m=>m[1]);
 const table=tables.find(t=>/投資比例/.test(plain(t))&&/持有股數/.test(plain(t)));if(!table)throw Error('ETF_FULL_TABLE_MISSING');
 const rows=[];let rawCount=0;
 for(const tr of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=[...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>plain(m[1]));if(cells.length<3||/個股名稱/.test(cells[0])&&/投資比例/.test(cells[1]))continue;
  rawCount++;if(/[（(][^）)]*\.(?:TF|TO)[）)]$/.test(cells[0]))continue;if(/期貨|期權|現金|保證金|其他資產|債券|^(?:新台幣|美元|歐元|日圓|人民幣|港幣)(?:[（(]|$)/.test(cells[0]))continue;const match=cells[0].match(/^(.+?)\s*[（(]([A-Z0-9.\-]+)\.(TW|TWO|US|JP|HK|KS|SS|SZ|LN|L|GR|DE|FP|PA|SW|AS)[）)]$/i);
  if(!match){if(/期貨|現金|保證金|其他資產|債券/.test(cells[0]))continue;throw Error('ETF_HOLDING_SYMBOL_UNRESOLVED:'+cells[0].slice(0,80))}
  rows.push({id:match[2].toUpperCase()+(/^(TW|TWO)$/i.test(match[3])?'':'.'+match[3].toUpperCase()),name:match[1].trim(),weight:number(cells[1]),shares:number(cells[2])});
 }
 const pages=Number(text.match(/頁次\s*[:：]?\s*\d+\s*\/\s*(\d+)/)?.[1]);
 if(pages&&(rawCount<=(pages-1)*20||rawCount>pages*20))throw Error('ETF_HOLDING_COUNT_MISMATCH');
 if(/載入更多|下一頁載入/.test(plain(table)))throw Error('ETF_FULL_TABLE_INCOMPLETE');
 const report:FullHoldings={etfCode:fund.etfCode,dataDate,source,officialSource:null,scope:'all-equity-holdings',coverageEvidence:'publisher-full-table-contract',expectedCount:rows.length,reportedEquityWeight:null,rows,completeness:'complete',fetchedAt:new Date().toISOString()};validateHoldings(report);return report;
}
export function normalizeFugleReports(payload:any,fund:EtfMaster):FullHoldings[]{
 if(payload.symbol!==fund.etfCode||!Array.isArray(payload.data))throw Error('ETF_PROVIDER_IDENTITY_INVALID');
 return payload.data.map((d:any)=>{if(!Array.isArray(d.components)||!d.components.length)throw Error('ETF_PROVIDER_COMPONENTS_EMPTY');const report:FullHoldings={etfCode:fund.etfCode,dataDate:d.date,source:`https://api.fugle.tw/marketdata/v1.0/stock/ownership/etf-holdings/${fund.etfCode}`,officialSource:null,scope:'all-equity-holdings',coverageEvidence:'provider-full-components-contract',expectedCount:d.components.length,reportedEquityWeight:null,rows:d.components.map((r:any)=>({id:r.symbol,name:r.name,shares:r.quantity,weight:r.weight})),completeness:'complete',fetchedAt:new Date().toISOString()};validateHoldings(report);return report}).sort((a:FullHoldings,b:FullHoldings)=>a.dataDate.localeCompare(b.dataDate));
}
export async function publishEtfReports(fund:EtfMaster,reports:FullHoldings[]){
 if(!reports.length)throw Error('ETF_REPORTS_EMPTY');const key='etf:holdings:'+fund.etfCode,storedOld=(await readSnapshot<HoldingsPair>(key))?.data;let old:HoldingsPair|undefined,quarantineReason:string|null=null;try{if(storedOld){validatePair(storedOld);old=storedOld}}catch(e){quarantineReason=e instanceof Error?e.message:'ETF_OLD_PAIR_INVALID';}
 if(new Set(reports.map(r=>r.dataDate)).size!==reports.length)throw Error('ETF_DUPLICATE_REPORT_DATE');
 for(const r of reports){validateHoldings(r);if(r.etfCode!==fund.etfCode)throw Error('ETF_IDENTITY_MISMATCH')}
 if(storedOld&&quarantineReason){
  const recoveryDb=(env as any).DB as D1Database|undefined;if(!recoveryDb)throw Error('ETF_DB_UNAVAILABLE');
  const pointer=await readSnapshot<HoldingsPair>(key);if(!pointer)throw Error('ETF_QUARANTINE_READ_FAILED');
  // Only a rejected legacy pair may lose its invalid date fence. Preserve the
  // complete original generation in diagnostics before conditional metadata repair.
  await writeSnapshot('etf:quarantine:'+fund.etfCode+':'+pointer.updatedAt,{key,reason:quarantineReason,original:pointer,quarantinedAt:new Date().toISOString()},null);
  const repaired=await recoveryDb.prepare('UPDATE data_snapshots SET data_date=NULL WHERE key=? AND payload=? AND data_date IS ?').bind(key,pointer.generation,pointer.dataDate).run();
  if(repaired.meta.changes!==1)throw Error('ETF_QUARANTINE_CONCURRENT_WRITE');
 }

 const byDate=new Map<string,FullHoldings>();for(const r of [old?.previous,old?.current,...reports])if(r){try{validateHoldings(r);byDate.set(r.dataDate,r)}catch{/* Retain legacy bytes for diagnostics, quarantine unverified report dates. */}}
 const sorted=[...byDate.values()].sort((a,b)=>a.dataDate.localeCompare(b.dataDate)),current=sorted.at(-1)!;
 if(old&&reports.every(r=>r.dataDate<old.current.dataDate)&&old.previous&&sorted.at(-2)!.dataDate<=old.previous.dataDate)throw Error('ETF_SOURCE_DATE_REGRESSION');
 const pair:HoldingsPair={etfCode:fund.etfCode,current,previous:sorted.at(-2)||null};validatePair(pair,old);await writeSnapshot(key,pair,current.dataDate);
 // Mirror only after the atomic publication gate accepts it. Trusted snapshot remains the read authority.
 const db=(env as any).DB as D1Database|undefined;if(db)await db.batch(sorted.map(report=>db.prepare('INSERT INTO etf_holdings_reports (etf_code,data_date,source,completeness,payload,fetched_at) VALUES (?,?,?,?,?,?) ON CONFLICT(etf_code,data_date) DO UPDATE SET source=excluded.source,payload=excluded.payload,fetched_at=excluded.fetched_at WHERE excluded.fetched_at>=etf_holdings_reports.fetched_at').bind(fund.etfCode,report.dataDate,report.source,'complete',JSON.stringify(report),report.fetchedAt)));
 return pair;
}
const inflight=new Map<string,Promise<any>>();
export async function refreshFund(fund:EtfMaster,force=false){const key=fund.etfCode;if(inflight.has(key))return inflight.get(key);const task=(async()=>{
 const last=await readSnapshot<any>('etf:refresh:fund:'+key);if(!force&&last?.data.adapterVersion===ETF_ADAPTER_VERSION&&Date.now()-last.updatedAt<3600000)return last.data;
 const dbLease=(env as any).DB as D1Database|undefined,leaseToken=crypto.randomUUID(),leaseId='fund:'+key,leaseNow=Date.now();
 if(dbLease){const lease=await dbLease.prepare("INSERT INTO etf_backfill_jobs (id,lease_token,lease_until,payload) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until WHERE etf_backfill_jobs.lease_until<=? RETURNING lease_token").bind(leaseId,leaseToken,leaseNow+120000,'{}',leaseNow).first<any>();if(lease?.lease_token!==leaseToken)return {...last?.data,etfCode:key,status:'already-running'};}
 try{
 const stored=(await readSnapshot<HoldingsPair>('etf:holdings:'+key))?.data;let old:HoldingsPair|undefined;try{if(stored){validatePair(stored);old=stored}}catch{/* Unverified legacy dates are not trusted analysis input. */}
 if(HOT_ETF_CONFIG.previousOnlyBootstrap&&old?.previous&&last?.data.adapterVersion!==ETF_ADAPTER_VERSION){const retained={...(last?.data||{etfCode:key,completeness:'complete',reason:null,source:old.current.source,currentCount:old.current.rows.length,previousCount:old.previous.rows.length,lastSuccessfulDate:old.current.dataDate}),adapterVersion:ETF_ADAPTER_VERSION,upgradeValidatedAt:new Date().toISOString()};await writeSnapshot('etf:refresh:fund:'+key,retained,null);return retained;}
 let completeness='unavailable',reason:string|null=null,source:string|null=null;const attempts:SourceAttempt[]=[];
 try{
  const official=await fetchIssuerReports(fund,!old?.previous,old?.current);attempts.push(...official.attempts);
  const byDate=new Map<string,FullHoldings>();for(const r of official.reports)byDate.set(r.dataDate,r);
  // A verified secondary full report may fill a missing date, never replace official same-day holdings.
  if(byDate.size<2&&!old?.previous){
   const apiKey=(env as any).FUGLE_API_KEY;
   if(apiKey){const to=taipeiToday(),from=new Date(Date.now()-30*86400000).toISOString().slice(0,10),u=`https://api.fugle.tw/marketdata/v1.0/stock/ownership/etf-holdings/${key}?from=${from}&to=${to}&sort=asc`;
    try{for(const r of normalizeFugleReports(await etfJson(u,{'X-API-KEY':apiKey}),fund))if(!byDate.has(r.dataDate))byDate.set(r.dataDate,r)}catch(e){attempts.push({adapter:'fugle',source:u,stage:'parse',status:'failed',httpStatus:null,reason:e instanceof Error?e.message:'ETF_SOURCE_FAILURE',dataDate:null,count:null})}}
  }
  if(!byDate.size||!old?.current&&!old?.previous&&byDate.size<2){
   const urls=[`https://www.moneydj.com/ETF/X/Basic/Basic0007B.xdjhtm?etfid=${key}.TW`];
   await Promise.all(urls.map(async(u,i)=>{const attempt:SourceAttempt={adapter:'moneydj',source:u,stage:'http',status:'failed',httpStatus:null,reason:null,dataDate:null,count:null};attempts.push(attempt);try{const r=await fetch(u,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'Mozilla/5.0 StockLens/2.0'},cache:'no-store'});attempt.httpStatus=r.status;if(!r.ok)throw Error('ETF_SOURCE_HTTP_'+r.status);attempt.stage='parse';const parsed=parseMoneyDjFull(await providerHtml(r),fund,u);attempt.stage='validation';validateHoldings(parsed);attempt.status='success';attempt.count=parsed.rows.length;attempt.dataDate=parsed.dataDate;if(!byDate.has(parsed.dataDate))byDate.set(parsed.dataDate,parsed)}catch(e){attempt.reason=e instanceof Error?e.message:'ETF_SOURCE_FAILURE'}}));
  }
  // Even if an official issuer fails tonight, retained complete reports remain the authority.
  if(!byDate.size)throw Error(attempts.map(a=>a.reason).filter(Boolean).join('; ')||'ETF_PROVIDER_FAILURE');
  // Do not downgrade an official report on the same date to a secondary publisher.
  for(const retained of [old?.current,old?.previous])if(retained?.officialSource&&byDate.get(retained.dataDate)&&!byDate.get(retained.dataDate)!.officialSource)byDate.set(retained.dataDate,retained);
  const pair=await publishEtfReports(fund,[...byDate.values()]);completeness='complete';source=pair.current.source;
  if(![...byDate.values()].some(r=>r.dataDate===pair.current.dataDate))reason='ETF_CURRENT_FETCH_FAILED';else if(!pair.previous)reason='ETF_PREVIOUS_FULL_REPORT_MISSING';
 }catch(e){reason=e instanceof Error?e.message:'ETF_PROVIDER_FAILURE';completeness=/COUNT|WEIGHT|FULL|EVIDENCE|TABLE|HOLDING_INVALID/.test(reason)?'partial':'unavailable';await writeSnapshot('publication-failure:etf:holdings:'+key,{snapshotKey:'etf:holdings:'+key,reason,occurredAt:Date.now(),dataDate:null},null)}
 const trusted=(await readSnapshot<HoldingsPair>('etf:holdings:'+key))?.data;
 const caughtUp=completeness==='complete'&&!!trusted?.previous&&trusted.current.dataDate>=taipeiToday(),nextRetry=caughtUp?null:nextEtfRetry();
 const status={nextRetry,etfCode:key,completeness,reason,source:source||trusted?.current.source||null,checkedAt:new Date().toISOString(),adapterVersion:ETF_ADAPTER_VERSION,
  mapping:etfSourceMapping(fund),attempts,currentFetchStatus:completeness==='complete'&&!reason?'success':'failed',previousFetchStatus:trusted?.previous?'complete':'missing',currentCount:trusted?.current.rows.length??null,expectedCount:trusted?.current.expectedCount??null,previousCount:trusted?.previous?.rows.length??null,lastSuccessfulDate:trusted?.current.dataDate||null,lastSuccessAt:trusted?.current.fetchedAt||null};
 await writeSnapshot('etf:refresh:fund:'+key,status,null);if(dbLease)await dbLease.prepare('INSERT INTO etf_backfill_jobs (id,lease_token,lease_until,payload) VALUES (?,?,0,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').bind('previous-source:'+key,'',JSON.stringify({code:key,checkedAt:status.checkedAt,attempts:attempts.map(a=>({source:a.source,requestedDate:a.requestedDate,status:a.status,reason:a.reason,dataDate:a.dataDate,count:a.count,responseEvidence:a.responseEvidence}))})).run();
 const db=(env as any).DB as D1Database|undefined;if(db){await db.prepare('INSERT INTO etf_refresh_status (etf_code,completeness,reason,checked_at,source) VALUES (?,?,?,?,?) ON CONFLICT(etf_code) DO UPDATE SET completeness=excluded.completeness,reason=excluded.reason,checked_at=excluded.checked_at,source=excluded.source WHERE excluded.checked_at>=etf_refresh_status.checked_at').bind(key,completeness,reason,status.checkedAt,status.source).run();
  await db.batch([
   db.prepare('INSERT INTO etf_source_status (etf_code,adapter,mapping,payload,checked_at,last_success_at,next_retry) VALUES (?,?,?,?,?,?,?) ON CONFLICT(etf_code) DO UPDATE SET adapter=excluded.adapter,mapping=excluded.mapping,payload=excluded.payload,checked_at=excluded.checked_at,last_success_at=COALESCE(excluded.last_success_at,etf_source_status.last_success_at),next_retry=excluded.next_retry').bind(key,status.mapping.adapter,JSON.stringify(status.mapping),JSON.stringify(status),status.checkedAt,status.lastSuccessAt,nextRetry),
   db.prepare('INSERT INTO etf_retry_queue (etf_code,target_date,attempts,next_retry,last_reason,status,updated_at) VALUES (?,?,1,?,?,?,?) ON CONFLICT(etf_code) DO UPDATE SET target_date=excluded.target_date,attempts=etf_retry_queue.attempts+1,next_retry=excluded.next_retry,last_reason=excluded.last_reason,status=excluded.status,updated_at=excluded.updated_at').bind(key,taipeiToday(),nextRetry,reason,caughtUp?'complete':'retry',status.checkedAt)
  ]);}
 if(db&&(reason||completeness!=='complete'))await db.prepare('DELETE FROM production_etf_universe WHERE etf_code=?').bind(key).run();
 return status;
 }finally{if(dbLease)await dbLease.prepare('UPDATE etf_backfill_jobs SET lease_until=0 WHERE id=? AND lease_token=?').bind(leaseId,leaseToken).run()}
 })().finally(()=>inflight.delete(key));inflight.set(key,task);return task}
export async function readEtf(kind:EtfKind,selected?:string,symbol?:string,period?:string,includeDecisionPairs=false,options:{readOnly?:boolean}={}){
 const masters=(await readUniverse()).filter(f=>isHotEtf(f.etfCode));if(!masters.length)return null;
 const db=(env as any).DB as D1Database|undefined;
 const [reportRows,healthRows]=db?await Promise.all([db.prepare(`SELECT etf_code,payload FROM (SELECT etf_code,payload,data_date,ROW_NUMBER() OVER (PARTITION BY etf_code ORDER BY data_date DESC) AS rn FROM etf_holdings_reports WHERE etf_code IN (${ETF_PRIORITY_CODES.map(()=>'?').join(',')})) WHERE rn<=2 ORDER BY data_date DESC`).bind(...ETF_PRIORITY_CODES).all<any>(),db.prepare('SELECT etf_code,completeness,reason,checked_at FROM etf_refresh_status').all<any>()]):[{results:[]},{results:[]}];
 const reports=new Map<string,FullHoldings[]>();for(const row of reportRows.results||[]){try{const parsed=JSON.parse(row.payload),list=reports.get(row.etf_code)||[];validateHoldings(parsed);list.push(parsed);reports.set(row.etf_code,list)}catch{/* Corrupt mirrors cannot enter a ranking. */}}
 const healthMap=new Map((healthRows.results||[]).map((r:any)=>[r.etf_code,r]));
 const all=masters.map(fund=>{const rows=(reports.get(fund.etfCode)||[]).sort((a,b)=>b.dataDate.localeCompare(a.dataDate)).slice(0,2),health:any=healthMap.get(fund.etfCode),candidate:HoldingsPair|null=rows.length?{etfCode:fund.etfCode,current:rows[0],previous:rows[1]||null}:null;let pair:HoldingsPair|null=null;try{if(candidate){validatePair(candidate);pair=candidate}}catch{/* Unvalidated pairs are excluded. */}const stale=!!pair&&(health?.reason||Date.now()-Date.parse(pair.current.fetchedAt)>48*3600000);return {fund,pair,stale:!!stale,completeness:pair?'complete':health?.completeness||'unavailable',reason:health?.reason||null}});
 const pairCandidates=all.filter(x=>x.pair?.previous);
 // Reuse verified corporate-event snapshots without touching the market data core.
 const ids=[...new Set(pairCandidates.flatMap(x=>[...x.pair!.current.rows,...x.pair!.previous!.rows].map(r=>r.id)))],actions:Record<string,ActionCoverage>={};
 if(db&&ids.length){
  for(let i=0;i<ids.length;i+=80){
   const keys=ids.slice(i,i+80).map(id=>'corporate-actions:'+id);
   const result=await db.prepare(`SELECT key FROM data_snapshots WHERE key IN (${keys.map(()=>'?').join(',')})`).bind(...keys).all<any>();
   const rows=result.results||[];
   // The read-only decision audit must not serialize one D1 request per holding.
   // Same trusted snapshots and normalization; bound concurrency to eight reads.
   for(let offset=0;offset<rows.length;offset+=includeDecisionPairs?8:1){await Promise.all(rows.slice(offset,offset+(includeDecisionPairs?8:1)).map(async row=>{
    const id=row.key.slice('corporate-actions:'.length),snapshot=(await readSnapshot<any>(row.key))?.data;
    if(snapshot?.symbol!==id)return;
    actions[id]={start:snapshot.coverageStart,end:snapshot.coverageEnd,verified:true,actions:(snapshot.actions||[]).map((a:any)=>({date:a.date,kind:a.kind,source:a.source,revision:a.revision,shareMultiplier:a.kind==='split_reverse_split_par_value'&&Number.isFinite(a.factor)&&a.factor>0?1/a.factor:undefined}))};
   }));}
  }
 }
 const assessed=all.map(x=>({...x,gate:productionEtfGate(x.fund,x.pair,healthMap.get(x.fund.etfCode) as any,actions)}));
 const eligible=assessed.filter(x=>x.gate.pass),chosen=eligible.find(x=>x.fund.etfCode===selected);
 const funds=eligible.map(x=>({...x.fund,completeness:'complete',pairStatus:'complete',dataDate:x.pair!.current.dataDate,previousDate:x.pair!.previous!.dataDate,canRank:true,stale:false,source:x.pair!.current.source,currentCount:x.pair!.current.rows.length,previousCount:x.pair!.previous!.rows.length})).sort((a,b)=>etfPriority(a.etfCode)-etfPriority(b.etfCode)||a.etfCode.localeCompare(b.etfCode));
 // Only derived eligibility is removed. Trusted reports and retry candidates are never deleted.
 if(db&&!includeDecisionPairs&&!options.readOnly){
  const [storedPool,storedExclusions]=await Promise.all([db.prepare('SELECT * FROM production_etf_universe').all<any>(),db.prepare('SELECT * FROM etf_pool_exclusions').all<any>()]);
  const existing=new Map((storedPool.results||[]).map((x:any)=>[x.etf_code,x])),excluded=new Map((storedExclusions.results||[]).map((x:any)=>[x.etf_code,x])),statements:any[]=[],checkedAt=new Date().toISOString();
  for(const x of assessed){const code=x.fund.etfCode,p=x.pair,old:any=existing.get(code),ex:any=excluded.get(code);
   if(x.gate.pass){
    if(ex)statements.push(db.prepare('DELETE FROM etf_pool_exclusions WHERE etf_code=?').bind(code));
    if(!old||old.current_date!==p!.current.dataDate||old.previous_date!==p!.previous!.dataDate||old.validated_at!==p!.current.fetchedAt||old.etf_name!==x.fund.etfName)statements.push(db.prepare("INSERT INTO production_etf_universe (etf_code,etf_name,kind,current_date,previous_date,current_count,previous_count,pair_status,source,validated_at) VALUES (?,?,?,?,?,?,?,'complete',?,?) ON CONFLICT(etf_code) DO UPDATE SET etf_name=excluded.etf_name,kind=excluded.kind,current_date=excluded.current_date,previous_date=excluded.previous_date,current_count=excluded.current_count,previous_count=excluded.previous_count,source=excluded.source,validated_at=excluded.validated_at").bind(code,x.fund.etfName,x.fund.kind,p!.current.dataDate,p!.previous!.dataDate,p!.current.rows.length,p!.previous!.rows.length,p!.current.source,p!.current.fetchedAt));
   }else{
    if(old)statements.push(db.prepare('DELETE FROM production_etf_universe WHERE etf_code=?').bind(code));
    if(!ex||ex.reason!==x.gate.reason||ex.current_date!==(p?.current.dataDate||null)||ex.previous_date!==(p?.previous?.dataDate||null))statements.push(db.prepare('INSERT INTO etf_pool_exclusions (etf_code,reason,current_count,previous_count,current_date,previous_date,checked_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(etf_code) DO UPDATE SET reason=excluded.reason,current_count=excluded.current_count,previous_count=excluded.previous_count,current_date=excluded.current_date,previous_date=excluded.previous_date,checked_at=excluded.checked_at').bind(code,x.gate.reason,p?.current.rows.length??null,p?.previous?.rows.length??null,p?.current.dataDate||null,p?.previous?.dataDate||null,checkedAt));
   }
  }
  const candidates=new Set(masters.map(f=>f.etfCode));for(const [code] of existing)if(!candidates.has(code))statements.push(db.prepare('DELETE FROM production_etf_universe WHERE etf_code=?').bind(code));
  for(const [code] of excluded)if(!candidates.has(code))statements.push(db.prepare('DELETE FROM etf_pool_exclusions WHERE etf_code=?').bind(code));
  if(statements.length)await db.batch(statements);
 }
 const entries=eligible.map(x=>({fund:x.fund,pair:x.pair!,stale:false,actions})),aggregation=aggregateEtfPairs(entries,period);
 if(db&&!includeDecisionPairs&&!options.readOnly){const summary={checkedAt:new Date().toISOString(),universe:funds.length,active:funds.filter(f=>f.kind==='active').length,passive:funds.filter(f=>f.kind==='passive').length,period:aggregation.period,activeBuy:aggregation.active.buy.length,activeSell:aggregation.active.sell.length,passiveBuy:aggregation.passive.buy.length,passiveSell:aggregation.passive.sell.length,resonanceBuy:aggregation.resonance.buy.length,resonanceSell:aggregation.resonance.sell.length,pairColumns:['code','currentCount','currentDate','previousCount','previousDate','eligible'],pairs:assessed.map(x=>[x.fund.etfCode,x.pair?.current.rows.length??null,x.pair?.current.dataDate??null,x.pair?.previous?.rows.length??null,x.pair?.previous?.dataDate??null,x.gate.pass])};await db.prepare('INSERT INTO etf_backfill_jobs (id,lease_token,lease_until,payload) VALUES (?,?,0,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').bind('analysis-summary','',JSON.stringify(summary)).run();const diffs=entries.map(e=>{const rows=holdingChanges(e.pair,actions);return {code:e.fund.etfCode,increase:rows.filter(r=>r.sharesDelta>0).length,decrease:rows.filter(r=>r.sharesDelta<0).length,unchanged:rows.filter(r=>r.sharesDelta===0).length,added:rows.filter(r=>r.position==='new').length,removed:rows.filter(r=>r.position==='removed').length}});await db.prepare('INSERT INTO etf_backfill_jobs (id,lease_token,lease_until,payload) VALUES (?,?,0,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').bind('pair-diff-summary','',JSON.stringify({checkedAt:summary.checkedAt,rows:diffs})).run();}
 const active=funds.filter(x=>x.kind==='active').length,passive=funds.length-active;
 const coverage={total:funds.length,validatedPairs:pairCandidates.length,active,passive,activeComplete:active,passiveComplete:passive,activeComparable:active,passiveComparable:passive,markets:[...new Set(funds.map(x=>x.listedMarket))]};
 return {...(includeDecisionPairs?{decisionPairs:entries}:{}),kind,funds:funds.filter(x=>x.kind===kind),allFunds:funds,coverage,aggregation,selected:chosen?{fund:chosen.fund,completeness:'complete',dataDate:chosen.pair!.current.dataDate,previousDate:chosen.pair!.previous!.dataDate,stale:false,source:chosen.pair!.current.source,currentCount:chosen.pair!.current.rows.length,previousCount:chosen.pair!.previous!.rows.length,expectedCount:chosen.pair!.current.expectedCount,currentHoldings:chosen.pair!.current.rows,previousHoldings:chosen.pair!.previous!.rows,rows:holdingChanges(chosen.pair!,actions)}:null,resonance:symbol?stockResonance(symbol,entries):null,method:'ETF 持股股數變化方向，不代表實際成交；未確認公司行動時僅顯示股數增減。'};
}
const refreshPending=new Map<EtfKind,Promise<any>>();
export function refreshEtf(kind:EtfKind,force=false,selected?:string,symbol?:string):Promise<any>{if(refreshPending.has(kind))return refreshPending.get(kind)!.then(async()=>{if(selected){const f=(await readUniverse()).find(x=>x.etfCode===selected);if(f)await refreshFund(f,force)}return readEtf(kind,selected,symbol)});
 const task=(async()=>{await bootstrapUniverse();const universe=(await readUniverse()).filter(f=>isHotEtf(f.etfCode)),masters=universe.filter(f=>f.kind===kind),db=(env as any).DB as D1Database|undefined;
 if(db)for(let i=0;i<universe.length;i+=20)await db.batch(universe.slice(i,i+20).map(f=>db.prepare('INSERT INTO etf_master (etf_code,etf_name,issuer,kind,listed_market,category,benchmark,strategy,status,source,fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(etf_code) DO UPDATE SET etf_name=excluded.etf_name,issuer=excluded.issuer,kind=excluded.kind,listed_market=excluded.listed_market,category=excluded.category,benchmark=excluded.benchmark,strategy=excluded.strategy,status=excluded.status,source=excluded.source,fetched_at=excluded.fetched_at WHERE excluded.fetched_at>=etf_master.fetched_at').bind(f.etfCode,f.etfName,f.issuer,f.kind,f.listedMarket,f.category,f.benchmark,f.strategy,f.status,f.source,f.fetchedAt)));
 // Persisted round-robin, not a whitelist: every listed ETF is visited across bounded refresh batches.
 const cursor=(await readSnapshot<any>('etf:refresh:cursor:'+kind))?.data?.offset||0,preferred=masters.filter(f=>etfPriority(f.etfCode)<10).sort((a,b)=>etfPriority(a.etfCode)-etfPriority(b.etfCode)),batch=[...preferred,...Array.from({length:Math.min(8,masters.length)},(_,i)=>masters[(cursor+i)%masters.length])].filter((f,i,list)=>list.findIndex(x=>x.etfCode===f.etfCode)===i);if(selected){const f=universe.find(x=>x.etfCode===selected);if(f&&!batch.some(x=>x.etfCode===selected))batch.push(f)}
 await Promise.all(batch.map(f=>refreshFund(f,force)));await writeSnapshot('etf:refresh:cursor:'+kind,{offset:masters.length?(cursor+8)%masters.length:0,checkedAt:new Date().toISOString()},null);return readEtf(kind,selected,symbol);
 })().finally(()=>refreshPending.delete(kind));refreshPending.set(kind,task);return task;
}
