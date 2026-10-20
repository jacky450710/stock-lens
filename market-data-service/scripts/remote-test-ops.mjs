// Owner-run Windows operations. No login/token inspection, no Sites commands.
// Every mutation is a separately selected action; nothing runs on import.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,unlinkSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {checkRemoteTest,readRemoteTest} from './remote-test-policy.mjs';
import {inspectDatabase,MARKET_TABLES} from './backup.mjs';
process.chdir(resolve(import.meta.dirname,'..'));
const action=process.argv[2];
if(!['preflight','backup','migrate','deploy-disabled','secrets','enable','disable','cron-enable','cron-stop'].includes(action)||process.argv.slice(3).join(' ')!=='--env test')throw Error('USAGE_ACTION_EXPLICIT_ENV_TEST');
const policy=checkRemoteTest(readRemoteTest(),'test'),config=resolve('wrangler.remote-test.jsonc');
const directory=resolve('.local/remote-test');mkdirSync(directory,{recursive:true,mode:0o700});
const hash=x=>createHash('sha256').update(x).digest('hex');
const cli=resolve('../node_modules/wrangler/bin/wrangler.js');
function wrangler(args,{capture=false,configPath=config}={}){
 const result=spawnSync(process.execPath,[cli,...args,'--config',configPath,'--env','test'],{stdio:capture?['ignore','pipe','inherit']:'inherit',encoding:'utf8',timeout:300000,env:{...process.env,CLOUDFLARE_ACCOUNT_ID:policy.account,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false'}});
 if(result.status!==0)throw Error('WRANGLER_ACTION_FAILED_STOP_NO_RETRY');return result.stdout;
}
const jsonQuery=sql=>{const result=JSON.parse(wrangler(['d1','execute','MARKET_DB','--remote','--json','--command',sql],{capture:true}));if(!Array.isArray(result)||!result.length||result.some(r=>r.success!==true||!Array.isArray(r.results)))throw Error('READONLY_SCHEMA_QUERY_FAILED');return result;};
const tablesAllowed=new Set(['jobs','publications','quote_versions','quotes','transaction_guards','request_nonces','access_windows','d1_migrations']);
const receiptPath=directory+'/backup-receipt.json';
const migrationsHash=()=>hash(['0001_market.sql','0002_transaction_guards.sql'].map(name=>readFileSync('migrations/'+name)).join('\n'));
function currentBackup(){
 const r=JSON.parse(readFileSync(receiptPath,'utf8'));
 if(r.databaseId!==policy.databaseId||r.account!==policy.account||r.localRestore!=='pass'||!Number.isFinite(Date.parse(r.createdAt))||Date.now()-Date.parse(r.createdAt)>1800000||!/^before-\d+\.dpapi$/.test(r.file)||hash(readFileSync(directory+'/'+r.file))!==r.encryptedSha256)throw Error('FRESH_VERIFIED_TEST_BACKUP_REQUIRED');return r;
}
if(action==='preflight')console.log(JSON.stringify(policy,null,2));
if(action==='backup'){
 if(process.platform!=='win32')throw Error('WINDOWS_DPAPI_REQUIRED_FOR_THIS_OWNER_BACKUP_FLOW');
 const schema=jsonQuery("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY type,name").flatMap(r=>r.results||[]);
 if(schema.some(r=>!tablesAllowed.has(r.tbl_name)))throw Error('UNKNOWN_TABLE_STOP_BEFORE_EXPORT');
 const names=schema.filter(r=>r.type==='table').map(r=>r.name);
 const tag=String(Date.now()),file='before-'+tag+'.dpapi',sqlPath=directory+'/before-'+tag+'.sql',restorePath=directory+'/export-restore-'+tag+'.sqlite';
 wrangler(['d1','export','MARKET_DB','--remote','--output',sqlPath]);
 const sql=readFileSync(sqlPath);if(sql.length>32000000||/\b(?:ATTACH|DETACH|VACUUM|load_extension|writefile|readfile)\b/i.test(sql.toString('utf8')))throw Error('EXPORT_RESTORE_SCOPE_REJECTED');
 const local=new DatabaseSync(restorePath,{allowExtension:false});let counts;const missingDdl=[];
 try{local.exec('PRAGMA foreign_keys=OFF');local.exec(sql.toString('utf8'));
  for(const object of schema){if(!['table','index','trigger'].includes(object.type))throw Error('BACKUP_SCHEMA_SCOPE_INVALID');if(!local.prepare('SELECT name FROM sqlite_schema WHERE name=?').get(object.name)){if(object.type==='table'||/\b(?:ATTACH|DETACH|VACUUM|load_extension|writefile|readfile)\b/i.test(object.sql))throw Error('BACKUP_SCHEMA_MISSING');local.exec(object.sql);missingDdl.push(object.sql+';');}}
  counts=Object.fromEntries(names.map(name=>[name,local.prepare('SELECT COUNT(*) n FROM "'+name+'"').get().n]));if(local.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||local.prepare('PRAGMA foreign_key_check').all().length)throw Error('ISOLATED_SQL_RESTORE_INVALID');
 }finally{local.close();}
 const inventory=MARKET_TABLES.every(name=>names.includes(name))?inspectDatabase(restorePath):null;
 const backupSql=Buffer.from(sql.toString('utf8')+'\n'+missingDdl.join('\n'));
 if(names.length){const remote=jsonQuery(names.map(name=>`SELECT '${name}' AS tableName,COUNT(*) AS n FROM "${name}"`).join(' UNION ALL ')).flatMap(r=>r.results||[]);if(remote.some(r=>counts[r.tableName]!==r.n)||remote.length!==names.length)throw Error('EXPORT_COUNT_MISMATCH_STOP');}
 const protect="Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))";
 const encrypted=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',protect],{input:backupSql.toString('base64'),encoding:'utf8',maxBuffer:96000000});
 if(encrypted.status!==0)throw Error('DPAPI_ENCRYPTION_FAILED_KEEP_LOCAL_SQL_PRIVATE');
 const blob=encrypted.stdout.trim();
 const unprotect=protect.replace('::Protect(', '::Unprotect(');
 const checked=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',unprotect],{input:blob,encoding:'utf8',maxBuffer:96000000});
 if(checked.status!==0||hash(Buffer.from(checked.stdout.trim(),'base64'))!==hash(backupSql))throw Error('DPAPI_READBACK_FAILED');
 writeFileSync(directory+'/'+file,blob,{mode:0o600,flag:'wx'});
 const receipt={account:policy.account,databaseId:policy.databaseId,file,createdAt:new Date().toISOString(),sqlSha256:hash(backupSql),sqlBytes:backupSql.length,schemaSha256:hash(JSON.stringify(schema)),encryptedSha256:hash(blob),localRestore:'pass',counts,marketInventory:inventory,remoteTimeTravelRestore:'not run',consistency:'test export; counts cross-checked; no claim of cross-table Sites backup',keyCustody:'Windows CurrentUser DPAPI'};
 writeFileSync(receiptPath,JSON.stringify(receipt,null,2),{mode:0o600});unlinkSync(sqlPath);unlinkSync(restorePath);console.log(JSON.stringify(receipt,null,2));
}
if(action==='migrate'){
 const backup=currentBackup();
 wrangler(['d1','migrations','apply','MARKET_DB','--remote']);
 writeFileSync(directory+'/migration-receipt.json',JSON.stringify({account:policy.account,databaseId:policy.databaseId,backup:backup.encryptedSha256,migrationsHash:migrationsHash(),completedAt:new Date().toISOString()}),{mode:0o600});
}
if(action==='deploy-disabled')wrangler(['deploy']);
if(action==='secrets'){
 // Official Wrangler masked prompts; neither secret is read by this script.
 wrangler(['secret','put','ADMIN_KEY']);wrangler(['secret','put','READER_KEY']);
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
