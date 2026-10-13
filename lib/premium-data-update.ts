import {env} from 'cloudflare:workers';
import {officialDay,completeOfficialPrices} from './official-daily';
import {confirmedClosedDate} from './official-calendar';
import {backfillTwseDay} from './institutional-market-history';
import {backfillTpexDay} from './institutional-tpex-history';
import {assertDataset} from './dataset-validation';
import {latestCompletedDate,validDate} from './data-integrity';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
import {runEtfBackfill} from './etf-backfill';
import {refreshMarketFlowFromSnapshots} from '../app/api/market-flow/route';
import {refreshHeatmapFromSnapshot} from '../app/api/market-heatmap/route';
import {syncPremiumDataset} from './premium-data-replication';
import {DATA_UPDATE_CONFIG as config,UPDATE_DATASETS,nextCalendarDate,retryDelay,publicUpdateState,type UpdateDataset} from './data-update-policy';

const binding=()=>{const db=(env as any).DB as D1Database;if(!db)throw Error('UPDATE_DB_UNAVAILABLE');return db};
const id=(dataset:string)=>config.version+':'+dataset;
export async function updateStates(){const r=await binding().prepare('SELECT payload FROM market_snapshot_jobs WHERE id>=? AND id<? ORDER BY id').bind(config.version+':',config.version+':\uffff').all<any>();return (r.results||[]).flatMap(r=>{try{return [JSON.parse(r.payload)]}catch{return []}});}
export async function updateStatus(detailed=false){
 const states=await updateStates(),db=binding();
 for(const [dataset,prefix] of [['price:TWSE','official-price-day:TWSE:'],['price:TPEx','official-price-day:TPEx:'],['institutional:TWSE','institutional-history:market:TWSE:'],['institutional:TPEx','institutional-history:market:TPEx:']]){
  const meta=await db.prepare('SELECT data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? AND data_date IS NOT NULL ORDER BY data_date DESC LIMIT 1').bind(prefix,prefix+'\uffff').first<any>();
  if(meta){const state=states.find(s=>s.dataset===dataset);if(state){state.effectiveTradeDate=[state.effectiveTradeDate,meta.data_date].filter(Boolean).sort().at(-1);state.lastSuccessAt=Math.max(state.lastSuccessAt||0,meta.updated_at);}else states.push({dataset,status:'retained',source:dataset.split(':')[1],effectiveTradeDate:meta.data_date,lastSuccessAt:meta.updated_at,completeness:'partial'});}
 }
 const etf=await db.prepare('SELECT MAX(current_date) AS date FROM production_etf_universe').first<any>();if(etf?.date&&!states.some(s=>s.dataset==='etf'))states.push({dataset:'etf',status:'retained',source:'issuer holdings',effectiveTradeDate:etf.date,completeness:'partial'});
 return {timezone:config.timezone,latestEffectiveTradeDate:states.filter(s=>s.dataset.startsWith('price:')).map(s=>s.effectiveTradeDate).filter(Boolean).sort().at(-1)||null,states:detailed?states:publicUpdateState(states)};
}

