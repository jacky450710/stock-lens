import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {checksum} from './premium-batch-writer';
import {DATA_UPDATE_CONFIG} from './data-update-policy';
const sourceId='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
const datasets=['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx'];
function binding(){if(hosting.project_id!==sourceId||(env as any).PREMIUM_DATA_UPSTREAM)throw Error('VERIFICATION_SOURCE_ONLY');return (env as any).DB as D1Database;}
async function inspect(dataset:string){
 if(!datasets.includes(dataset))throw Error('VERIFICATION_DATASET_INVALID');
 const db=binding(),id=DATA_UPDATE_CONFIG.version+':'+dataset,row=await db.prepare('SELECT payload,lease_until FROM market_snapshot_jobs WHERE id=?').bind(id).first<any>();
 if(!row)throw Error('VERIFICATION_CHECKPOINT_MISSING');
 const state=JSON.parse(row.payload),work=state.work;
 const key=work?.key||(state.cursor?(dataset.startsWith('price:')?'official-price-day:':'institutional-history:market:')+dataset.split(':')[1]+':'+state.cursor:null);
 const snapshot=key?await db.prepare('SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?').bind(key).first<any>():null;
 const backup={key,generation:snapshot?.payload||null,date:snapshot?.data_date||null,updatedAt:snapshot?.updated_at||null},backupChecksum=await checksum(JSON.stringify(backup));
 let batch:any=null;
 if(work?.lastWrite){const r=await db.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(work.generation,work.lastWrite.index).first<any>();
  const digest=r?await checksum(r.payload):null;let count=0;try{count=JSON.parse('['+(r.payload.startsWith(',')?r.payload.slice(1):r.payload)+']').length;}catch{}
  batch={index:work.lastWrite.index,checksum:digest,recordCount:count,verified:digest===work.lastWrite.digest&&count===work.lastWrite.count};
 }
 return {id,row,state,work,view:{dataset,status:state.status,cursor:state.cursor,stage:work?.stage||state.stage||null,workId:work?await checksum(work.generation):null,batchSize:work?.batchSize||state.batchSize||null,processedItems:work?.processedItems||0,totalItems:work?.totalItems||null,leaseActive:row.lease_until>Date.now(),backup,backupChecksum,batch,publicationVerified:false,replicationVerified:false}};
}
export async function writerVerification(operation:string,dataset:string,body:any={}){
 const started=performance.now(),current=await inspect(dataset);if(operation==='inspect')return current.view;
 if(!['replay-last-batch','abort-unpublished'].includes(operation))throw Error('VERIFICATION_OPERATION_INVALID');
 if(!current.work||body.workId!==current.view.workId||body.expectedSnapshotChecksum!==current.view.backupChecksum)throw Error('VERIFICATION_BACKUP_OR_WORK_CHANGED');
 if(current.row.lease_until>Date.now()||['running','resource_exceeded'].includes(current.state.status))throw Error('VERIFICATION_JOB_NOT_IDLE');
 if(current.work.stage==='complete'||current.view.backup.generation?.includes(current.work.generation))throw Error('VERIFICATION_ALREADY_PUBLISHED');
 const db=binding(),until=Date.now()+15000;
 const lease=await db.prepare('UPDATE market_snapshot_jobs SET lease_until=? WHERE id=? AND lease_until<=? AND payload=? RETURNING payload').bind(until,current.id,Date.now(),current.row.payload).first<any>();
 if(!lease)throw Error('VERIFICATION_LEASE_CONFLICT');
 try{
  if(operation==='replay-last-batch'){
   if(!current.view.batch?.verified)throw Error('VERIFICATION_NO_COMMITTED_BATCH');
   const r=await db.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').bind(current.work.generation,current.work.lastWrite.index).first<any>();
   if(!r||await checksum(r.payload)!==current.work.lastWrite.digest)throw Error('VERIFICATION_BATCH_CHANGED');
   const result=await db.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?) ON CONFLICT(key,chunk_index) DO NOTHING').bind(current.work.generation,current.work.lastWrite.index,r.payload).run();
   const after=await inspect(dataset);if(result.meta.changes!==0||!after.view.batch?.verified||after.row.payload!==current.row.payload||after.view.backupChecksum!==current.view.backupChecksum)throw Error('VERIFICATION_IDEMPOTENCY_FAILED');
   const proof={release:'premium-writer-v25b-1',dataset,workId:current.view.workId,recordCount:after.view.batch.recordCount,checksum:after.view.batch.checksum,idempotent:true,checkpointUnchanged:true,trustedSnapshotUnchanged:true,publicationVerified:false,replicationVerified:false,verifiedAt:new Date().toISOString(),wallTimeMs:performance.now()-started};
   await db.prepare('INSERT INTO market_snapshot_jobs (id,lease_until,payload) VALUES (?,0,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').bind('premium-verification:'+dataset,JSON.stringify(proof)).run();return proof;
  }
  // Roll back ONLY this job's unpublished candidate and private spool. Never
  // restore a public pointer or delete official/member rows during a smoke test.
  if(!current.work.inputKey.startsWith('premium-input:'))throw Error('VERIFICATION_SPOOL_INVALID');
  await db.batch([db.prepare('DELETE FROM data_snapshot_chunks WHERE key=?').bind(current.work.generation),db.prepare('DELETE FROM data_snapshot_chunks WHERE key=?').bind(current.work.inputKey),db.prepare('DELETE FROM data_snapshots WHERE key=?').bind(current.work.inputKey)]);
  const {work,leaseToken,...state}=current.state;
  await db.prepare('UPDATE market_snapshot_jobs SET payload=? WHERE id=? AND lease_until=?').bind(JSON.stringify({...state,status:'partial',stage:'fetch',materializeCursor:0,pendingBatches:0,lastResult:{status:'verification-rollback-before-publication'}}),current.id,until).run();
  const after=await inspect(dataset);if(after.work||after.view.backupChecksum!==current.view.backupChecksum)throw Error('VERIFICATION_ROLLBACK_READBACK');return {rolledBack:true,trustedSnapshotUnchanged:true,checkpointCursor:after.view.cursor};
 }finally{await db.prepare('UPDATE market_snapshot_jobs SET lease_until=0 WHERE id=? AND lease_until=?').bind(current.id,until).run();}
}
