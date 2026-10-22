// Protected CI only. Fixed independent test resources. No Sites commands.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';
import {checkRemoteTest,readRemoteTest} from './remote-test-policy.mjs';
import {pinnedWranglerEntry,wranglerInvocation,requireProcessSuccess,parseReadonlyQuery,verifyRemoteCounts,restoreExport,WRANGLER_VERSION} from './remote-backup-runtime.mjs';
import {TARGET,ALLOWED_TABLES,canonical,sha,validateContext,validateRemoteIdentity,encryptBackup,decryptBackup,inventory,validateManifest,assertMigrationScope,readCipher} from './ci-release-core.mjs';
const service=resolve(import.meta.dirname,'..'),local=resolve(service,'.local/ci-release'),cipherPath=resolve(service,'.local/ci-encrypted/backup.slbk');
const defaultPaths={local,cipherPath};
const schemaSql="SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY type,name";
export function releaseRuntime(env=process.env){
 const context=validateContext(env),policy=checkRemoteTest(readRemoteTest(),'test');
 if(!env.CLOUDFLARE_API_TOKEN||!env.MARKET_BACKUP_KEY)throw Error('RELEASE_SECRET_CONFIGURATION_REQUIRED');
 encryptBackup({},env.MARKET_BACKUP_KEY); // validate key before any remote read
 const childEnv={...env};for(const name of ['MARKET_BACKUP_KEY','CI_MARKET_READER_KEY','CI_MARKET_UPDATER_KEY','GH_TOKEN'])delete childEnv[name];
 const entry=pinnedWranglerEntry();
 const version=requireProcessSuccess(spawnSync(process.execPath,wranglerInvocation(entry,['--version']),{shell:false,encoding:'utf8',timeout:30000,windowsHide:true,env:{...childEnv,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'}}),'release-cli-version').trim();
 if(version!==WRANGLER_VERSION)throw Error('PINNED_WRANGLER_VERSION_REQUIRED');
 const cli=(args,stage)=>requireProcessSuccess(spawnSync(process.execPath,wranglerInvocation(entry,[...args,'--config',resolve(service,'wrangler.remote-test.jsonc'),'--env','test']),{cwd:service,shell:false,encoding:'utf8',timeout:300000,maxBuffer:16000000,windowsHide:true,env:{...childEnv,CI:'true',CLOUDFLARE_ACCOUNT_ID:TARGET.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',NO_COLOR:'1',FORCE_COLOR:'0'}}),stage);
 const query=(sql,stage)=>parseReadonlyQuery(cli(['d1','execute','MARKET_DB','--remote','--json','--command',sql],stage));
 const bookmark=()=>{let value;try{value=JSON.parse(cli(['d1','time-travel','info','MARKET_DB','--json'],'time-travel-info'));}catch(e){if(e.diagnostic)throw e;throw Error('TIME_TRAVEL_POINT_UNVERIFIED');}if(!/^[A-Za-z0-9_-]{10,200}$/.test(value.bookmark||''))throw Error('TIME_TRAVEL_POINT_UNVERIFIED');return value.bookmark;};
 async function cf(path,method='GET',body){
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+TARGET.account+path,{method,headers:{authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(20000)});
  let envelope;try{envelope=await response.json();}catch{throw Error('CLOUDFLARE_CONTROL_JSON_INVALID');}
  if(!response.ok||envelope.success!==true){const e=Error('CLOUDFLARE_CONTROL_REQUEST_FAILED');e.diagnostic={stage:'remote-contract',httpStatus:response.status,apiCodes:(Array.isArray(envelope.errors)?envelope.errors:[]).map(x=>x.code).filter(Number.isSafeInteger).slice(0,8)};throw e;}return envelope.result;
 }
 const remote=async()=>{
  const db=await cf('/d1/database/'+TARGET.databaseId),settings=await cf('/workers/scripts/'+TARGET.worker+'/settings'),schedules=await cf('/workers/scripts/'+TARGET.worker+'/schedules'),deployments=await cf('/workers/scripts/'+TARGET.worker+'/deployments');
  return validateRemoteIdentity(db,settings,schedules,deployments?.deployments?.[0]);
 };
 const configureCiKeys=(reader,updater)=>requireProcessSuccess(spawnSync(process.execPath,wranglerInvocation(entry,['secret','bulk','--config',resolve(service,'wrangler.remote-test.jsonc'),'--env','test']),{input:JSON.stringify({CI_READER_KEY:reader,CI_UPDATER_KEY:updater}),cwd:service,shell:false,encoding:'utf8',timeout:120000,maxBuffer:1000000,env:{...childEnv,CLOUDFLARE_ACCOUNT_ID:TARGET.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'}}),'configure-ci-only-capabilities');
 return {context,policy,cli,query,bookmark,cf,remote,env,configureCiKeys};
}
function migrations(){return readdirSync(resolve(service,'migrations')).filter(n=>/\.sql$/i.test(n)).sort();}
function migrationHash(){return sha(canonical(migrations().map(n=>({name:n,sha256:sha(readFileSync(resolve(service,'migrations',n)))}))));}
function stageReceipt(stage,data,directory=local){writeFileSync(resolve(directory,stage+'.json'),JSON.stringify(data),{mode:0o600});}
function output(name,value){if(process.env.GITHUB_OUTPUT)writeFileSync(process.env.GITHUB_OUTPUT,name+'='+value+'\n',{flag:'a'});}
function cleanPrivate(directory){rmSync(directory,{recursive:true,force:true});}
export function verifyDownloadedBackup(runtime,{recovery=false,sourceContext=runtime.context,expectedCipherHash=runtime.env.EXPECTED_CIPHER_SHA}={}){
 const {local,cipherPath}=runtime.paths||defaultPaths;
 const blob=readCipher(cipherPath),payload=decryptBackup(blob,runtime.env.MARKET_BACKUP_KEY),{manifest,sql}=validateManifest(payload,sourceContext,{recovery,expectedCipherHash,cipher:blob});
 const path=resolve(local,'downloaded-restore.sqlite');rmSync(path,{force:true});
 restoreExport(sql,manifest.inventory.schema,path);
 if(canonical(inventory(path))!==canonical(manifest.inventory))throw Error('DOWNLOADED_RESTORE_CONTENT_MISMATCH');
 rmSync(path,{force:true});return {manifest,sql};
}
export async function backup(runtime){
 const {local,cipherPath}=runtime.paths||defaultPaths;
 mkdirSync(local,{recursive:true,mode:0o700});mkdirSync(dirname(cipherPath),{recursive:true,mode:0o700});
 const identity=await runtime.remote();
 const rows=runtime.query('SELECT name FROM d1_migrations ORDER BY id','migration-baseline').flatMap(r=>r.results);
 assertMigrationScope(rows,migrations());
 const before=runtime.bookmark(),schema=runtime.query(schemaSql,'schema-before').flatMap(r=>r.results);
 if(schema.some(r=>!ALLOWED_TABLES.has(r.tbl_name)))throw Error('UNKNOWN_TABLE_STOP_BEFORE_EXPORT');
 const sqlPath=resolve(local,'export.sql'),dbPath=resolve(local,'restore.sqlite');
 runtime.cli(['d1','export','MARKET_DB','--remote','--skip-confirmation','--output',sqlPath],'official-test-export');
 const sql=readFileSync(sqlPath);const restored=restoreExport(sql,schema,dbPath),info=inventory(dbPath);
 const afterSchema=runtime.query(schemaSql,'schema-after').flatMap(r=>r.results);
 if(canonical(schema)!==canonical(afterSchema))throw Error('BACKUP_SCHEMA_CHANGED');
 verifyRemoteCounts(schema.filter(r=>r.type==='table').map(r=>r.name),restored.counts,runtime.query,ALLOWED_TABLES);
 if(runtime.bookmark()!==before)throw Error('BACKUP_CONCURRENT_WRITE_DETECTED');
 // Stable Time Travel bookmark fences all remote writes across export and checks.
 const manifest={protocol:'stock-lens-ci-test-backup-v1',account:TARGET.account,databaseId:TARGET.databaseId,worker:TARGET.worker,sourceSha:runtime.context.sha,runId:runtime.context.runId,createdAt:new Date().toISOString(),bookmark:before,previousVersion:identity.previousVersion,previousSecretNames:identity.secretNames,sqlSha256:sha(restored.backupSql),sqlBytes:restored.backupSql.length,inventory:info,migrationsHash:migrationHash(),consistency:'stable-provider-bookmark-export',restore:'isolated-sqlite-verified'};
 const encrypted=encryptBackup({manifest,manifestHash:sha(canonical(manifest)),sqlBase64:restored.backupSql.toString('base64')},runtime.env.MARKET_BACKUP_KEY);
 writeFileSync(cipherPath,encrypted,{mode:0o600});
 // Verify encrypted copy before upload. The workflow downloads it again before mutation.
 verifyDownloadedBackup(runtime,{expectedCipherHash:sha(encrypted)});
 output('cipher_sha256',sha(encrypted));output('backup_path',cipherPath);
 cleanPrivate(local);
 console.log(JSON.stringify({stage:'encrypted-backup-ready',cipherSha256:sha(encrypted),databaseId:TARGET.databaseId,tables:schema.filter(s=>s.type==='table').length,isolatedRestore:'pass',remoteWrite:'not run'}));
}
export async function verify(runtime){
 const {local,cipherPath}=runtime.paths||defaultPaths;
 mkdirSync(local,{recursive:true,mode:0o700});const {manifest}=verifyDownloadedBackup(runtime);
 if(manifest.migrationsHash!==migrationHash())throw Error('BACKUP_MIGRATION_HASH_MISMATCH');
 if(runtime.bookmark()!==manifest.bookmark)throw Error('BACKUP_CHANGED_BEFORE_MIGRATION');
 await runtime.remote();
 stageReceipt('verified',{sha:runtime.context.sha,runId:runtime.context.runId,cipherSha:sha(readCipher(cipherPath)),manifestHash:sha(canonical(manifest)),verifiedAt:Date.now()},local);
 console.log(JSON.stringify({stage:'downloaded-backup-verified',restore:'pass',remoteWrite:'not run'}));
}
function verifiedGate(runtime){
 const {local,cipherPath}=runtime.paths||defaultPaths;
 const proof=JSON.parse(readFileSync(resolve(local,'verified.json'),'utf8'));
 const {manifest}=verifyDownloadedBackup(runtime);
 if(proof.sha!==runtime.context.sha||proof.runId!==runtime.context.runId||proof.cipherSha!==sha(readCipher(cipherPath))||proof.manifestHash!==sha(canonical(manifest))||Date.now()-proof.verifiedAt>1800000||manifest.migrationsHash!==migrationHash())throw Error('VERIFIED_DOWNLOADED_BACKUP_REQUIRED');
 return manifest;
}
export async function migrate(runtime){
 const {local,cipherPath}=runtime.paths||defaultPaths;
 const manifest=verifiedGate(runtime);await runtime.remote();
 if(runtime.bookmark()!==manifest.bookmark)throw Error('BACKUP_CHANGED_BEFORE_MIGRATION');
 const scope=assertMigrationScope(runtime.query('SELECT name FROM d1_migrations ORDER BY id','pending-migrations').flatMap(r=>r.results),migrations());
 if(scope.pending.length)runtime.cli(['d1','migrations','apply','MARKET_DB','--remote'],'apply-only-pending-0003');
 const after=assertMigrationScope(runtime.query('SELECT name FROM d1_migrations ORDER BY id','migration-after').flatMap(r=>r.results),migrations());
 if(after.pending.length)throw Error('MIGRATION_0003_NOT_CONFIRMED');
 stageReceipt('migrated',{sha:runtime.context.sha,runId:runtime.context.runId,migrationsHash:migrationHash(),backupHash:sha(readCipher(cipherPath))},local);
 console.log(JSON.stringify({stage:'test-migration-verified',pendingApplied:scope.pending,previousMigrationsReplayed:false}));
}
export async function deploy(runtime){
 const {local,cipherPath}=runtime.paths||defaultPaths;
 const manifest=verifiedGate(runtime),proof=JSON.parse(readFileSync(resolve(local,'migrated.json'),'utf8'));
 if(proof.sha!==runtime.context.sha||proof.runId!==runtime.context.runId||proof.migrationsHash!==migrationHash()||proof.backupHash!==sha(readCipher(cipherPath)))throw Error('MIGRATION_RECEIPT_REQUIRED');
 const identity=await runtime.remote();if(identity.previousVersion!==manifest.previousVersion)throw Error('WORKER_CHANGED_SINCE_BACKUP');
 // Fresh CI-only capabilities, at most three hours. Existing Reader/Admin/Updater
 // secrets are never read or replaced. Keys stay in masked runner environment.
 const ciReader=randomBytes(32).toString('hex'),ciUpdater=randomBytes(32).toString('hex');
 const accessUntil=String(Math.floor(Date.now()/1000)+10800);
 if(!runtime.configureCiKeys)throw Error('CI_KEY_TRANSPORT_REQUIRED');
 runtime.configureCiKeys(ciReader,ciUpdater);
 if(runtime.env.GITHUB_ENV){
  console.log('::add-mask::'+ciReader);console.log('::add-mask::'+ciUpdater);
  writeFileSync(runtime.env.GITHUB_ENV,'CI_MARKET_READER_KEY='+ciReader+'\nCI_MARKET_UPDATER_KEY='+ciUpdater+'\n',{flag:'a'});
 }
 const flags=['SERVICE_ENABLED:1','ALLOW_FIXTURES:0','ALLOW_OFFICIAL_FETCH:1','DATASET_ENGINE_ENABLED:1','ENGINE_SCHEDULE_ENABLED:0','DAILY_UPDATE_ENABLED:0','TEST_SCHEDULE_ENABLED:0','TEST_SCHEDULE_UNTIL:0','CI_ACCESS_UNTIL:'+accessUntil];
 runtime.cli(['deploy','--keep-vars',...flags.flatMap(v=>['--var',v])],'deploy-test-cron-disabled');
 const after=await runtime.remote();if(after.previousVersion===manifest.previousVersion||!['CI_READER_KEY','CI_UPDATER_KEY'].every(n=>after.secretNames.includes(n))||!manifest.previousSecretNames.every(n=>after.secretNames.includes(n)))throw Error('DEPLOYMENT_OR_SECRET_NAMES_NOT_CONFIRMED');
 stageReceipt('deployed',{sha:runtime.context.sha,runId:runtime.context.runId,workerVersion:after.previousVersion,previousVersion:manifest.previousVersion},local);
 console.log(JSON.stringify({stage:'test-worker-deployed',origin:TARGET.origin,workerVersion:after.previousVersion,cron:'disabled',sitesChanged:false}));
}
export async function main(args){
 if(args.length!==1||!['preflight','backup','verify','migrate','deploy'].includes(args[0]))throw Error('CI_RELEASE_ACTION_REFUSED');
 process.chdir(service);const runtime=releaseRuntime();
 if(args[0]==='preflight'){
  const {marketSession}=await import('../../lib/market-session.ts'),{selectAcceptanceDate}=await import('./ci-accept.mjs');
  selectAcceptanceDate(marketSession(),runtime.env.TRADE_DATE);
  console.log(JSON.stringify({preflight:'pass',remoteWrite:'not run'}));return;
 }
 await ({backup,verify,migrate,deploy})[args[0]](runtime);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main(process.argv.slice(2)).catch(e=>{console.error(JSON.stringify({errorCode:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CI_RELEASE_STOPPED',diagnostic:e.diagnostic??null,stop:true,retry:false}));process.exitCode=1;});
