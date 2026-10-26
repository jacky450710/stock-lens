import {checkpointProgress,NATIVE_BACKGROUND} from './source-update-health';
import {nativePublicationVersions} from './native-publication';
/** Called only after the existing Site owner check; never passed through Reader. */
export async function ownerUpdateMonitor(db:any,cycle:any,writerEnabled:boolean,recoveryStatus:string,pilotDate?:string){
 const progress=[];
 for(const dataset of ['price:TWSE','institutional:TWSE']){
  const row=await db.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').bind('premium-update-v24:'+dataset+(pilotDate?':pilot:'+pilotDate:'')).first();
  let state:any=null;try{state=row?JSON.parse(row.payload):null;}catch{state={status:'blocked_validation',lastError:'SOURCE_UPDATER_CHECKPOINT_CORRUPT'};}
  let publication:any=null;try{publication=(await nativePublicationVersions(dataset as any))[0]||null;}catch{state={...state,status:'blocked_validation',lastError:'SOURCE_UPDATER_CHECKPOINT_CORRUPT'};}
  progress.push({dataset,...checkpointProgress(state),publishedDate:publication?.tradeDate||null,lastPublishedAt:publication?.publishedAt||null,recordCount:publication?.recordCount||null,completeness:publication?.completeness||'unavailable'});
 }
 return {...cycle,writerEnabled,recoveryStatus,background:NATIVE_BACKGROUND,continuousAutoUpdateEnabled:false,progress};
}
