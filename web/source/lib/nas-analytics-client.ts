'use client';
import {withRequestTimeout} from './request-timeout';
import {readApiJson} from './client-api-error';
import {DAILY_CHANGE_REVISION} from './daily-change';
import {aggregateDashboardSectors} from './today-sector-aggregation';
import {sectorRankingPublication} from './sector-ranking';
import {readAnalyticsDisk,writeAnalyticsDisk,NAS_DISK_REVISION,type DiskAnalytics} from './nas-analytics-disk';
import {nasPageJson,NAS_ANALYTICS_BATCH_SIZE} from './nas-page-fetch';
import {useEffect,useSyncExternalStore} from 'react';
import {mergeNasAnalytics,buildNasAnalytics,type AnalyticsPart,type NasAnomalySnapshot} from './nas-analytics';
import type {TodayBatch,TodaySnapshot,TodayStock} from './today-dashboard-model';
export type AnalyticsState={snapshot:TodaySnapshot|null;stocks:TodayStock[];anomalies:NasAnomalySnapshot|null;loading:boolean;loaded:number;total:number;warnings:number;error:string;processed?:number;cacheOrigin?:'network'|'indexeddb';checkingVersion?:boolean};
const initial:AnalyticsState={snapshot:null,stocks:[],anomalies:null,loading:false,loaded:0,total:0,warnings:0,error:''};let state=initial,pending:Promise<void>|undefined,checked=0;
const listeners=new Set<()=>void>(),emit=(next:AnalyticsState)=>{state=next;for(const notify of listeners)notify();};
export const getNasAnalyticsState=()=>state;

// Progress has a separate subscription so only the sync indicator repaints.
const progressListeners=new Set<()=>void>();
let completedShards=0;
function reportProgress(count:number){
 completedShards=count;
 for(const notify of progressListeners)notify();
}
export function useShardProgress(){
 return useSyncExternalStore(notify=>{
  progressListeners.add(notify);
  return ()=>{progressListeners.delete(notify);};
 },()=>completedShards,()=>0);
}


type Correction=TodayStock['days'][number]&{symbol:string;market:string;source:string;unit:string;fetchedAt:string};
const correctionCache=new Map<string,Correction>();
let checkedDay='',checkedAt=0;
export function applyTwseCorrections(stocks:TodayStock[],rows:Map<string,Correction>,date:string){
 let changed=false;
 const next=stocks.map(stock=>{
  if(stock.market!=='TWSE')return stock;
  const row=rows.get(stock.symbol),last=stock.days.at(-1);
  if(!row||!last||last.date!==date||row.date!==date||row.symbol!==stock.symbol||row.market!=='上市'||
   row.source!=='TWSE T86'||row.unit!=='shares'||!Number.isFinite(Date.parse(row.fetchedAt))||
   (last.t86At&&last.t86At>=row.fetchedAt)||
   ![row.foreign,row.trust,row.dealer,row.total].every(Number.isSafeInteger)||row.foreign+row.trust+row.dealer!==row.total)return stock;
  const {foreign,trust,dealer,total}=row;
  changed=true;
  return {...stock,days:[...stock.days.slice(0,-1),{date,foreign,trust,dealer,total,t86At:row.fetchedAt}]};
 });
 return changed?next:stocks;
}
function reconcileState(value:AnalyticsState){
 const snapshot=value.snapshot;
 if(!snapshot||!correctionCache.size)return value;
 const date=snapshot.calendarByMarket?.TWSE?.at(-1)??snapshot.date;
 const stocks=applyTwseCorrections(value.stocks,correctionCache,date);
 if(stocks===value.stocks)return value;
 const merged=mergeNasAnalytics(snapshot,[buildNasAnalytics(snapshot,stocks)],value.loaded<value.total||value.warnings>0);
 return {...value,stocks,anomalies:merged.anomalies,snapshot:{...snapshot,memberFlows:merged.snapshot.memberFlows,
  sectors:aggregateDashboardSectors(snapshot,stocks)}};
}
function retainCorrection(row:Correction){
 const previous=correctionCache.get(row.symbol);
 if(!previous||previous.date<row.date||previous.date===row.date&&previous.fetchedAt<row.fetchedAt)correctionCache.set(row.symbol,row);
}
export function shareOfficialCorrection(symbol:string,data:any){
 const date=data?.officialInstitutionalReconciledDate;
 if(!date||data?.id!==symbol||data.market!=='上市'||!Array.isArray(data.institutionalHistory))return;
 const row=data.institutionalHistory.find((r:any)=>r?.date===date&&r.id===symbol&&r.source==='TWSE T86');
 if(!row||row.market!=='上市'||row.unit!=='shares'||!Number.isFinite(Date.parse(row.fetchedAt))||
  ![row.foreign,row.trust,row.dealer,row.total].every(Number.isSafeInteger)||row.foreign+row.trust+row.dealer!==row.total)return;
 retainCorrection({...row,symbol});
 const next=reconcileState(state);
 if(next!==state)emit(next);
}
async function finishPublication(value:AnalyticsState,force:boolean){
 const date=value.snapshot?.calendarByMarket?.TWSE?.at(-1);
 if(date&&value.stocks.length&&(force||date!==checkedDay||Date.now()-checkedAt>900000)){

  try{
   const payload=await withRequestTimeout(7500,signal=>fetch('/api/today-dashboard?screen=t86&dates='+date,{signal,cache:'no-store'}).then(readApiJson));
   if(payload.asOf===date&&Array.isArray(payload.records)&&payload.records.length){
    for(const row of payload.records)if(row?.date===date&&row.symbol)retainCorrection(row);
    checkedDay=date;checkedAt=Date.now();
   }
  }catch{/* A failed official read leaves the admitted R2 publication intact. */}
 }
 const next=reconcileState({...value,loading:false,checkingVersion:false});
 if(next.snapshot===state.snapshot&&next.stocks===state.stocks&&!state.loading&&!state.checkingVersion&&!state.error)return;
 emit(next);
}
function normalizedSnapshot(snapshot:TodaySnapshot):TodaySnapshot{
 const quotes=(Array.isArray(snapshot.quotes)?snapshot.quotes:[]).filter(quote=>quote?.symbol&&typeof quote.date==='string');
 const sectors=(Array.isArray(snapshot.sectors)?snapshot.sectors:[]).filter(sector=>typeof sector?.name==='string').map(sector=>({
  ...sector,
  members:Array.isArray(sector.members)?sector.members.filter(member=>member?.symbol):[],
  daily:Array.isArray(sector.daily)?sector.daily.filter(day=>typeof day?.date==='string'):[],
 }));
 const dates=(values:unknown)=>Array.isArray(values)?values.filter((date):date is string=>typeof date==='string'):[];
 const calendar=dates(snapshot.calendar);
 const calendarByMarket=Object.fromEntries((['TWSE','TPEx'] as const).flatMap(market=>{
  const sessions=dates(snapshot.calendarByMarket?.[market]);return sessions.length?[[market,sessions]]:[];
 }));
 return {...snapshot,quotes,sectors,calendar,calendarByMarket,quoteCount:snapshot.quoteCount??quotes.length};
}

