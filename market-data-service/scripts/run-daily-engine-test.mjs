// Owner-local, fixed independent TEST resources only. No login, Sites or formal resources.
// One explicit run: fresh private backup -> apply only pending additive migration ->
// deploy with Cron OFF -> bounded official test-day jobs -> authenticated readback.
import {readFileSync,mkdirSync,writeFileSync,readdirSync} from 'node:fs';import {resolve} from 'node:path';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import {build} from 'esbuild';import {pathToFileURL} from 'node:url';
import {hiddenTestKey} from './secure-test-input.mjs';import {checkRemoteTest,readRemoteTest} from './remote-test-policy.mjs';import {ensurePinnedWrangler,wranglerInvocation,requireProcessSuccess,nestedFailure} from './remote-backup-runtime.mjs';
process.chdir(resolve(import.meta.dirname,'..'));
if(process.argv.slice(2).join(' ')!=='--env test --ack-isolated-test-write')throw Error('EXPLICIT_ISOLATED_TEST_WRITE_ACK_REQUIRED');
const policy=checkRemoteTest(readRemoteTest(),'test'),origin='https://stock-lens-market-data-test.jacky450710.workers.dev';
const directory=resolve('.local/daily-engine-test');mkdirSync(directory,{recursive:true,mode:0o700});
const env={...process.env,CLOUDFLARE_ACCOUNT_ID:policy.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'};
let wranglerEntry;
let stage='secure-key-entry';const receipt={account:policy.account,databaseId:policy.databaseId,origin,cronEnabled:false,sitesChanged:false,formalD1Writes:0,stage,status:'running',rows:[]};
const save=()=>writeFileSync(directory+'/receipt.json',JSON.stringify(receipt,null,2),{mode:0o600});
function child(args,body){const started=Date.now();const r=spawnSync(process.execPath,args,{input:body,encoding:'utf8',timeout:900000,maxBuffer:16000000,env,windowsHide:true,shell:false});try{return requireProcessSuccess(r,stage,{elapsedMs:Date.now()-started});}catch(e){e.diagnostic=nestedFailure(r.stderr)||e.diagnostic;throw e;}}
const wrangler=(args,body)=>child(wranglerInvocation(wranglerEntry??=ensurePinnedWrangler(),[...args,'--config',resolve('wrangler.remote-test.jsonc'),'--env','test']),body);
try{
 const reader=await hiddenTestKey('Existing independent TEST READER_KEY (hidden, unchanged): '),updater=await hiddenTestKey('New independent TEST UPDATER_KEY, save in your password manager (hidden): ');
 if(!/^[\x21-\x7e]{32,256}$/.test(reader)||!/^[\x21-\x7e]{32,256}$/.test(updater)||reader===updater)throw Error('DISTINCT_TEST_KEYS_REQUIRED');
 stage='current-test-data-private-backup';child([resolve('scripts/remote-test-ops.mjs'),'backup','--env','test']);
 stage='pending-additive-test-migration';child([resolve('scripts/remote-test-ops.mjs'),'migrate','--env','test']);
 stage='configure-updater-only';wrangler(['secret','bulk'],JSON.stringify({UPDATER_KEY:updater}));
 stage='deploy-cron-disabled-engine';const output=wrangler(['deploy','--var','SERVICE_ENABLED:1','--var','ALLOW_FIXTURES:0','--var','ALLOW_OFFICIAL_FETCH:1','--var','DATASET_ENGINE_ENABLED:1','--var','ENGINE_SCHEDULE_ENABLED:0','--var','DAILY_UPDATE_ENABLED:0','--var','TEST_SCHEDULE_ENABLED:0']);
 receipt.workerVersionId=output.match(/(?:Current Version ID|Version ID):\s*([a-f0-9-]{36})/i)?.[1]??null;
 if(!receipt.workerVersionId)throw Error('ACTUAL_WORKER_VERSION_MISSING_STOP');save();
 await build({entryPoints:['src/client.ts'],bundle:true,format:'esm',platform:'node',outfile:directory+'/client.mjs',tsconfig:'tsconfig.json'});
 const client=await import(pathToFileURL(directory+'/client.mjs'));
 const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canonical).join(',')+']':'{'+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 const hash=value=>createHash('sha256').update(value).digest('hex');
 async function call(role,key,method,path,data){const body=data?canonical(data):'';const r=await fetch(new URL(path,origin),{method,headers:await client.signedHeaders(key,role,method,path,body),...(body?{body}:{}),redirect:'manual',signal:AbortSignal.timeout(20000)});if(!r.ok){let code='HTTP_'+r.status;try{const e=await r.json();if(/^[A-Z0-9_]+$/.test(e.error))code=e.error;}catch{}const e=Error(code);e.status=r.status;throw e;}return r.json();}
 stage='current-day-controlled-update';const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());receipt.requestedDate=date;const until=Date.now()+4*3600000;
 for(let tick=0;tick<500&&Date.now()<until;tick++){
  try{const step=await call('updater',updater,'POST','/update/run',{});if(step.status==='waiting-official-check-window')throw Error('OFFICIAL_CHECK_WINDOW_NOT_OPEN_STOP');console.log(JSON.stringify({stage,tick,dataset:step.dataset,date:step.date,status:step.status??step.job?.stage,jobId:step.jobId??step.job?.id??null,steps:step.steps}));}
  catch(e){if([401,403,429].includes(e.status)||!e.status||/^(AUTH_|UPDATER_|SERVICE_DISABLED|DATASET_ENGINE_DISABLED|REQUEST_REJECTED)/.test(e.message))throw e;console.log(JSON.stringify({stage,tick,errorCode:/^[A-Z0-9_]+$/.test(e.message)?e.message:'SOURCE_OR_JOB_FAILED'}));}
  const status=await call('reader',reader,'GET','/v1/update-status');receipt.engineStatus=status;save();
  const days=status.datasets.map(d=>d.rows.find(r=>r.trade_date===date));
  if(days.every(r=>r&&['complete','failed','resource_exceeded'].includes(r.stage)))break;
  if(tick===499||Date.now()+31000>=until)throw Error('BOUNDED_RUN_LIMIT_STOP_NO_RETRY');
  await new Promise(r=>setTimeout(r,31000)); // updater role has 2/minute limit; never loops without a finite ceiling
 }
 stage='verified-reader-readback';
 for(const dataset of ['TWSE:price','TPEx:price','TWSE:institutional','TPEx:institutional']){
  const metric=receipt.engineStatus.datasets.find(d=>d.dataset===dataset);if(!metric?.rows.some(r=>r.trade_date===date&&r.stage==='complete'))continue;
  if(dataset==='TWSE:price'){const r=await client.readCompatibleSnapshot(origin,reader,date);receipt.rows.push({dataset,date,count:r.data.rows.length,rootHash:r.rootHash,completeness:r.data.completeness});continue;}
  let cursor=0,generation='',root='',chain='0'.repeat(64),count=0,total=0,pages=0;
  for(;;){if(pages++>=30)throw Error('READER_PAGE_LIMIT');const path='/v1/dataset?'+new URLSearchParams({dataset,date,cursor:String(cursor),...(generation?{generation}:{})});const page=await call('reader',reader,'GET',path);
   if(page.protocol!=='stock-lens-dataset-reader-v1'||page.dataset!==dataset||page.dataDate!==date||page.cursor!==count||page.metadata?.completeness!=='partial'||!Array.isArray(page.records)||!page.records.length)throw Error('READER_SCOPE_INVALID');
   if(!generation){generation=page.generation;root=page.rootHash;total=page.recordCount;}if(page.generation!==generation||page.rootHash!==root||page.recordCount!==total||total<1||total>2000)throw Error('READER_VERSION_INVALID');
   for(const record of page.records){if(record.ordinal!==count++||hash(canonical(record.row))!==record.sha256)throw Error('READER_ROW_HASH_INVALID');chain=hash(chain+':'+record.sha256);}if(page.nextCursor===null)break;if(page.nextCursor!==count)throw Error('READER_CURSOR_INVALID');cursor=count;
  }
  if(count!==total||chain!==root)throw Error('READER_ROOT_INVALID');receipt.rows.push({dataset,date,count,rootHash:root,completeness:'partial'});
 }
 receipt.status='remote-test-readback-complete-or-partial';receipt.stage='complete';receipt.tenTradingDayAcceptance='not-certified';save();console.log(JSON.stringify(receipt,null,2));
}catch(e){receipt.stage=stage;receipt.status='stopped';receipt.errorCode=/^[A-Z0-9_]+$/.test(e.message)?e.message:'OPERATION_FAILED_STOP_NO_RETRY';if(e.diagnostic)receipt.diagnostic=e.diagnostic;save();console.error(JSON.stringify({stage,errorCode:receipt.errorCode,diagnostic:receipt.diagnostic??null,cronEnabled:false,stop:true}));process.exitCode=1;}
