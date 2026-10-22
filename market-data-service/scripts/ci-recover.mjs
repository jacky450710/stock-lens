// Explicitly reviewed TEST recovery only. Never invoked on release failure.
import {mkdirSync,readFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {releaseRuntime,verifyDownloadedBackup} from './ci-release.mjs';
import {TARGET,canonical,inventory,validateContext} from './ci-release-core.mjs';
import {restoreExport} from './remote-backup-runtime.mjs';
export function recoveryConfirmation(value){if(value!=='RESTORE_TEST_D1_FROM_VERIFIED_BACKUP')throw Error('EXPLICIT_TEST_RECOVERY_CONFIRMATION_REQUIRED');}
export async function main(){
 recoveryConfirmation(process.env.RECOVERY_CONFIRMATION);const context=validateContext(process.env);
 const source=process.env.BACKUP_RUN_ID;
 if(!/^\d+$/.test(source||'')||source===context.runId)throw Error('PRIOR_BACKUP_RUN_REQUIRED');
 const response=await fetch('https://api.github.com/repos/jacky450710/stock-lens/actions/runs/'+source,{headers:{authorization:'Bearer '+process.env.GH_TOKEN,accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('BACKUP_SOURCE_RUN_NOT_VERIFIED');const run=await response.json();
 if(run.path!=='.github/workflows/market-service-release.yml'||run.repository?.full_name!=='jacky450710/stock-lens'||run.head_branch!=='feature/market-daily-engine-acceptance')throw Error('BACKUP_SOURCE_WORKFLOW_REFUSED');
 const runtime=releaseRuntime(),service=resolve(import.meta.dirname,'..'),local=resolve(service,'.local/ci-release');mkdirSync(local,{recursive:true,mode:0o700});
 const {manifest}=verifyDownloadedBackup(runtime,{recovery:true,sourceContext:{sha:run.head_sha,runId:source},expectedCipherHash:undefined});
 await runtime.remote();
 // Explicit approved outage on this test Worker only; no automatic rollback/restore.
 runtime.cli(['deploy','--keep-vars','--var','SERVICE_ENABLED:0','--var','TEST_SCHEDULE_ENABLED:0','--var','ENGINE_SCHEDULE_ENABLED:0','--var','DAILY_UPDATE_ENABLED:0'],'stop-test-entrance-for-approved-recovery');
 const control=await fetch(new URL('/v1/snapshot',TARGET.origin),{redirect:'error',signal:AbortSignal.timeout(15000)});await control.body?.cancel();if(control.status!==503)throw Error('TEST_ENTRANCE_NOT_STOPPED');
 // Wait for already-started requests and leases. A caller may not force a live restore.
 await new Promise(r=>setTimeout(r,35000));
 for(const table of ['jobs','dataset_jobs']){
  const exists=runtime.query("SELECT name FROM sqlite_schema WHERE type='table' AND name='"+table+"'",'recovery-table-check').flatMap(r=>r.results);
  if(exists.length&&runtime.query('SELECT COUNT(*) n FROM '+table+' WHERE lease_until>unixepoch()','recovery-active-lease').flatMap(r=>r.results)[0]?.n!==0)throw Error('ACTIVE_TEST_LEASE_RECOVERY_STOP');
 }
 // --json is Wrangler's supported noninteractive restore. Bookmark stays captured.
 runtime.cli(['d1','time-travel','restore','MARKET_DB','--bookmark',manifest.bookmark,'--json'],'explicit-test-time-travel-restore');
 const path=resolve(local,'recovery-readback.sql'),db=resolve(local,'recovery-readback.sqlite');
 runtime.cli(['d1','export','MARKET_DB','--remote','--skip-confirmation','--output',path],'restored-test-export');
 restoreExport(readFileSync(path),manifest.inventory.schema,db);
 if(canonical(inventory(db))!==canonical(manifest.inventory))throw Error('RESTORED_REMOTE_CONTENT_MISMATCH_KEEP_SERVICE_STOPPED');
 await runtime.cf('/workers/scripts/'+TARGET.worker+'/deployments','POST',{strategy:'percentage',versions:[{version_id:manifest.previousVersion,percentage:100}],annotations:{'workers/message':'owner-approved independent test recovery'}});
 const after=await runtime.remote();if(after.previousVersion!==manifest.previousVersion)throw Error('PREVIOUS_TEST_VERSION_NOT_RESTORED');
 rmSync(local,{recursive:true,force:true});console.log(JSON.stringify({stage:'approved-test-recovery-complete',databaseId:TARGET.databaseId,workerVersion:after.previousVersion,remoteContent:'matches-encrypted-backup',cron:'disabled',sitesChanged:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(JSON.stringify({errorCode:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CI_RECOVERY_STOPPED',diagnostic:e.diagnostic??null,stop:true,retry:false}));process.exitCode=1;});
