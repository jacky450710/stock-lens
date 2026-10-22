// Owner-run Windows operations. No login/token inspection, no Sites commands.
// Every mutation is a separately selected action; nothing runs on import.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,unlinkSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {checkRemoteTest,readRemoteTest} from './remote-test-policy.mjs';
import {inspectDatabase,MARKET_TABLES,CORE_MARKET_TABLES} from './backup.mjs';
import {ensurePinnedWrangler,wranglerInvocation,requireProcessSuccess,parseReadonlyQuery,verifyRemoteCounts,restoreExport,assertBackupReceipt,WRANGLER_VERSION} from './remote-backup-runtime.mjs';
process.chdir(resolve(import.meta.dirname,'..'));
const action=process.argv[2];
if(!['preflight','backup','migrate','deploy-disabled','secrets','enable','disable','cron-enable','cron-stop'].includes(action)||process.argv.slice(3).join(' ')!=='--env test')throw Error('USAGE_ACTION_EXPLICIT_ENV_TEST');
const policy=checkRemoteTest(readRemoteTest(),'test'),config=resolve('wrangler.remote-test.jsonc');
const directory=resolve('.local/remote-test');mkdirSync(directory,{recursive:true,mode:0o700});
const hash=x=>createHash('sha256').update(x).digest('hex');
let entry=null,versionConfirmed=false;
function wrangler(args,{capture=false,configPath=config,stage,interactive=false}={}){
 entry??=ensurePinnedWrangler();stage??=args.slice(0,3).filter(x=>/^[a-z-]+$/.test(x)).join('-')||'wrangler';
 const env={...process.env,CLOUDFLARE_ACCOUNT_ID:policy.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',FORCE_COLOR:'0',NO_COLOR:'1'};
 const run=(parameters,label,inherit=false)=>{
  const started=Date.now();
  const result=spawnSync(process.execPath,wranglerInvocation(entry,parameters),{stdio:inherit?'inherit':['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:16000000,timeout:300000,env,windowsHide:!inherit,shell:false});
  try{return requireProcessSuccess(result,label,{elapsedMs:Date.now()-started});}catch(error){console.error(JSON.stringify(error.diagnostic));throw Error('WRANGLER_STAGE_FAILED_'+label+'_STOP_NO_RETRY');}
 };
 if(!versionConfirmed){
  const version=run(['--version'],'runtime-version').trim();
  if(version!==WRANGLER_VERSION){console.error(JSON.stringify({stage:'runtime-version',exitCode:0,errorClass:'WRANGLER_VERSION_MISMATCH'}));throw Error('PINNED_WRANGLER_VERSION_REQUIRED');}
  versionConfirmed=true;console.log(JSON.stringify({event:'wrangler_runtime',version:WRANGLER_VERSION,executor:'version-verified-node-cli',credentialValuesRead:false}));
 }
 const output=run([...args,'--config',configPath,'--env','test'],stage,interactive);
 console.log(JSON.stringify({event:'wrangler_operation',stage,exitCode:0}));
 if(!capture&&!interactive){
  const urls=[...new Set(output.match(/https:\/\/stock-lens-market-data-test\.[a-z0-9-]+\.workers\.dev\/?/g)||[])];
  if(urls.length)console.log(JSON.stringify({workerUrls:urls}));
  const version=output.match(/(?:Current Version ID|Version ID):\s*([a-f0-9-]{36})/i)?.[1];if(version)console.log(JSON.stringify({workerVersionId:version}));
 }
 return output;
}
const jsonQuery=(sql,stage)=>{const output=wrangler(['d1','execute','MARKET_DB','--remote','--json','--command',sql],{capture:true,stage});try{return parseReadonlyQuery(output);}catch(error){console.error(JSON.stringify({event:'remote_test_operation_failed',stage,exitCode:0,errorClass:error.message}));throw error;}};
const tablesAllowed=new Set([...MARKET_TABLES,'d1_migrations']);
const receiptPath=directory+'/backup-receipt.json';
const migrationsHash=()=>hash(readdirSync('migrations').filter(n=>/^\d+.*\.sql$/.test(n)).sort().map(name=>readFileSync('migrations/'+name)).join('\n'));
function currentBackup(){
 const r=JSON.parse(readFileSync(receiptPath,'utf8'));
 if(!/^before-\d+\.dpapi$/.test(r.file))throw Error('FRESH_VERIFIED_TEST_BACKUP_REQUIRED');
 return assertBackupReceipt(r,policy,readFileSync(directory+'/'+r.file));
}
if(action==='preflight')console.log(JSON.stringify(policy,null,2));
if(action==='backup'){
 if(process.platform!=='win32')throw Error('WINDOWS_DPAPI_REQUIRED_FOR_THIS_OWNER_BACKUP_FLOW');
 const schemaSql="SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY type,name";
 const schema=jsonQuery(schemaSql,'schema-before').flatMap(r=>r.results);
 if(schema.some(r=>!tablesAllowed.has(r.tbl_name)))throw Error('UNKNOWN_TABLE_STOP_BEFORE_EXPORT');
 const names=schema.filter(r=>r.type==='table').map(r=>r.name);
 const tag=String(Date.now()),file='before-'+tag+'.dpapi',sqlPath=directory+'/before-'+tag+'.sql',restorePath=directory+'/export-restore-'+tag+'.sqlite';
 // Export confirmation acknowledges only a temporary query pause on this fixed
 // test D1. Capture output: Wrangler prints a signed download URL; never log it.
 wrangler(['d1','export','MARKET_DB','--remote','--skip-confirmation','--output',sqlPath],{capture:true,stage:'export'});
 let sql;try{sql=readFileSync(sqlPath);}catch{throw Error('OFFICIAL_EXPORT_FILE_MISSING_STOP');}
 const {counts,emptyUserSchema,backupSql}=restoreExport(sql,schema,restorePath);
 const inventory=CORE_MARKET_TABLES.every(name=>names.includes(name))?inspectDatabase(restorePath):null;
 const schemaAfter=jsonQuery(schemaSql,'schema-after').flatMap(r=>r.results);
 if(JSON.stringify(schemaAfter)!==JSON.stringify(schema))throw Error('EXPORT_SCHEMA_CHANGED_STOP');
 const countVerification=verifyRemoteCounts(names,counts,jsonQuery,tablesAllowed);
 console.log(JSON.stringify({event:'backup_counts_verified',...countVerification}));
 const protect="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String([Console]::In.ReadToEnd()),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))";
 const encrypted=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',protect],{input:backupSql.toString('base64'),encoding:'utf8',maxBuffer:96000000,timeout:120000,windowsHide:true,shell:false});
 try{requireProcessSuccess(encrypted,'dpapi-encrypt');}catch(error){console.error(JSON.stringify(error.diagnostic));throw Error('DPAPI_ENCRYPTION_FAILED_KEEP_LOCAL_SQL_PRIVATE');}
 const blob=encrypted.stdout.trim();
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(blob)||Buffer.from(blob,'base64').length<32)throw Error('DPAPI_CIPHERTEXT_INVALID');
 const unprotect=protect.replace('::Protect(', '::Unprotect(');
 const checked=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',unprotect],{input:blob,encoding:'utf8',maxBuffer:96000000,timeout:120000,windowsHide:true,shell:false});
 try{requireProcessSuccess(checked,'dpapi-readback');}catch(error){console.error(JSON.stringify(error.diagnostic));throw Error('DPAPI_READBACK_FAILED');}
 if(hash(Buffer.from(checked.stdout.trim(),'base64'))!==hash(backupSql))throw Error('DPAPI_READBACK_FAILED');
 writeFileSync(directory+'/'+file,blob,{mode:0o600,flag:'wx'});
 const receipt={protocol:'stock-lens-test-backup-v2',exportVerified:true,schemaUnchanged:true,dpapiReadback:true,emptyUserSchema,wranglerVersion:WRANGLER_VERSION,account:policy.account,databaseId:policy.databaseId,file,createdAt:new Date().toISOString(),sqlSha256:hash(backupSql),sqlBytes:backupSql.length,schemaSha256:hash(JSON.stringify(schema)),encryptedSha256:hash(blob),localRestore:'pass',counts,countVerification,marketInventory:inventory,remoteTimeTravelRestore:'not run',consistency:'test export; counts cross-checked; no claim of cross-table Sites backup',keyCustody:'Windows CurrentUser DPAPI'};
 writeFileSync(receiptPath,JSON.stringify(receipt,null,2),{mode:0o600});unlinkSync(sqlPath);unlinkSync(restorePath);console.log(JSON.stringify(receipt,null,2));
}
if(action==='migrate'){
 const backup=currentBackup();
 wrangler(['d1','migrations','apply','MARKET_DB','--remote'],{interactive:true,stage:'migrate'});
 writeFileSync(directory+'/migration-receipt.json',JSON.stringify({account:policy.account,databaseId:policy.databaseId,backup:backup.encryptedSha256,migrationsHash:migrationsHash(),completedAt:new Date().toISOString()}),{mode:0o600});
}
if(action==='deploy-disabled')wrangler(['deploy']);
if(action==='secrets'){
 // Official Wrangler masked prompts; neither secret is read by this script.
 wrangler(['secret','put','ADMIN_KEY'],{interactive:true,stage:'admin-secret'});wrangler(['secret','put','READER_KEY'],{interactive:true,stage:'reader-secret'});
}
if(['enable','cron-enable','cron-stop'].includes(action)){
 const receipt=JSON.parse(readFileSync(directory+'/migration-receipt.json','utf8'));
 if(receipt.account!==policy.account||receipt.databaseId!==policy.databaseId||receipt.migrationsHash!==migrationsHash())throw Error('TEST_MIGRATION_RECEIPT_REQUIRED');
 if(action==='cron-enable'){
  const raw=readRemoteTest();raw.main=resolve('src/index.ts');
  raw.env.test.vars={SERVICE_ENABLED:'1',ALLOW_FIXTURES:'0',ALLOW_OFFICIAL_FETCH:'1',TEST_SCHEDULE_ENABLED:'1',TEST_SCHEDULE_UNTIL:String(Math.floor(Date.now()/1000)+900)};
  raw.env.test.triggers={crons:['* * * * *']};raw.env.test.d1_databases[0].migrations_dir=resolve('migrations');
  const path=directory+'/cron-test.json';writeFileSync(path,JSON.stringify(raw,null,2),{mode:0o600});
  wrangler(['deploy'],{configPath:path});
 }else wrangler(['deploy','--var','SERVICE_ENABLED:1','--var','ALLOW_FIXTURES:0','--var','ALLOW_OFFICIAL_FETCH:1','--var','TEST_SCHEDULE_ENABLED:1','--var','TEST_SCHEDULE_UNTIL:'+String(Math.floor(Date.now()/1000)+900)]);
}
if(action==='disable')wrangler(['deploy']); // same code, all flags 0, Cron empty
