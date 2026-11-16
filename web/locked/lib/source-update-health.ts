import {validDate} from './data-integrity';
export const NATIVE_BACKGROUND={status:'BACKGROUND_NOT_SUPPORTED',enabled:false,reason:'UNATTENDED_WRITER_ACCESS_NOT_VERIFIED',foregroundAvailable:true} as const;
export function updateErrorClass(error:unknown){
 const s=String(error||'');
 if(/1102|resource_exceeded|resource.*(?:cpu|memory)|RESOURCE_REVIEW|SQL_BUDGET|QUERY_ROW_BUDGET|STEP_DEADLINE/i.test(s))return 'RESOURCE_LIMIT';
 if(/CHECKPOINT|CHECKSUM|CHAIN_MISMATCH|WRITER_INPUT_MISSING|GENERATION_INCOMPLETE|PENDING_CHECKSUM|INVOCATION_INTERRUPTED/i.test(s))return 'CHECKPOINT_INVALID';
 if(/DISCLOSURE_PENDING|NO_DATA|NOT_PUBLISHED/i.test(s))return 'OFFICIAL_PENDING';
 if(/TIMEOUT|timed out|abort/i.test(s))return 'SOURCE_TIMEOUT';
 if(/HTTP_(429|5\d\d)|network|ECONN/i.test(s))return 'SOURCE_TEMPORARY';
 if(/OWNER_REQUIRED|UNAUTHORIZED|CSRF|RECOVERY_REQUIRED|CAPABILITY_DENIED|LEASE_LOST|LEASE_EXPIRED/i.test(s))return 'SAFETY_STOP';
 return s?'VALIDATION_REJECTED':null;
}
export function checkpointProgress(state:any){
 const w=state?.work;
 return {stage:typeof state?.stage==='string'?state.stage:null,processedItems:Number.isSafeInteger(w?.processedItems)?w.processedItems:0,totalItems:Number.isSafeInteger(w?.totalItems)?w.totalItems:null,cursor:validDate(state?.cursor||'')?state.cursor:null,status:state?.status||'not-started',lastErrorClass:updateErrorClass(state?.lastError),nextRetryAt:Number.isFinite(state?.nextRetryAt)?state.nextRetryAt:null,waitingForOfficial:updateErrorClass(state?.lastError)==='OFFICIAL_PENDING',safetyStopped:['resource_exceeded','blocked_validation','blocked_dependency'].includes(state?.status)};
}
export function validateNativeCheckpoint(state:any,jobId:string){
 const w=state?.work;if(!w)return;
 if(!validDate(state.cursor||'')||!['validate','write','header','publish','complete'].includes(w.stage))throw Error('SOURCE_UPDATER_CHECKPOINT_CORRUPT');
 const market=state.dataset?.split(':')[1],day=(state.dataset?.startsWith('price:')?'official-price-day:':'institutional-history:market:')+market+':'+state.cursor;
 if(w.key!==day&&!(state.dataset?.startsWith('institutional:')&&w.key==='institutional-history:official-v1'))throw Error('SOURCE_UPDATER_CHECKPOINT_CORRUPT');
 if(w.stage==='complete'){if(!Number.isSafeInteger(w.totalItems)||w.totalItems<1||w.totalItems>3000)throw Error('SOURCE_UPDATER_CHECKPOINT_CORRUPT');return;}
 if(!Number.isSafeInteger(w.totalItems)||w.totalItems<1||w.totalItems>3000||!Number.isSafeInteger(w.cursor)||w.cursor<0||w.cursor>w.totalItems||!Number.isInteger(w.batchSize)||w.batchSize<1||w.batchSize>50||typeof w.inputKey!=='string'||!w.inputKey.startsWith('premium-input:'+jobId+':')||typeof w.generation!=='string'||!w.generation.startsWith(w.key+':'))throw Error('SOURCE_UPDATER_CHECKPOINT_CORRUPT');
 if(w.stage==='write'&&(!w.pending||typeof w.pending.text!=='string'||!Number.isInteger(w.pending.count)||w.pending.count<1||w.pending.count>w.batchSize||!/^([a-f0-9]{64})$/.test(w.pending.digest||'')))throw Error('SOURCE_UPDATER_CHECKPOINT_CORRUPT');
}
/** Public projection accepts verified publication metadata only; no job state. */
export function publicUpdateAvailability(versions:any[],online:any[],writerEnabled:boolean){
 const pub=(dataset:string)=>versions.find(v=>v.dataset===dataset&&v.verified===true);
 const price=pub('price:TWSE'),institutional=pub('institutional:TWSE');
 const latest=(dataset:string)=>{const date=online.find(v=>v.dataset===dataset)?.tradeDate;return validDate(date||'')?date:null;};
 return {latestOnlinePriceDate:latest('price:TWSE'),latestOnlineInstitutionalDate:latest('institutional:TWSE'),persistedPriceDate:price?.tradeDate||null,persistedInstitutionalDate:institutional?.tradeDate||null,lastPricePublishedAt:price?.publishedAt||null,lastInstitutionalPublishedAt:institutional?.publishedAt||null,priceAvailable:!!price,institutionalAvailable:!!institutional,writerEnabled,continuousAutoUpdateEnabled:false,background:NATIVE_BACKGROUND.status};
}