async function initialCursor(dataset:UpdateDataset,target:string){
 const market=dataset.split(':')[1],prefix=dataset.startsWith('price:')?'official-price-day:'+market+':':'institutional-history:market:'+market+':';
 const keys=await snapshotKeys(prefix,1000),dates=keys.map(k=>k.slice(prefix.length)).filter(validDate).sort();
 // Start from the last complete market view as well as the latest provider day:
 // a recent single quote must not hide an earlier missing interval.
 const flow=(await binding().prepare("SELECT MIN(data_date) AS date FROM data_snapshots WHERE key>=? AND key<?").bind('market-flow:summary:','market-flow:summary:\uffff').first<any>())?.date;
 const latest=dates.at(-1),anchor=[flow,latest].filter((d:any)=>validDate(d)&&d<=target).sort()[0];
 return anchor?nextCalendarDate(anchor):target;
}
export async function persistInstitutionalMarketDay(market:'TWSE'|'TPEx',date:string){
 const key=`institutional-history:market:${market}:${date}`,day=(await readSnapshot<any>(key,true))?.data;
 if(day?.status==='NO_DATA')return {status:'closed',count:0};
 if(day?.status!=='READY'||day.tradeDate!==date)throw Error('INSTITUTIONAL_DAY_NOT_READY');
 assertDataset('institutional',day);
 const db=binding(),rows=day.rows;
 for(let start=0;start<rows.length;start+=40)await db.batch(rows.slice(start,start+40).map((r:any)=>db.prepare('INSERT INTO institutional_daily_history (symbol,market,trade_date,"foreign",investment_trust,dealer,total_institutional,source,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol,market,trade_date) DO UPDATE SET "foreign"=excluded."foreign",investment_trust=excluded.investment_trust,dealer=excluded.dealer,total_institutional=excluded.total_institutional,source=excluded.source,updated_at=excluded.updated_at').bind(r.id,market,date,r.foreign,r.trust,r.dealer,r.total,r.source||day.source,Date.now())));
 const old=(await readSnapshot<any>('institutional-history:official-v1'))?.data;
 const label=market==='TWSE'?'上市':'上櫃',other=(old?.rows||[]).filter((r:any)=>r.market!==label);
 const selected=old?.dates?.[market==='TWSE'?'twse':'tpex']>date?(old.rows||[]).filter((r:any)=>r.market===label):rows;
 const dates={...old?.dates,[market==='TWSE'?'twse':'tpex']:selected[0]?.date||date};
 await writeSnapshot('institutional-history:official-v1',{...old,rows:[...other,...selected],dates,checkedAt:new Date().toISOString(),sourceStatus:{...old?.sourceStatus,[market==='TWSE'?'twse':'tpex']:'fulfilled'}},Object.values(dates).filter((d:any)=>validDate(d)).sort().at(-1) as string);
 return {status:'ready',count:rows.length,source:day.source};
}
export async function runUpdateStep(dataset?:UpdateDataset,startDate?:string){
 const vars=env as any,db=binding(),targetDate=latestCompletedDate(),states=await updateStates();
 const choices=vars.PREMIUM_DATA_UPSTREAM?(['replication'] as UpdateDataset[]):UPDATE_DATASETS.filter(d=>d!=='replication');
 if(dataset&&!choices.includes(dataset))throw Error('UPDATE_DATASET_NOT_ALLOWED');
 const due=choices.filter(d=>{const s=states.find(r=>r.dataset===d);return !s||s.status==='retry'&&Date.now()>=(s.nextRetryAt||0)||s.status!=='retry'&&(s.cursor?s.cursor<=targetDate:s.targetDate!==targetDate||s.status==='partial'||d==='etf'&&Date.now()-(s.lastAttemptAt||0)>3600_000||['derived:market','replication'].includes(d)&&Date.now()-(s.lastAttemptAt||0)>600_000)}).sort((a,b)=>(states.find(r=>r.dataset===a)?.lastAttemptAt||0)-(states.find(r=>r.dataset===b)?.lastAttemptAt||0));
 const chosen=dataset||due[0];if(!chosen)return {status:'caught-up',...(await updateStatus())};
 let state=states.find(r=>r.dataset===chosen)||{dataset:chosen,status:'pending',source:chosen.split(':')[1]||chosen,completeness:'unavailable',lastSuccessAt:null,effectiveTradeDate:null};
 if(startDate&&(!validDate(startDate)||startDate>targetDate||Date.parse(targetDate)-Date.parse(startDate)>config.maxCalendarDays*86400000))throw Error('UPDATE_START_DATE_INVALID');
 if(state.nextRetryAt>Date.now())return {status:'retry-scheduled',dataset:chosen,nextRetryAt:state.nextRetryAt};
 const token=crypto.randomUUID(),now=Date.now();
 const claim=await db.prepare('INSERT INTO market_snapshot_jobs (id,lease_until,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until,payload=excluded.payload WHERE market_snapshot_jobs.lease_until<=? RETURNING payload').bind(id(chosen),now+config.leaseMs,JSON.stringify({...state,leaseToken:token}),now).first<any>();
 if(!claim||JSON.parse(claim.payload).leaseToken!==token)return {status:'already-running',dataset:chosen};
 try{
  state={...state,targetDate,lastAttemptAt:Date.now(),leaseToken:token,status:'running'};
  let result:any;
  if(chosen.startsWith('price:')||chosen.startsWith('institutional:')){
   const market=chosen.split(':')[1] as 'TWSE'|'TPEx';state.cursor=startDate||state.cursor||await initialCursor(chosen,targetDate);
   if(state.cursor>targetDate){state.status='complete';result={status:'caught-up'};}
   else if(chosen.startsWith('price:')){
    try{const raw=await officialDay(market==='TWSE'?'上市':'上櫃',state.cursor),rows=await completeOfficialPrices(raw,market==='TWSE'?'上市':'上櫃');
     await writeSnapshot(`official-price-day:${market}:${state.cursor}`,{market:market==='TWSE'?'上市':'上櫃',source:market,tradeDate:state.cursor,rows},state.cursor);
     result={status:'ready',count:rows.length,completeness:rows.every(r=>!r.changeUnavailable)?'complete':'partial'};
    }catch(e){if(String(e).includes('OFFICIAL_CONFIRMED_NO_SESSION')&&await confirmedClosedDate(state.cursor)){await writeSnapshot(`verified-market-closure:${market}:${state.cursor}`,{market,date:state.cursor,source:market+' official empty disclosure + TWSE exchange calendar',status:'official-no-session'},null);result={status:'closed'};}else throw e;}
   }else{await (market==='TWSE'?backfillTwseDay:backfillTpexDay)(state.cursor);result=await persistInstitutionalMarketDay(market,state.cursor);if(result.status==='closed'&&!await confirmedClosedDate(state.cursor))throw Error('INSTITUTIONAL_DISCLOSURE_PENDING');}
   if(result.status==='ready'){state.effectiveTradeDate=state.cursor;state.completeness=result.completeness||'complete';state.source=result.source||market;}
   if(result.status!=='caught-up'){state.lastCheckedDate=state.cursor;state.cursor=nextCalendarDate(state.cursor);}
   state.status=state.cursor>targetDate?'complete':'partial';
  }else if(chosen==='derived:market'){
   await refreshMarketFlowFromSnapshots('summary');await refreshHeatmapFromSnapshot();await refreshMarketFlowFromSnapshots('history');
   const p=await db.prepare("SELECT MAX(data_date) AS date FROM data_snapshots WHERE key>=? AND key<?").bind('market-heatmap:','market-heatmap:\uffff').first<any>();
   result={status:'ready'};state.effectiveTradeDate=p?.date||state.effectiveTradeDate;state.completeness='partial';state.status='complete';
  }else if(chosen==='etf'){result=await runEtfBackfill(false,false);state.status=result.remainingDue||result.retryQueueCount?'partial':'complete';const p=await db.prepare('SELECT MAX(current_date) AS date FROM production_etf_universe').first<any>();state.effectiveTradeDate=p?.date||state.effectiveTradeDate;state.completeness=result.retryQueueCount?'partial':'complete';}
  else{state.passWatermark=state.passWatermark||Date.now();result=await syncPremiumDataset(state.replicationCursor||null,state.completedWatermark||0,state.passWatermark);if(!result.nextCursor){state.completedWatermark=result.watermark;state.passWatermark=null;}state.replicationCursor=result.nextCursor;state.effectiveTradeDate=[result.effectiveTradeDate,state.effectiveTradeDate].filter(Boolean).sort().at(-1);state.status=result.nextCursor?'partial':'complete';state.completeness=result.nextCursor?'partial':'complete';state.source='Premium trusted published snapshots';}
  state={...state,lastSuccessAt:Date.now(),lastError:null,nextRetryAt:null,attempts:0,lastResult:result};
 }catch(e){state={...state,status:'retry',lastError:e instanceof Error?e.message:'UPDATE_FAILED',attempts:(state.attempts||0)+1};state.nextRetryAt=Date.now()+retryDelay(state.attempts);console.error('premium_update_retry',JSON.stringify({dataset:chosen,date:state.cursor,reason:state.lastError,nextRetryAt:state.nextRetryAt}));}
 await db.prepare("UPDATE market_snapshot_jobs SET lease_until=0,payload=? WHERE id=? AND json_extract(payload,'$.leaseToken')=?").bind(JSON.stringify(state),id(chosen),token).run();
 console.info('premium_update_checkpoint',JSON.stringify({dataset:chosen,status:state.status,effectiveTradeDate:state.effectiveTradeDate,cursor:state.cursor,nextRetryAt:state.nextRetryAt}));return state;
}
