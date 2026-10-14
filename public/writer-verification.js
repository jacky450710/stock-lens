// Owner-operated console helper; no credentials, cookies or member data are read.
// Import only on the Premium SOURCE Site, while signed in as its Site owner.
const SOURCE='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
let plan=null,lastCandidate=null;
const allowed=['price:TWSE','price:TPEx','institutional:TWSE','institutional:TPEx'];
async function call(body=null,query=''){
 const response=await fetch('/internal/data-update'+query,{method:body?'POST':'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
 const text=await response.text();if(/1102|exceeded resource limits/i.test(text))throw Error('STOP: resource limit; do not retry this work');
 let data;try{data=JSON.parse(text)}catch{throw Error('STOP: response is not valid JSON');}
 if(!response.ok)throw Error('STOP: '+(data.error||'HTTP '+response.status));return data;
}
function download(value,label){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='stock-lens-'+label+'-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function inspect(dataset){return call(null,'?'+new URLSearchParams({operation:'inspect',dataset}));}
async function context(){const status=await call();if(status.writer?.projectId!==SOURCE||status.writer?.release!=='premium-writer-v25b-1'||status.writer.historyReplayEnabled!==false)throw Error('STOP: wrong Site or Writer release');return status;}
export const writerAdmin={
 async prepare(dataset='price:TPEx'){
  if(!allowed.includes(dataset))throw Error('STOP: unsupported smoke dataset');
  const status=await context(),before=await inspect(dataset);
  if(before.leaseActive||before.workId||['running','resource_exceeded'].includes(before.status))throw Error('STOP: another job or interrupted workload requires review');
  plan={dataset,status,before,preparedAt:new Date().toISOString()};download(plan,'writer-backup');
  return {ready:true,dataset,backupDownloaded:true,warning:'Confirm the backup was saved before verify(). No write has run.'};
 },
 async verify({acknowledgeBackup=false,rollbackAfter=true}={}){
  if(!plan||!acknowledgeBackup)throw Error('STOP: prepare() and acknowledge the saved backup first');
  await context();const before=await inspect(plan.dataset);if(before.workId||before.leaseActive||before.cursor!==plan.before.cursor)throw Error('STOP: checkpoint changed since backup');
  let ready=null;
  // Bound even the operator loop. Closed sessions may advance one checkpoint;
  // no publication call is made by this smoke procedure.
  for(let i=0;i<12;i++){
   const result=await call({dataset:plan.dataset,batchSize:5});
   if(['retry','retry-scheduled','resource_exceeded','blocked_validation','blocked_dependency','already-running','complete','caught-up','waiting'].includes(result.status))return {status:'blocked',reason:result.lastError||result.status,publicationVerified:false,replicationVerified:false};
   const state=await inspect(plan.dataset);
   if(state.batch?.verified&&state.processedItems>0){ready=state;break;}
   if(state.stage==='publish'||state.stage==='complete')throw Error('STOP: publication boundary reached unexpectedly');
  }
  if(!ready)return {status:'blocked',reason:'Smoke budget exhausted; inspect before continuing'};
  lastCandidate=ready;download({plan,ready},'writer-candidate-backup');
  const proof=await call({operation:'replay-last-batch',dataset:plan.dataset,workId:ready.workId,expectedSnapshotChecksum:ready.backupChecksum});
  if(!proof.idempotent||!proof.checkpointUnchanged||!proof.trustedSnapshotUnchanged)throw Error('STOP: readback or idempotency failed');
  const rollback=rollbackAfter?await this.rollback():null;download({proof,rollback},'writer-smoke-proof');
  return {status:'pass',proof,rollback,notice:'Only bounded staged writing is verified. Official publication, Locked replication and platform CPU/memory still require separate acceptance. Do not enable the schedule.'};
 },
 async rollback(){
  if(!plan||!lastCandidate)throw Error('STOP: no matching candidate backup');
  const result=await call({operation:'abort-unpublished',dataset:plan.dataset,workId:lastCandidate.workId,expectedSnapshotChecksum:lastCandidate.backupChecksum});
  lastCandidate=null;return result;
 },
 async status(){return context();}
};