function normalizedStock(stock:TodayStock):TodayStock{
 return {...stock,days:(Array.isArray(stock.days)?stock.days:[]).filter(day=>typeof day?.date==='string'&&
  [day.foreign,day.trust,day.dealer,day.total].every(Number.isSafeInteger))};
}
/** Backfill root publication fields without downloading cached institutional shards again. */
async function refreshCachedPublication<T extends AnalyticsState | DiskAnalytics>(record: T) {
 const cached = record.snapshot;
 if (!cached || (cached.quoteReferenceVersion === DAILY_CHANGE_REVISION && Array.isArray(cached.sectorRanking) && cached.calendarByMarket?.TWSE?.length)) return record;
 try {
  const root = await nasPageJson('/api/today-dashboard?roots=1');
  const published = root.snapshot as TodaySnapshot | undefined;
  if (root.generationId !== cached.generationId || published?.generationId !== cached.generationId ||
      !Array.isArray(published.quotes) || !published.quotes.length || published.quoteReferenceVersion !== DAILY_CHANGE_REVISION ||
      !Array.isArray(published.sectors)) return record;
  const snapshot = {
   ...cached,
   calendarByMarket: published.calendarByMarket??cached.calendarByMarket,
   quoteReferenceVersion: published.quoteReferenceVersion,
   quoteDate: published.quoteDate || published.date,
   quotes: published.quotes.filter(quote=>quote?.symbol&&typeof quote.date==='string'),
   sectorRanking: sectorRankingPublication(published),
  };
  snapshot.quoteCount=published.quoteCount??published.quotes.length;
  const next = { ...record, snapshot };
  await writeAnalyticsDisk({ ...next, revision: NAS_DISK_REVISION, generationId: snapshot.generationId, savedAt: Date.now() });
  return next;
 } catch {
  return record;
 }
}
type Progress={generation:string;root:TodaySnapshot;total:number;parts:Map<number,AnalyticsPart>;stocks:Map<number,Map<string,TodayStock>>;completed:Set<number>;counts:Map<number,number>;shards:Map<number,Set<string>>;attempted:Set<number>;issues:Map<number,number>};let progress:Progress|undefined;
export function refreshNasAnalytics(force=false):Promise<void>{
 if(pending)return pending;if(!force&&checked&&Date.now()-checked<60000)return Promise.resolve();
 reportProgress(0);
 let previous=state;
 if(force||!state.stocks.length||state.loaded!==state.total)emit({...state,loading:true,checkingVersion:!force,error:''});
 pending=(async()=>{
 const diskTask=readAnalyticsDisk().then(disk=>{
  if(!disk)return null;
  if(state.snapshot?.generationId===disk.generationId&&state.loaded===state.total&&state.stocks.length)return disk;
  const restored={...disk,snapshot:normalizedSnapshot(disk.snapshot),stocks:disk.stocks.filter(stock=>stock?.symbol).map(normalizedStock),
   anomalies: disk.anomalies?.coverage&&Array.isArray(disk.anomalies.records)?{...disk.anomalies,records:disk.anomalies.records.filter(row=>row?.symbol)}:null};
  if(!state.snapshot){previous={...restored,loading:force,error:'',cacheOrigin:'indexeddb',checkingVersion:true};emit(previous);}
  return restored;
 });
 let version:any=null;try{version=await nasPageJson('/api/today-dashboard?meta=1&refresh=1');}catch(e){if([401,403,429].includes((e as any)?.status))throw e;}
 const disk=await diskTask;if(!force&&version?.generationId){if(previous.snapshot?.generationId===version.generationId&&previous.loaded===previous.total&&previous.stocks.length){const refreshed=await refreshCachedPublication(previous);checked=Date.now();await finishPublication({...refreshed,error:''},force);return;}if(disk&&disk.generationId===version.generationId&&disk.stocks.length){const refreshed=await refreshCachedPublication(disk);checked=Date.now();await finishPublication({...refreshed,loading:true,cacheOrigin:'indexeddb',error:''},force);return;}}
 if(force)progress=undefined;
 let root=progress&&version?.generationId&&progress.generation===version.generationId?progress.root:null,total=progress&&version?.generationId&&progress.generation===version.generationId?progress.total:0;
 if(!root){
  const seed=await nasPageJson('/api/today-dashboard?roots=1');
  if(!seed?.snapshot||!seed.generationId||!Array.isArray(seed.snapshot.quotes)||!Number.isInteger(seed.totalShards)||seed.totalShards>180)throw Error('NAS_ANALYTICS_ROOT_INVALID');
  root=normalizedSnapshot(seed.snapshot as TodaySnapshot);
  root.sectorRanking=sectorRankingPublication(root);
  total=seed.totalShards;
 }
 if(!progress||progress.generation!==root.generationId)progress={generation:root.generationId,root,total,parts:new Map(),stocks:new Map(),completed:new Set(),counts:new Map(),shards:new Map(),attempted:new Set(),issues:new Map()};const p=progress;
 const assemble=(error=''):AnalyticsState=>{const facts=[...p.stocks.values()].flatMap(m=>[...m.values()]),loaded=[...p.counts.values()].reduce((a,b)=>a+b,0);const issueCount=[...p.issues.values()].reduce((a,b)=>a+b,0);let merged:{snapshot:TodaySnapshot;anomalies:NasAnomalySnapshot}|null=null;try{merged=mergeNasAnalytics(p.root,[...p.parts.values()],loaded<p.total||issueCount>0);}catch{/* Individual page failures never remove the root/cached chart. */}
 const snapshot={...(merged?.snapshot||p.root)};if(loaded===p.total&&facts.length)snapshot.sectors=aggregateDashboardSectors(snapshot,facts);
 return {snapshot,stocks:facts,anomalies:merged?.anomalies||null,loading:true,loaded,total:p.total,processed:Math.min(p.total,[...p.attempted].reduce((n,c)=>n+Math.min(NAS_ANALYTICS_BATCH_SIZE,p.total-c),0)),warnings:Math.max(0,p.total-loaded)+issueCount,error,cacheOrigin:'network',checkingVersion:false};};
 // Root/retained data appears before a single institutional shard is required.
 if(!state.snapshot)emit(assemble());
 let lastError='';
 const cursors=Array.from({length:Math.ceil(p.total/NAS_ANALYTICS_BATCH_SIZE)},(_,i)=>i*NAS_ANALYTICS_BATCH_SIZE).filter(c=>!p.completed.has(c));
 let stopped=false;for(let at=0;at<cursors.length;at+=2){const selected=cursors.slice(at,at+2);for(const c of selected)p.attempted.add(c);
 const settled=await Promise.allSettled(selected.map(cursor=>nasPageJson('/api/today-dashboard?'+new URLSearchParams({cursor:String(cursor),generation:p.generation,lean:'1'}))));
 for(let i=0;i<settled.length;i++){const result=settled[i],cursor=selected[i];try{if(result.status==='rejected')throw result.reason;const batch=result.value as TodayBatch&{upstreamStopped?:boolean};
 if(batch.generationId!==p.generation)throw Error('NAS_ANALYTICS_GENERATION_MISMATCH');if(!Array.isArray(batch.stocks))throw Error('NAS_ANALYTICS_BATCH_INVALID');
 const members=p.stocks.get(cursor)||new Map<string,TodayStock>();for(const s of batch.stocks){
  if(!s?.symbol)continue;
  if(s.sourceGeneration!==p.generation)throw Error('NAS_ANALYTICS_SHARD_GENERATION_MISMATCH');
  members.set(s.market+':'+s.symbol,normalizedStock(s));
 }p.stocks.set(cursor,members);
 const failed=batch.diagnostics?.filter(d=>d.records===0&&!d.contentSha256).length??0,expected=Math.min(NAS_ANALYTICS_BATCH_SIZE,p.total-cursor),success=expected-failed,seen=p.shards.get(cursor)||new Set<string>();for(const d of batch.diagnostics||[])if(d.records>0||d.contentSha256)seen.add(d.path.match(/institutional\/(TWSE|TPEx)\/(\d{2})\.json/)?.[0]||d.path);p.shards.set(cursor,seen);p.counts.set(cursor,Math.min(expected,seen.size||success));
 p.parts.set(cursor,failed&&p.parts.has(cursor)||!batch.analytics?buildNasAnalytics(p.root,[...members.values()]):batch.analytics);if(p.counts.get(cursor)===expected)p.completed.add(cursor);
 // Unread shard paths are already reflected by total-loaded. Row errors and
 // older pathless errors are separate warnings, even for a verified shard.
 p.issues.set(cursor,batch.errors?.filter(issue=>issue&&
  (typeof issue.path!=='string'||!issue.path||issue.path.includes('#'))).length||0);if(batch.upstreamStopped){lastError='R2_UPSTREAM_DEFERRED';stopped=true;}
 }catch(e){lastError=e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'NAS_BATCH_RETRY_PENDING';if((e as any)?.status===409){progress=undefined;stopped=true;}if([401,403,429].includes((e as any)?.status))stopped=true;}}
 if(state.loading)reportProgress([...p.counts.values()].reduce((sum,count)=>sum+count,0));
 // At most one cold-start preview. Keep subsequent pages private until reconciliation.
 if(!state.stocks.length&&p.completed.size>=12&&at+2<cursors.length)emit(assemble(lastError));
 if(stopped)break;}
 checked=Date.now();const next=assemble(p.completed.size<Math.ceil(p.total/NAS_ANALYTICS_BATCH_SIZE)?lastError||'NAS_PARTIAL_SHARDS_RETRY_PENDING':'');
 if((next.loaded<next.total||!next.stocks.length)&&state.stocks.length&&state.loaded===state.total){
  emit({...state,loading:false,checkingVersion:false,error:next.error||'NAS_PARTIAL_SHARDS_RETRY_PENDING'});
  return;
 }
 await finishPublication(next,force);
 if(state.snapshot&&state.stocks.length&&state.loaded===state.total)await writeAnalyticsDisk({revision:NAS_DISK_REVISION,generationId:state.snapshot.generationId,savedAt:Date.now(),snapshot:state.snapshot,stocks:state.stocks,anomalies:state.anomalies,loaded:state.loaded,total:state.total,warnings:state.warnings});
 })().catch(error=>{emit({...state,loading:false,checkingVersion:false,error:error instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(error.message)?error.message:'NAS_READ_RETRY_PENDING'});}).finally(()=>{pending=undefined;});return pending;
}
export function coreMarketReady(data:AnalyticsState,market?:TodaySnapshot|null){
 return data.total>0&&data.loaded===data.total&&!!data.snapshot?.generationId&&
  (data.snapshot.quotes.some(q=>q.close!=null&&q.close>0)||!!market?.quotes.some(q=>q.close!=null&&q.close>0))&&
  data.stocks.some(stock=>stock.days.length>0);
}
export function useNasAnalytics(){const value=useSyncExternalStore(notify=>{listeners.add(notify);return()=>{listeners.delete(notify);};},getNasAnalyticsState,()=>initial);useEffect(()=>{void refreshNasAnalytics();const timer=setInterval(()=>{if(!document.hidden)void refreshNasAnalytics();},60000);return()=>clearInterval(timer);},[]);return value;}
