import {validateNativeCheckpoint} from './source-update-health';
import {nativeDataset,activateNativePublication,verifyNativePublication} from './native-publication';
import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {officialDay,completeOfficialPrices} from './official-daily';
import {confirmedClosedDate} from './official-calendar';
import {normalizeTwseDay} from './institutional-market-history';
import {normalizeTpexDay,isTpexNoData} from './institutional-tpex-history';
import {institutionalSource} from './institutional-source';
import {beginRowWrite,stepRowWrite,materializeInstitutionalBatch,resourceExceeded,retryableSourceError,WRITER_CONFIG,validatedBatchSize} from './premium-batch-writer';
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
export async function updateStates(pilotDate?:string,allScopes=false):Promise<any[]>{const r=await binding().prepare('SELECT payload FROM market_snapshot_jobs WHERE id>=? AND id<? ORDER BY id').bind(config.version+':',config.version+':\uffff').all<any>();return (r.results||[]).flatMap(r=>{try{const state=JSON.parse(r.payload);if(!state||typeof state!=='object'||Array.isArray(state))return [];return (allScopes||(pilotDate?state.pilotDate===pilotDate:!state.pilotDate))?[state]:[];}catch{return []}});}
export async function updateStatus(detailed=false){
 const states=await updateStates(),db=binding();
 for(const [dataset,prefix] of [['price:TWSE','official-price-day:TWSE:'],['price:TPEx','official-price-day:TPEx:'],['institutional:TWSE','institutional-history:market:TWSE:'],['institutional:TPEx','institutional-history:market:TPEx:']]){
  const candidates=(await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? AND data_date IS NOT NULL ORDER BY data_date DESC LIMIT 12').bind(prefix,prefix+'\uffff').all<any>()).results||[];let meta:any=null;
  for(const candidate of candidates){if(!dataset.startsWith('institutional:')){meta=candidate;break;}const day=(await readSnapshot<any>(candidate.key))?.data;if(day?.status==='READY'&&day.rows?.length){try{assertDataset('institutional',day);meta={...candidate,recordCount:day.rows.length};break;}catch{}}}
  // NO_DATA records are calendar checks, not successful institutional disclosures.
  if(meta){const state=states.find(s=>s.dataset===dataset);if(state){state.checkpointDate=state.effectiveTradeDate;state.effectiveTradeDate=meta.data_date;state.publicationLag=!!state.checkpointDate&&state.checkpointDate>meta.data_date;if(state.publicationLag)state.completeness='partial';state.publishedRecordCount=meta.recordCount??null;state.lastSuccessAt=Math.max(state.lastSuccessAt||0,meta.updated_at);}else states.push({dataset,status:'retained',source:dataset.split(':')[1],effectiveTradeDate:meta.data_date,lastSuccessAt:meta.updated_at,completeness:'partial'});}
 }
 const etf=await db.prepare('SELECT MAX(current_date) AS date FROM production_etf_universe').first<any>();if(etf?.date){const state=states.find(s=>s.dataset==='etf');if(state){state.datasetDate=state.lastResult?.targetDate||state.targetDate;state.effectiveTradeDate=etf.date;}else states.push({dataset:'etf',status:'retained',source:'issuer holdings',effectiveTradeDate:etf.date,completeness:'partial'});}
 return {writer:{projectId:hosting.project_id,release:WRITER_CONFIG.release,defaultBatchSize:WRITER_CONFIG.batchSize,maxBatchSize:WRITER_CONFIG.maxBatchSize,maxFetchBytes:2_000_000,maxSpoolChunks:24,maxSpoolBytes:WRITER_CONFIG.maxCandidateBytes,maxReplicaChunks:4,maxPublishedBytes:3_000_000,maxRows:WRITER_CONFIG.maxRows,perRequestSteps:1,historyReplayEnabled:false,memoryMetricsAvailable:false},timezone:config.timezone,latestEffectiveTradeDate:states.filter(s=>s.dataset.startsWith('price:')).map(s=>s.effectiveTradeDate).filter(Boolean).sort().at(-1)||null,states:detailed?states.map(({work,derivedWork,leaseToken,replicationCursor,...s})=>({...s,batchId:(work||derivedWork)?.batchId,processedItems:(work||derivedWork)?.processedItems,totalItems:(work||derivedWork)?.totalItems})):publicUpdateState(states)};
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
export async function runUpdateStep(dataset?:UpdateDataset,startDate?:string,options:{batchSize?:number;recoverInterrupted?:boolean;resumeVerifiedCheckpoint?:boolean;targetDate?:string;pilotDate?:string}={}){
 if(options.targetDate&&(!validDate(options.targetDate)||options.targetDate>latestCompletedDate()))throw Error('UPDATE_TARGET_DATE_INVALID');
 if(options.pilotDate&&(!dataset||!['price:TWSE','institutional:TWSE'].includes(dataset)||options.pilotDate!==startDate||options.pilotDate!==options.targetDate))throw Error('SOURCE_UPDATER_PILOT_SCOPE_INVALID');
 const jobId=(value:string)=>id(value)+(options.pilotDate?':pilot:'+options.pilotDate:'');
 const vars=env as any,db=binding(),targetDate=options.targetDate||latestCompletedDate(),allStates=await updateStates(undefined,true),states=allStates.filter(s=>options.pilotDate?s.pilotDate===options.pilotDate:!s.pilotDate),now=Date.now();
 // A different date/namespace is not a review of a prior resource stop.
 // Preserve the existing same-job recovery rules; fence every other job in
 // this dataset before any lease, spool or official fetch can be started.
 let batchSize=validatedBatchSize(options.batchSize??WRITER_CONFIG.batchSize);
 const choices=vars.PREMIUM_DATA_UPSTREAM?(['replication'] as UpdateDataset[]):UPDATE_DATASETS.filter(d=>d!=='replication');
 if(dataset&&!choices.includes(dataset))throw Error('UPDATE_DATASET_NOT_ALLOWED');
 const due=choices.filter(d=>{const s=states.find(r=>r.dataset===d);if(!s)return true;if(['resource_exceeded','blocked_validation','blocked_dependency'].includes(s.status))return false;if(s.nextRetryAt>now)return false;return s.work||s.derivedWork||s.replicationCursor||s.cursor?s.work||s.derivedWork||s.replicationCursor||s.cursor<=targetDate:s.targetDate!==targetDate||s.status==='partial'||d==='etf'&&now-(s.lastAttemptAt||0)>3600_000||d==='derived:market'&&now-(s.lastAttemptAt||0)>600_000;}).sort((a,b)=>(states.find(r=>r.dataset===a)?.lastAttemptAt||0)-(states.find(r=>r.dataset===b)?.lastAttemptAt||0));
 const chosen=dataset||due[0];if(!chosen)return {status:choices.some(d=>{const s=states.find(r=>r.dataset===d);return s&&s.status!=='complete';})?'waiting':'caught-up',...(await updateStatus())};
 const current=states.find(s=>s.dataset===chosen);
 if(allStates.some(s=>s.dataset===chosen&&s!==current&&s.status==='resource_exceeded'))return {dataset:chosen,status:'resource_exceeded',lastError:'SOURCE_UPDATER_RESOURCE_REVIEW_REQUIRED'};
 let state=states.find(r=>r.dataset===chosen)||{dataset:chosen,...(options.pilotDate?{pilotDate:options.pilotDate}:{}),status:'pending',source:chosen.split(':')[1]||chosen,completeness:'unavailable',lastSuccessAt:null,effectiveTradeDate:null};
 if(chosen.endsWith(':TWSE'))validateNativeCheckpoint(state,jobId(chosen));
 if(startDate&&state.work&&state.cursor!==startDate)throw Error('UPDATE_IN_FLIGHT_DATE_CONFLICT');
 if(startDate&&(!validDate(startDate)||startDate>targetDate||Date.parse(targetDate)-Date.parse(startDate)>config.maxCalendarDays*86400000))throw Error('UPDATE_START_DATE_INVALID');
 if(['resource_exceeded','blocked_validation','blocked_dependency'].includes(state.status)&&!options.recoverInterrupted)return state;
 if(state.status==='resource_exceeded'&&options.recoverInterrupted&&state.writerRelease===WRITER_CONFIG.release)return {...state,recoveryDenied:'New verified writer release required; changing batch size cannot override the resource circuit'};
 if(state.nextRetryAt>now&&!options.recoverInterrupted)return {status:'retry-scheduled',dataset:chosen,nextRetryAt:state.nextRetryAt};
 const token=crypto.randomUUID(),claim=await db.prepare("INSERT INTO market_snapshot_jobs (id,lease_until,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET lease_until=excluded.lease_until,payload=json_set(market_snapshot_jobs.payload,'$.leaseToken',?) WHERE market_snapshot_jobs.lease_until<=? RETURNING payload").bind(jobId(chosen),now+config.leaseMs,JSON.stringify({...state,leaseToken:token}),token,now).first<any>();
 if(!claim||JSON.parse(claim.payload).leaseToken!==token)return {status:'already-running',dataset:chosen};
 state=JSON.parse(claim.payload);
 const pinnedBatch=(state.work||state.derivedWork)?.batchSize;if(pinnedBatch)batchSize=pinnedBatch;
 const assertLease=async()=>{const r=await db.prepare("SELECT lease_until FROM market_snapshot_jobs WHERE id=? AND json_extract(payload,'$.leaseToken')=?").bind(jobId(chosen),token).first<any>();if(!r||r.lease_until<=Date.now())throw Error('WRITER_LEASE_EXPIRED');};
 const save=async()=>db.prepare("UPDATE market_snapshot_jobs SET lease_until=0,payload=? WHERE id=? AND json_extract(payload,'$.leaseToken')=?").bind(JSON.stringify(state),jobId(chosen),token).run();
 if(['resource_exceeded','blocked_validation','blocked_dependency'].includes(state.status)&&!options.recoverInterrupted){await save();const {work,derivedWork,leaseToken,replicationCursor,...view}=state;return view;}
 if(state.status==='running'&&options.resumeVerifiedCheckpoint&&state.resumePolicy==='source-native-v1'&&state.work&&['validate','write','header','publish'].includes(state.work.stage))state={...state,status:'partial'};
 if(state.status==='running'&&!options.recoverInterrupted){state={...state,status:'resource_exceeded',lastError:'INVOCATION_INTERRUPTED_REQUIRES_REVIEW: termination cause must be checked in Worker logs',nextRetryAt:null,leaseToken:token};await save();return state;}
 state={...state,...(options.resumeVerifiedCheckpoint?{resumePolicy:'source-native-v1'}:{}),targetDate,lastAttemptAt:now,leaseToken:token,status:'running',writerRelease:WRITER_CONFIG.release,batchSize,stage:chosen==='derived:market'?'derive:'+(state.derivePhase||'summary'):chosen==='etf'?'fetch:single-etf':chosen==='replication'?'replicate':state.work?.stage||'fetch'};
 // Save the active stage BEFORE work. A hard 1102/termination cannot be caught,
 // so an expired running lease must fail closed rather than repeat that payload.
 await db.prepare("UPDATE market_snapshot_jobs SET payload=? WHERE id=? AND json_extract(payload,'$.leaseToken')=?").bind(JSON.stringify(state),jobId(chosen),token).run();
 const started=performance.now();let result:any;
 try{
  if(chosen.startsWith('price:')||chosen.startsWith('institutional:')){
   const market=chosen.split(':')[1] as 'TWSE'|'TPEx',price=chosen.startsWith('price:'),label=market==='TWSE'?'上市':'上櫃';
   state.cursor=startDate||state.cursor||await initialCursor(chosen,targetDate);
   const finish=()=>{state.effectiveTradeDate=state.cursor;state.lastCheckedDate=state.cursor;state.cursor=nextCalendarDate(state.cursor);state.work=null;state.materializeCursor=0;state.stage='fetch';state.completeness=result?.completeness||(chosen.startsWith('institutional:')?'partial':'complete');};
   if(state.work){
    if(state.work.stage!=='complete'){
     state.work=await stepRowWrite(state.work,price?rows=>completeOfficialPrices(rows,label,async date=>(await readSnapshot<any>(`official-price-day:${market}:${date}`,true))?.data?.rows||[]):undefined,assertLease);
     state.stage=state.work.stage;result={status:'batch-progress',batchId:state.work.batchId,totalItems:state.work.totalItems,processedItems:state.work.processedItems,metrics:state.work.metrics};
     if(state.work.stage==='complete'&&!price&&nativeDataset(state.work.key)){state.publication=(await readSnapshot<any>(state.work.key,true))?.data?.publication;}
     if(state.work.stage==='complete'&&price){const published=(await readSnapshot<any>(state.work.key,true))?.data;state.publication=state.work.publication||published.publication||state.publication;result.completeness=published.rows.every((r:any)=>!r.changeUnavailable)?'complete':'partial';finish();}
    }else if(state.work.key==='institutional-history:official-v1'){result={status:'ready',count:state.work.totalItems};finish();}
    else{
     const savedDay=await readSnapshot<any>(state.work.key,true),day=savedDay?.data;if(!day)throw Error('INSTITUTIONAL_PUBLISHED_DAY_MISSING');if(!state.publication&&nativeDataset(state.work.key))state.publication=await activateNativePublication(state.work.key,savedDay);
     result=await materializeInstitutionalBatch(day,state.materializeCursor||0,batchSize);state.materializeCursor=result.cursor;state.stage='materialize';
     if(result.done){const old=(await readSnapshot<any>('institutional-history:official-v1',true))?.data,other=(old?.rows||[]).filter((r:any)=>r.market!==label),oldDate=old?.dates?.[market==='TWSE'?'twse':'tpex'];
      const selected=oldDate>state.cursor?(old.rows||[]).filter((r:any)=>r.market===label):day.rows,dates={...old?.dates,[market==='TWSE'?'twse':'tpex']:oldDate>state.cursor?oldDate:state.cursor};
      state.work=await beginRowWrite('institutional-history:official-v1',{...old,rows:[...other,...selected],dates,sourceStatus:{...old?.sourceStatus,[market==='TWSE'?'twse':'tpex']:'fulfilled'},checkedAt:new Date().toISOString()},Object.values(dates).filter((d:any)=>validDate(d)).sort().at(-1) as string,jobId(chosen)+':aggregate',batchSize);state.stage='validate';
     }
    }
   }else if(state.cursor>targetDate){result={status:'caught-up'};}
   else if(!await db.prepare('SELECT key FROM data_snapshots WHERE key=?').bind((price?'official-price-day:':'institutional-history:market:')+market+':'+state.cursor).first()&&await confirmedClosedDate(state.cursor)){
    await writeSnapshot(`verified-market-closure:${market}:${state.cursor}`,{market,date:state.cursor,source:'TWSE official exchange calendar',status:'official-no-session'},null);state.lastCheckedDate=state.cursor;state.cursor=nextCalendarDate(state.cursor);result={status:'closed'};
   }else{
    const key=price?`official-price-day:${market}:${state.cursor}`:`institutional-history:market:${market}:${state.cursor}`,existing=(await readSnapshot<any>(key,true))?.data;
    if(existing?.rows?.length){if(nativeDataset(key)){const saved=await readSnapshot<any>(key,true);await verifyNativePublication(key,existing,state.cursor);state.publication=await activateNativePublication(key,saved);}
     assertDataset(price?'rawPrice':'institutional',price?[existing.rows[0]]:existing,{market:label,symbol:price?existing.rows[0].symbol:undefined});
     if(price){result={status:'already-published',count:existing.rows.length,completeness:existing.rows.every((r:any)=>!r.changeUnavailable)?'complete':'partial'};finish();}
     else{state.work={key,stage:'complete',totalItems:existing.rows.length};state.stage='materialize';result={status:'already-published'};}
    }else if(performance.now()-started>2000){
     // Calendar discovery has its own durable cache. Do not stack its 8s
     // deadline with a new 10s market fetch under the 12s capability budget.
     // The same cursor resumes on the next authenticated checkpoint request.
     state.stage='calendar-checked';result={status:'calendar-checkpoint'};
    }else{
     let data:any;if(price){const rows=await officialDay(label,state.cursor,{persist:false});data={market:label,source:market,tradeDate:state.cursor,rows};}
     else{const raw=await institutionalSource(market,state.cursor);if(market==='TPEx'&&isTpexNoData(state.cursor,raw)||market==='TWSE'&&/沒有符合條件/.test(String(raw?.stat)))throw Error('INSTITUTIONAL_DISCLOSURE_PENDING');data=market==='TWSE'?normalizeTwseDay(state.cursor,raw):normalizeTpexDay(state.cursor,raw);}
     state.work=await beginRowWrite(key,data,state.cursor,jobId(chosen),batchSize);state.stage='validate';result={status:'fetched',count:state.work.totalItems};
    }
   }
   state.status=!state.work&&state.cursor>targetDate?'complete':'partial';
  }else if(chosen==='derived:market'){
   // Each phase gets its own invocation. Never combine 20-day replay, heatmap
   // and star-map computation with a source write or another derived phase.
   const phase=state.derivePhase||'summary';state.stage='derive:'+phase+':'+(state.derivedWork?.stage||'prepare');
   if(state.derivedWork){
    state.derivedWork=await stepRowWrite(state.derivedWork,undefined,assertLease);state.status='partial';result={status:'derived-batch',batchId:state.derivedWork.batchId,processedItems:state.derivedWork.processedItems,totalItems:state.derivedWork.totalItems};
    if(state.derivedWork.stage==='complete'){state.effectiveTradeDate=state.derivedWork.date;state.derivedWork=null;state.derivePhase=phase==='summary'?'heatmap':'history';result.status='derived-published';}
   }else if(phase==='summary'||phase==='heatmap'){
    const prepared:any=phase==='summary'?await refreshMarketFlowFromSnapshots('summary',{publish:false}):await refreshHeatmapFromSnapshot({publish:false});
    state.derivedWork=await beginRowWrite(prepared.snapshotKey,prepared.data,prepared.data.date||prepared.data.dataDate,jobId(chosen)+':'+phase,batchSize);state.status='partial';result={status:'derived-prepared',totalItems:state.derivedWork.totalItems};
   }
   else{const deps=await db.prepare("SELECT key,data_date FROM data_snapshots WHERE key>=? AND key<? ORDER BY key").bind('official-price-day:','official-price-day:\uffff').all<any>();const tw=(deps.results||[]).filter((r:any)=>r.key.startsWith('official-price-day:TWSE:')).map((r:any)=>r.data_date).sort().at(-1),tp=(deps.results||[]).filter((r:any)=>r.key.startsWith('official-price-day:TPEx:')).map((r:any)=>r.data_date).sort().at(-1);
    if(!tw||!tp||tw!==tp)throw Error('DERIVED_DEPENDENCY_PENDING: TWSE='+tw+'; TPEx='+tp+'; full-market history retained');
    throw Error('DERIVED_HISTORY_REQUIRES_BOUNDED_REPLAY');
   }
   state.completeness='partial';
  }else if(chosen==='etf'){
   state.stage='fetch:single-etf';result=await runEtfBackfill(false,false,{batchSize:1,concurrency:1});state.status=result.remainingDue||result.retryQueueCount?'partial':'complete';
   const p=await db.prepare('SELECT MAX(current_date) AS date FROM production_etf_universe').first<any>();state.effectiveTradeDate=p?.date||state.effectiveTradeDate;state.completeness=result.retryQueueCount?'partial':'complete';
  }else{
   state.stage='replicate';state.passWatermark=state.passWatermark||Date.now();result=await syncPremiumDataset(state.replicationCursor||null,state.completedWatermark||0,state.passWatermark);
   if(!result.nextCursor){state.completedWatermark=result.watermark;state.passWatermark=null;}state.replicationCursor=result.nextCursor;state.effectiveTradeDate=[result.effectiveTradeDate,state.effectiveTradeDate].filter(Boolean).sort().at(-1);state.status=result.nextCursor?'partial':'complete';state.completeness=result.nextCursor?'partial':'complete';state.source='Premium trusted published snapshots';
  }
  state={...state,lastSuccessAt:Date.now(),lastError:null,nextRetryAt:null,attempts:0,lastResult:result};
 }catch(e){const message=e instanceof Error?e.message:String(e),reason=message==='OFFICIAL_CONFIRMED_NO_SESSION'?'OFFICIAL_DISCLOSURE_PENDING':message,resource=resourceExceeded(e),transient=retryableSourceError(e)||/DISCLOSURE_PENDING|PREMIUM_SYNC_VERSION_CHANGED/.test(reason),dependency=/DERIVED_/.test(reason);
  if(chosen==='replication'&&reason==='PREMIUM_SYNC_VERSION_CHANGED'){state.replicationCursor=null;state.passWatermark=null;}
  state={...state,status:resource?'resource_exceeded':dependency?'blocked_dependency':transient?'retry':'blocked_validation',lastError:reason.slice(0,500),attempts:(state.attempts||0)+1,
   ...(reason==='WRITER_ROW_COUNT_INVALID'&&(e as any)?.validationEvidence?{validationEvidence:(e as any).validationEvidence}:{})};
  state.nextRetryAt=transient?(state.attempts>=3?Date.now()+86400000:Date.now()+retryDelay(state.attempts)):null;
  console.error('premium_update_failure',JSON.stringify({dataset:chosen,stage:state.stage,batchId:(state.work||state.derivedWork)?.batchId,count:(state.work||state.derivedWork)?.pending?.count,status:state.status,reason:state.lastError,nextRetryAt:state.nextRetryAt,validationEvidence:state.validationEvidence}));
 }
 state.lastWallTimeMs=performance.now()-started;const pendingWork=state.work||state.derivedWork;state.pendingBatches=pendingWork?Math.ceil((pendingWork.totalItems-pendingWork.processedItems)/batchSize):0;
 await save();console.info('premium_update_checkpoint',JSON.stringify({dataset:chosen,status:state.status,stage:state.stage,batchId:(state.work||state.derivedWork)?.batchId,cursor:state.cursor,processedItems:(state.work||state.derivedWork)?.processedItems,wallTimeMs:state.lastWallTimeMs,metrics:(state.work||state.derivedWork)?.metrics}));
 // Return progress, never the spool, pending rows, lease token or sync cursor.
 const {work,derivedWork,leaseToken,replicationCursor,...view}=state;return {...view,batchId:(work||derivedWork)?.batchId,processedItems:(work||derivedWork)?.processedItems,totalItems:(work||derivedWork)?.totalItems};
}
