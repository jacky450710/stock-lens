// Owner-local continuation AFTER verified backup and migrations. No login,
// backup, migrations, restore, Sites operations or Cron enablement here.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
import {checkRemoteTest,readRemoteTest} from './remote-test-policy.mjs';
import {npmEntry,wranglerInvocation,requireProcessSuccess} from './remote-backup-runtime.mjs';
import {hiddenTestKey} from './secure-test-input.mjs';
process.chdir(resolve(import.meta.dirname,'..'));
if(process.argv.slice(2).join(' ')!=='--env test')throw Error('EXPLICIT_TEST_ENV_REQUIRED');
const policy=checkRemoteTest(readRemoteTest(),'test'),directory=resolve('.local/remote-test');mkdirSync(directory,{recursive:true,mode:0o700});
const hash=x=>createHash('sha256').update(x).digest('hex');
const receipt=JSON.parse(readFileSync(directory+'/migration-receipt.json','utf8'));
const migrationsHash=hash(['0001_market.sql','0002_transaction_guards.sql'].map(n=>readFileSync('migrations/'+n)).join('\n'));
if(receipt.account!==policy.account||receipt.databaseId!==policy.databaseId||receipt.migrationsHash!==migrationsHash)throw Error('COMPLETED_MIGRATION_RECEIPT_MISMATCH_NO_RERUN');
const keys={admin:await hiddenTestKey('New independent TEST ADMIN_KEY (32-256 ASCII, hidden): '),reader:await hiddenTestKey('Different independent TEST READER_KEY (hidden): ')};
if(typeof keys.admin!=='string'||typeof keys.reader!=='string'||!/^[\x21-\x7e]{32,256}$/.test(keys.admin)||!/^[\x21-\x7e]{32,256}$/.test(keys.reader)||keys.admin===keys.reader)throw Error('DISTINCT_NEW_ASCII_TEST_KEYS_REQUIRED');
let stage='deploy-disabled';const state={account:policy.account,databaseId:policy.databaseId,worker:policy.worker,date:'2026-10-20',migration:'already completed; not rerun',cron:'not enabled',sitesModified:false};
const save=()=>writeFileSync(directory+'/deployment-completion.json',JSON.stringify(state,null,2),{mode:0o600});
const environment={...process.env,CLOUDFLARE_ACCOUNT_ID:policy.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',FORCE_COLOR:'0',NO_COLOR:'1'};
function child(file,args,body){
 const result=spawnSync(process.execPath,[resolve(file),...args],{input:body,encoding:'utf8',maxBuffer:16000000,timeout:900000,env:environment,windowsHide:true});
 try{return requireProcessSuccess(result,stage);}catch(error){
  for(const line of String(result.stderr||'').split(/\r?\n/)){try{
   const r=JSON.parse(line);
   if(r.event==='remote_test_operation_failed'&&/^[a-z-]{1,80}$/.test(r.stage)&&/^[A-Z0-9_]+$/.test(r.errorClass))error.diagnostic={stage:r.stage,exitCode:Number.isInteger(r.exitCode)?r.exitCode:null,errorClass:r.errorClass};
   else if(/^[A-Z0-9_]+$/.test(r.error||''))error.diagnostic={stage,exitCode:result.status,errorClass:r.error};
  }catch{}}
  error.diagnostic??={stage,errorClass:'CHILD_OPERATION_FAILED'};throw error;
 }
}
function operate(action){
 state.workerVersionId=null;
 const output=child('scripts/remote-test-ops.mjs',[action,'--env','test']);
 for(const line of output.split(/\r?\n/)){try{const r=JSON.parse(line);if(r.workerUrls?.[0])state.url=r.workerUrls[0];if(r.workerVersionId)state.workerVersionId=r.workerVersionId;}catch{}}
 console.log(JSON.stringify({stage,status:'pass',...(state.url?{url:state.url}:{}),...(state.workerVersionId?{workerVersionId:state.workerVersionId}:{})}));save();
}
try{
 operate('deploy-disabled');
 stage='configure-new-test-secrets';
 const secretInput=JSON.stringify({ADMIN_KEY:keys.admin,READER_KEY:keys.reader});
 const result=spawnSync(process.execPath,wranglerInvocation(npmEntry(),['secret','bulk','--config',resolve('wrangler.remote-test.jsonc'),'--env','test']),{input:secretInput,encoding:'utf8',maxBuffer:16000000,timeout:300000,env:environment,windowsHide:true});
 requireProcessSuccess(result,stage);console.log(JSON.stringify({stage,status:'pass',secretValuesPrinted:false}));
 stage='enable-test-service';operate('enable');
 if(!state.url||!/^https:\/\/stock-lens-market-data-test\.[a-z0-9-]+\.workers\.dev\/?$/.test(state.url))throw Error('ACTUAL_WORKER_URL_NOT_REPORTED_STOP');
 stage='anonymous-and-reader-role-boundary';
 await build({entryPoints:['src/client.ts'],bundle:true,format:'esm',platform:'node',outfile:directory+'/completion-client.mjs',tsconfig:'tsconfig.json'});
 const client=await import(pathToFileURL(directory+'/completion-client.mjs'));
 const anonymous=await fetch(new URL('/v1/snapshot?key=official-price-day:TWSE:2026-10-20',state.url),{redirect:'error',signal:AbortSignal.timeout(20000)});
 state.anonymousStatus=anonymous.status;await anonymous.body?.cancel();
 const path='/admin/jobs',body='{}';
 const denied=await fetch(new URL(path,state.url),{method:'POST',body,headers:await client.signedHeaders(keys.reader,'reader','POST',path,body),redirect:'error',signal:AbortSignal.timeout(20000)});
 state.readerToAdminStatus=denied.status;await denied.body?.cancel();
 if(state.anonymousStatus!==401||state.readerToAdminStatus!==401){stage='disable-unsafe-test-service';operate('disable');throw Error('AUTH_BOUNDARY_FAILED_TEST_SERVICE_DISABLED');}
 stage='single-day-official-update-and-reader';
 child('scripts/verify-remote-test.mjs',['update',state.url,state.date],JSON.stringify(keys));
 const first=JSON.parse(readFileSync(directory+'/reader-'+state.date+'.json','utf8'));
 if(first.origin!==new URL(state.url).origin||first.date!==state.date||first.completeness!=='partial'||!Number.isSafeInteger(first.recordCount)||first.recordCount<1||!/^[a-f0-9]{64}$/.test(first.rootHash||''))throw Error('REMOTE_READER_SCOPE_MISMATCH');
 state.firstRead=first;save();
 console.log(JSON.stringify({stage,status:'pass',url:state.url,date:state.firstRead.date,recordCount:state.firstRead.recordCount,rootHash:state.firstRead.rootHash,completeness:state.firstRead.completeness}));
 stage='idempotent-job-resume-and-reader';
 child('scripts/verify-remote-test.mjs',['update',state.url,state.date],JSON.stringify(keys));
 state.secondRead=JSON.parse(readFileSync(directory+'/reader-'+state.date+'.json','utf8'));
 if(state.secondRead.origin!==state.firstRead.origin||state.secondRead.date!==state.firstRead.date||state.secondRead.stepsThisRun!==0||state.secondRead.generation!==state.firstRead.generation||state.secondRead.rootHash!==state.firstRead.rootHash||state.secondRead.recordCount!==state.firstRead.recordCount)throw Error('REMOTE_IDEMPOTENCY_MISMATCH');
 stage='runtime-tpex-csv-check';state.tpex={published:false,checks:[]};
 for(const kind of ['price','institutional']){
  const path='/admin/source-check/tpex',body=JSON.stringify({kind,date:state.date});
  const response=await fetch(new URL(path,state.url),{method:'POST',body,headers:await client.signedHeaders(keys.admin,'admin','POST',path,body),redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok){await response.body?.cancel();throw Error('TPEX_CHECK_HTTP_'+response.status+'_STOP_NO_RETRY');}
  const r=await response.json();
  state.tpex.checks.push({kind,sourceHttp:r.sourceHttp,valid:r.valid,date:r.date??null,parsedRows:r.parsedRows??r.rows??null,validRows:r.validRows??null,error:r.error??null,persisted:false});save();
  if(!r.valid)break; // a rejected source is recorded, never retried or published
 }
 state.status='remote-TWSE-day-and-reader-verified';state.completedAt=new Date().toISOString();save();
 console.log(JSON.stringify({status:state.status,url:state.url,workerVersionId:state.workerVersionId??null,TWSE:{date:state.firstRead.date,recordCount:state.firstRead.recordCount,rootHash:state.firstRead.rootHash,completeness:state.firstRead.completeness,repeatJobSteps:state.secondRead.stepsThisRun},TPEx:state.tpex,anonymousStatus:state.anonymousStatus,readerToAdminStatus:state.readerToAdminStatus,cron:state.cron,sitesModified:false,receipt:'.local/remote-test/deployment-completion.json'},null,2));
}catch(error){
 const diagnostic=error.diagnostic||{stage,errorClass:/^[A-Z0-9_]+$/.test(error.message)?error.message:'REMOTE_NETWORK_ERROR_STOP_NO_RETRY'};
 state.status='stopped-no-retry';state.failure=diagnostic;save();console.error(JSON.stringify({failure:diagnostic,...(state.url?{url:state.url}:{}),...(state.firstRead?{completedMilestone:{date:state.firstRead.date,recordCount:state.firstRead.recordCount,rootHash:state.firstRead.rootHash}}:{})}));process.exitCode=1;
}finally{keys.admin='';keys.reader='';}
