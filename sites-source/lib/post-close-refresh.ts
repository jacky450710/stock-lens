import {sameMarketGeneration} from './market-flow-view';
import {readLatestOfficialQuotes,readDatasetStatus} from './market-quote-snapshot';
import {GET as heatmapGET} from '@/app/api/market-heatmap/route';
import {refreshMarketSnapshot} from '@/app/api/market-flow/route';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {readClassifiedFlow} from './classified-flow-cache';
import {closeStatus,shouldCheckClose,taipeiClock,type CloseStatus} from './post-close-policy';
export const CLOSE_STATUS_KEY='market-refresh:close-status:v1';
export async function readCloseStatus(now=new Date()):Promise<CloseStatus>{
 const {date}=taipeiClock(now),saved=await readSnapshot<CloseStatus>(CLOSE_STATUS_KEY);
 const [quotes,datasetStatus]=await Promise.all([readLatestOfficialQuotes(),readDatasetStatus(date)]);
 const datasets={quoteDate:quotes?.date||null,quoteRevision:quotes?.quoteRevision||null,datasetStatus};
 if(saved?.data?.date===date)return {...saved.data,...closeStatus(saved.data.coverage,now),...datasets};
 const session=await readSnapshot<any>(`market-session:official-v1:${date}`);
 const current=closeStatus(session?.data?.date===date?session.data.coverage:{},now);
 return {...current,officialRevision:session?.data?.date===date?session.data.checkedAt:undefined,...datasets};
}
// Cloudflare scheduled event entry. No public scheduler HTTP endpoint is exposed.
export async function runPostCloseRefresh(scheduledTime=Date.now()){
 const now=new Date(scheduledTime),stored=await readSnapshot<CloseStatus>(CLOSE_STATUS_KEY);
 if(!shouldCheckClose(now,stored?.data||null))return {skipped:true,status:await readCloseStatus(now)};
 const {date,minutes}=taipeiClock(now);
 let status=await readCloseStatus(now),error:string|undefined;
 // Completed markets are read from the verified daily session; only delayed markets are polled.
 if(status.status!=='COMPLETE'){
  const response=await refreshMarketSnapshot(new Request('https://scheduler.internal/api/market-flow?refresh=1'),{targetDate:date,reuseComplete:true});
  const result=await response.json() as any;
  if(result.refreshInProgress)return {skipped:true,reason:'LOCKED'};
  if(!response.ok)error=String(result.error||'官方今日資料尚未完整');
  status=await readCloseStatus(now);
  if(response.ok && result.date===date)await heatmapGET(new Request('https://scheduler.internal/api/market-heatmap?refresh=1&derived=1'));
 }
 // Bounded historical maintenance runs separately after the quick current-day snapshot.
 // It reuses today's confirmed session and fetches at most four missing past sessions per tick.
 await writeSnapshot(CLOSE_STATUS_KEY,{...status,checkedAt:now.toISOString(),error,nextCheckAt:new Date(scheduledTime+600_000).toISOString()},date);
 const history=await readClassifiedFlow('history');
 let historyReady=sameMarketGeneration({date,officialRevision:status.officialRevision,marketCoverage:status.coverage},history?.data) && history!.data.historyTargetReached===true;
 if((status.coverage.twse||status.coverage.tpex)&&!historyReady){
  const response=await refreshMarketSnapshot(new Request('https://scheduler.internal/api/market-flow?mode=history'),{targetDate:date,reuseComplete:true});
  const result=await response.json() as any;
  if(result.refreshInProgress)return {skipped:true,reason:'LOCKED'};
  historyReady=!!(response.ok&&result.date===date&&result.historyTargetReached);
  status=await readCloseStatus(now);
 }
 // Ten minutes initially; thirty minutes after 16:00. Successful current-day markets never refetch.
 const nextCheckAt=new Date(scheduledTime+(minutes<960?10:30)*60_000).toISOString();
 const next:CloseStatus={...status,checkedAt:now.toISOString(),historyReady,error,nextCheckAt:status.status==='COMPLETE'&&historyReady?undefined:nextCheckAt};
 await writeSnapshot(CLOSE_STATUS_KEY,next,date);
 return {skipped:false,status:next};
}
