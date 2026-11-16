'use client';
import {aggregateDashboardSectors} from './today-sector-aggregation';
import {readAnalyticsDisk,writeAnalyticsDisk,NAS_DISK_REVISION} from './nas-analytics-disk';
import {useEffect,useSyncExternalStore} from 'react';
import {mergeNasAnalytics,type AnalyticsPart,type NasAnomalySnapshot} from './nas-analytics';
import type {TodayBatch,TodaySnapshot,TodayStock} from './today-dashboard-model';
export type AnalyticsState={snapshot:TodaySnapshot|null;stocks:TodayStock[];anomalies:NasAnomalySnapshot|null;loading:boolean;loaded:number;total:number;warnings:number;error:string;cacheOrigin?:'network'|'indexeddb';checkingVersion?:boolean};
const initial:AnalyticsState={snapshot:null,stocks:[],anomalies:null,loading:false,loaded:0,total:0,warnings:0,error:''};let state=initial,pending:Promise<void>|undefined,checked=0;
const listeners=new Set<()=>void>(),emit=(next:AnalyticsState)=>{state=next;for(const notify of listeners)notify();};
export const getNasAnalyticsState=()=>state;
async function fetchAnalyticsPage(url:string){
 for(let attempt=0;attempt<3;attempt++)try{
  const response=await fetch(url,{cache:'no-store'}),batch=await response.json() as TodayBatch&{errorCode?:string};
  const incomplete=batch.errors?.some(e=>!e.path.includes('#'))||batch.diagnostics?.some(d=>d.records===0);
  if(attempt===2||[401,403,409].includes(response.status)||response.ok&&!incomplete)return {response,batch};
 }catch(error){if(attempt===2)throw error;}
 throw Error('NAS_ANALYTICS_READ_FAILED');
}
export function refreshNasAnalytics(force=false):Promise<void>{
 if(pending)return pending;if(!force&&checked&&Date.now()-checked<60000)return Promise.resolve();
 let previous=state;emit({...state,loading:true,checkingVersion:!force,error:''});pending=(async()=>{
 if(!force){const diskTask=readAnalyticsDisk();let response:Response;try{response=await fetch('/api/today-dashboard?meta=1&refresh=1',{cache:'no-store'});}catch(e){const disk=await diskTask;if(disk)emit({...disk,loading:false,checkingVersion:false,error:'NAS_VERSION_CHECK_UNAVAILABLE',cacheOrigin:'indexeddb'});throw e;}if(!response.ok){const disk=await diskTask;if(disk&&response.status!==401&&response.status!==403)emit({...disk,loading:false,checkingVersion:false,error:'NAS_VERSION_CHECK_UNAVAILABLE',cacheOrigin:'indexeddb'});throw Error('NAS_VERSION_CHECK_HTTP_'+response.status);}let version:{generationId?:string};try{version=await response.json();if(!version.generationId)throw Error('NAS_VERSION_INVALID');}catch(e){const disk=await diskTask;if(disk)emit({...disk,loading:false,checkingVersion:false,error:'NAS_VERSION_INVALID',cacheOrigin:'indexeddb'});throw e;}const disk=await diskTask;if(version.generationId&&previous.snapshot?.generationId===version.generationId&&previous.loaded===previous.total&&previous.stocks.length){checked=Date.now();emit({...previous,loading:false,checkingVersion:false,error:''});return;}if(disk){previous={...disk,cacheOrigin:'indexeddb',loading:true,checkingVersion:false,error:''};emit(previous);if(disk.generationId===version.generationId){checked=Date.now();emit({...previous,loading:false});return;}}}
 emit({...state,checkingVersion:false});let cursor=0,generation='',root:TodaySnapshot|null=null,restarted=false;const facts=new Map<string,TodayStock>(),parts=new Map<number,AnalyticsPart>();let warnings=0,aliasTransitions=false;
 for(let page=0;page<64;page++){
  const query=new URLSearchParams({cursor:String(cursor),...(generation?{generation}:{}),...(cursor===0?{refresh:'1'}:{})}),{response,batch}=await fetchAnalyticsPage('/api/today-dashboard?'+query);
  if(!response.ok){if(response.status===409&&!restarted){cursor=0;generation='';root=null;facts.clear();parts.clear();warnings=0;aliasTransitions=false;restarted=true;continue;}throw Error(batch.errorCode||'NAS_ANALYTICS_READ_FAILED');}
  if(!batch.generationId||!Array.isArray(batch.stocks)||generation&&batch.generationId!==generation)throw Error('NAS_ANALYTICS_GENERATION_MISMATCH');generation=batch.generationId;if(batch.snapshot)root={...batch.snapshot,quoteCount:batch.snapshot.quoteCount??batch.snapshot.quotes.length};if(!root)throw Error('NAS_ANALYTICS_ROOT_MISSING');
  for(const stock of batch.stocks)facts.set(stock.market+':'+stock.symbol,stock);if(batch.analytics)parts.set(cursor,batch.analytics);warnings+=batch.errors?.length||0;aliasTransitions ||= batch.diagnostics?.some(d=>d.records>0&&!d.indexHashMatched)===true;
  const failedShard=batch.errors?.some(e=>!e.path.includes('#'))||batch.diagnostics?.some(d=>d.records===0);
  if(failedShard)throw Error('NAS_ANALYTICS_SHARDS_INCOMPLETE');
  // Progress is public; the staged generation is private until every shard arrives.
  emit({...state,loading:true,loaded:batch.loadedShards,total:batch.totalShards,warnings,checkingVersion:false});
  if(batch.nextCursor===null){
   if(batch.loadedShards!==batch.totalShards||batch.totalShards!==root.shardCount||!root.quotes.length||root.quoteCount!==root.quotes.length)throw Error('NAS_ANALYTICS_SNAPSHOT_INCOMPLETE');
   const merged=mergeNasAnalytics(root,[...parts.values()],warnings>0||aliasTransitions),stocks=[...facts.values()];
   const snapshot={...merged.snapshot,sectors:aggregateDashboardSectors(merged.snapshot,stocks)};
   const next:AnalyticsState={snapshot,stocks,anomalies:merged.anomalies,loading:false,loaded:batch.loadedShards,total:batch.totalShards,warnings,error:'',cacheOrigin:'network',checkingVersion:false};
   await writeAnalyticsDisk({revision:NAS_DISK_REVISION,generationId:snapshot.generationId,savedAt:Date.now(),snapshot,stocks,anomalies:merged.anomalies,loaded:next.loaded,total:next.total,warnings});
   checked=Date.now();emit(next);return;
  }if(batch.nextCursor<=cursor)throw Error('NAS_ANALYTICS_CURSOR_STALLED');cursor=batch.nextCursor;
 }
 throw Error('NAS_ANALYTICS_PAGE_LIMIT');
 })().catch(error=>{emit({...state,loading:false,checkingVersion:false,error:error instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(error.message)?error.message:'NAS_ANALYTICS_READ_FAILED'});}).finally(()=>{pending=undefined;});return pending;
}
export function useNasAnalytics(){const value=useSyncExternalStore(notify=>{listeners.add(notify);return()=>{listeners.delete(notify);};},getNasAnalyticsState,()=>initial);useEffect(()=>{void refreshNasAnalytics();const timer=setInterval(()=>{if(!document.hidden)void refreshNasAnalytics();},60000);return()=>clearInterval(timer);},[]);return value;}
