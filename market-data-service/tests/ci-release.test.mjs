import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {DatabaseSync} from 'node:sqlite';import {spawnSync} from 'node:child_process';
import {TARGET,canonical,sha,validateContext,validateRemoteIdentity,encryptBackup,decryptBackup,inventory,validateManifest,assertMigrationScope} from '../scripts/ci-release-core.mjs';
import {backup,verify,migrate,deploy,verifyDownloadedBackup} from '../scripts/ci-release.mjs';
import {checkIndependentReview,checkApprovalContract} from '../scripts/ci-cloud-preflight.mjs';
import {recoveryConfirmation} from '../scripts/ci-recover.mjs';
const key='ab'.repeat(32),context={sha:'a'.repeat(40),runId:'1001',attempt:'1'};
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'jacky450710/stock-lens',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/feature/market-daily-engine-acceptance',GITHUB_SHA:context.sha,GITHUB_RUN_ID:context.runId,GITHUB_RUN_ATTEMPT:'1'};
const migrations=['0001_market.sql','0002_transaction_guards.sql','0003_dataset_publications.sql'];
const migrationSql=n=>readFileSync(new URL('../migrations/'+n,import.meta.url),'utf8');
function fake(){
 const dir=mkdtempSync(join(tmpdir(),'ci-test-release-')),db=new DatabaseSync(':memory:'),events=[];
 for(const n of migrations.slice(0,2))db.exec(migrationSql(n));
 db.exec("CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);INSERT INTO d1_migrations VALUES(1,'0001_market.sql'),(2,'0002_transaction_guards.sql');INSERT INTO access_windows VALUES('reader',1,2)");
 const schema=()=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY type,name").all().map(r=>({...r}));
 const sql=()=>schema().filter(s=>s.type==='table').map(s=>s.sql+';').join('\n')+'\n'+schema().filter(s=>s.type!=='table').map(s=>s.sql+';').join('\n')+"\nINSERT INTO d1_migrations VALUES(1,'0001_market.sql'),(2,'0002_transaction_guards.sql');INSERT INTO access_windows VALUES('reader',1,2);";
 let version='11111111-1111-1111-1111-111111111111',hasCi=false;
 const runtime={context,configureCiKeys:(reader,updater)=>{assert.notEqual(reader,updater);assert.equal(reader.length,64);hasCi=true;events.push('configure-ci-only-capabilities');},paths:{local:join(dir,'private'),cipherPath:join(dir,'encrypted','backup.slbk')},env:{MARKET_BACKUP_KEY:key,MARKET_TEST_READER_KEY:'r'.repeat(32),MARKET_TEST_UPDATER_KEY:'u'.repeat(32)},remote:async()=>({previousVersion:version,secretNames:['ADMIN_KEY','READER_KEY','UPDATER_KEY',...(hasCi?['CI_READER_KEY','CI_UPDATER_KEY']:[])]}),bookmark:()=> '00000000-00000000-00000000-00000000',query:(query,stage)=>{events.push(stage);return [{success:true,results:db.prepare(query).all().map(r=>({...r})),meta:{rows_written:0,changed_db:false}}];},cli:(args,stage)=>{
  events.push(stage);
  if(args[0]==='d1'&&args[1]==='export'){writeFileSync(args[args.indexOf('--output')+1],sql());return '';}
  if(args.includes('apply')){db.exec(migrationSql(migrations[2]));db.prepare('INSERT INTO d1_migrations VALUES(3,?)').run(migrations[2]);return '';}
  if(args[0]==='deploy'){version='22222222-2222-2222-2222-222222222222';return '';}
  throw Error('UNEXPECTED_MOCK_OPERATION');
 }};
 return {runtime,dir,db,events,close(){db.close();rmSync(dir,{recursive:true,force:true});}};
}
test('CI context pins repository, ref, event and a fresh first attempt',()=>{
 assert.deepEqual(validateContext(env),context);
 for(const change of [{GITHUB_REPOSITORY:'evil/repo'},{GITHUB_REF:'refs/heads/main'},{GITHUB_ACTIONS:'false'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_SHA:'unknown'},{GITHUB_RUN_ATTEMPT:'2'}])assert.throws(()=>validateContext({...env,...change}));
});
test('official GitHub environment contract uses actual independent approval, not a nonexistent GET field',()=>{
 const c={event:'workflow_dispatch',repository:env.GITHUB_REPOSITORY,ref:env.GITHUB_REF,actor:'initiator'},e={id:42,name:'market-test',deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},protection_rules:[{type:'required_reviewers',prevent_self_review:true,reviewers:[{}]}]};
 assert.equal(checkApprovalContract(c,e).deploymentReady,false);
 assert.equal(checkIndependentReview(c,e,[{state:'approved',user:{login:'owner-reviewer'},environments:[{id:42}]}]).review,'verified');
 for(const reviews of [[],[{state:'approved',user:{login:'initiator'},environments:[{id:42}]}],[{state:'approved',user:{login:'owner-reviewer'},environments:[{id:99}]}],[{state:'rejected',user:{login:'owner-reviewer'},environments:[{id:42}]}]])assert.throws(()=>checkIndependentReview(c,e,reviews));
});
test('remote D1, bindings, schedule flags and a single existing Worker version must all match',()=>{
 const db={uuid:TARGET.databaseId,name:TARGET.databaseName},settings={bindings:[{type:'d1',name:'MARKET_DB',id:TARGET.databaseId},{type:'secret_text',name:'ADMIN_KEY'},{type:'secret_text',name:'READER_KEY'},{type:'plain_text',name:'ENGINE_SCHEDULE_ENABLED',text:'0'}]},schedules={schedules:[]},deployment={versions:[{version_id:'1'.repeat(8)+'-1111-1111-1111-111111111111',percentage:100}]};
 assert.ok(validateRemoteIdentity(db,settings,schedules,deployment).previousVersion);
 for(const args of [[{...db,uuid:'formal'},settings,schedules,deployment],[db,{bindings:[...settings.bindings,{type:'r2_bucket',name:'OTHER'}]},schedules,deployment],[db,settings,{schedules:[{cron:'* * * * *'}]},deployment],[db,settings,[],deployment],[db,settings,schedules,{versions:[]}],[db,{bindings:settings.bindings.map(b=>b.name==='ENGINE_SCHEDULE_ENABLED'?{...b,text:'1'}:b)},schedules,deployment]])assert.throws(()=>validateRemoteIdentity(...args));
});
test('AES-GCM refuses wrong key, modified header/cipher/tag, malformed data, never stores SQL in cleartext',()=>{
 const payload={synthetic:'PRIVATE-SQL-CONTENT'},blob=encryptBackup(payload,key);assert.deepEqual(decryptBackup(blob,key),payload);assert.ok(!blob.includes(Buffer.from(payload.synthetic)));
 assert.throws(()=>decryptBackup(blob,'cd'.repeat(32)));assert.throws(()=>encryptBackup(payload,'short'));
 for(const index of [0,15,22,blob.length-1]){const changed=Buffer.from(blob);changed[index]^=1;assert.throws(()=>decryptBackup(changed,key));}
});
test('downloaded encrypted backup is restored and all schema/count/table hashes reconcile before migration/deployment',async()=>{
 const f=fake();try{
  await backup(f.runtime);assert.ok(!existsSync(f.runtime.paths.local));assert.ok(existsSync(f.runtime.paths.cipherPath));
  f.runtime.env.EXPECTED_CIPHER_SHA=sha(readFileSync(f.runtime.paths.cipherPath));
  await assert.rejects(()=>migrate(f.runtime));assert.ok(!f.events.includes('apply-only-pending-0003'));
  await verify(f.runtime);await migrate(f.runtime);await deploy(f.runtime);
  assert.equal(f.events.filter(e=>e==='apply-only-pending-0003').length,1);assert.ok(f.events.indexOf('schema-after')<f.events.indexOf('apply-only-pending-0003'));assert.ok(f.events.indexOf('migration-after')<f.events.indexOf('deploy-test-cron-disabled'));
  const receipt=JSON.parse(readFileSync(join(f.runtime.paths.local,'deployed.json'),'utf8'));assert.equal(receipt.runId,context.runId);
  // A new migration invocation skips already applied 0003 (no replay of 0001/0002).
  await migrate(f.runtime);assert.equal(f.events.filter(e=>e==='apply-only-pending-0003').length,1);
 }finally{f.close();}
});
test('concurrent remote writes, missing counts or table count mismatch stop before artifact success and migration',async()=>{
 for(const defect of ['bookmark','count','missing']){
  const f=fake();try{
   if(defect==='bookmark'){let n=0;f.runtime.bookmark=()=>++n===1?'00000000-00000000-00000000-00000000':'11111111-11111111-11111111-11111111';}
   else{const q=f.runtime.query;f.runtime.query=(sql,stage)=>stage==='counts-after-access_windows'?[{success:true,results:defect==='count'?[{tableName:'access_windows',n:99}]:[]}]:q(sql,stage);}
   await assert.rejects(()=>backup(f.runtime));assert.ok(!existsSync(f.runtime.paths.cipherPath));assert.ok(!f.events.includes('apply-only-pending-0003'));
  }finally{f.close();}
 }
});
test('wrong artifact scope/hash/expiry or ciphertext corruption cannot authorize migration',async()=>{
 const f=fake();try{
  await backup(f.runtime);mkdirSync(f.runtime.paths.local,{recursive:true});const blob=readFileSync(f.runtime.paths.cipherPath),payload=decryptBackup(blob,key);
  for(const change of [{databaseId:'production'},{sourceSha:'b'.repeat(40)},{runId:'other'},{createdAt:new Date(Date.now()-1800001).toISOString()}]){
   const manifest={...payload.manifest,...change},bad={...payload,manifest,manifestHash:sha(canonical(manifest))};assert.throws(()=>validateManifest(bad,context));
  }
  f.runtime.env.EXPECTED_CIPHER_SHA='0'.repeat(64);await assert.rejects(()=>verify(f.runtime),/CIPHER_DIGEST/);
  const bad=Buffer.from(blob);bad[25]^=1;writeFileSync(f.runtime.paths.cipherPath,bad);await assert.rejects(()=>verify(f.runtime),/AUTHENTICATION/);
  assert.ok(!f.events.includes('apply-only-pending-0003'));
 }finally{f.close();}
});
test('inventory detects same-length content changes and rejects unknown tables/active jobs',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ci-inventory-')),path=join(dir,'data.sqlite'),db=new DatabaseSync(path);try{
  db.exec("CREATE TABLE access_windows(role TEXT,window INTEGER,hits INTEGER,PRIMARY KEY(role,window));INSERT INTO access_windows VALUES('reader',1,2)");const a=inventory(path);db.exec('UPDATE access_windows SET hits=3');const b=inventory(path);assert.deepEqual(a.counts,b.counts);assert.notDeepEqual(a.tableHashes,b.tableHashes);
  db.exec('CREATE TABLE members(id TEXT)');assert.throws(()=>inventory(path),/SCOPE/);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
test('only additive pending 0003 is permitted and recovery always requires explicit confirmation',()=>{
 const rows=migrations.slice(0,2).map(name=>({name}));assert.deepEqual(assertMigrationScope(rows,migrations).pending,[migrations[2]]);
 assert.deepEqual(assertMigrationScope([...rows,{name:migrations[2]}],migrations).pending,[]);
 for(const [r,f] of [[[],migrations],[rows,[...migrations,'0004.sql']],[rows.slice(1),migrations],[[...rows,{name:'unknown.sql'}],migrations]])assert.throws(()=>assertMigrationScope(r,f));
 assert.throws(()=>recoveryConfirmation('yes'));assert.throws(()=>recoveryConfirmation());recoveryConfirmation('RESTORE_TEST_D1_FROM_VERIFIED_BACKUP');
});
test('workflow stores ciphertext before verified download, migration and deploy, no continue-on-error or Cron',()=>{
 const workflow=readFileSync(new URL('../../.github/workflows/market-service-release.yml',import.meta.url),'utf8');
 for(const step of ['upload-artifact@','download-artifact@','ci-release.mjs verify','ci-release.mjs migrate','ci-release.mjs deploy','ci-accept.mjs'])assert.ok(workflow.includes(step));
 assert.ok(workflow.indexOf('upload-artifact@')<workflow.indexOf('ci-release.mjs migrate'));assert.ok(workflow.indexOf('download-artifact@')<workflow.indexOf('ci-release.mjs verify'));assert.ok(workflow.indexOf('ci-release.mjs verify')<workflow.indexOf('ci-release.mjs migrate'));assert.ok(!workflow.includes('continue-on-error'));assert.ok(!workflow.includes('schedule:'));assert.ok(workflow.includes('environment: market-test'));assert.ok(workflow.includes('backup.slbk'));assert.ok(!workflow.includes('path: market-data-service/.local/ci-release'));
});

test('paused fenced checkpoints remain backupable, but a live lease blocks deployment backup',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ci-checkpoint-')),path=join(dir,'test.sqlite'),db=new DatabaseSync(path);try{
  db.exec(migrationSql(migrations[0]));db.exec(migrationSql(migrations[1]));
  db.exec("INSERT INTO quote_versions(id,trade_date,provenance,status,source,metadata,created_at) VALUES('v','2026-10-22','official','staging','synthetic','{}','test');INSERT INTO jobs(id,request_hash,version_id,trade_date,provenance,stage,chain,verify_chain,lease_token,lease_until,created_at,updated_at) VALUES('j','hash','v','2026-10-22','official','write','empty','empty','fenced-expired-token',0,'test','test')");
  assert.equal(inventory(path).counts.jobs,1);
  db.exec('UPDATE jobs SET lease_until=unixepoch()+1000');assert.throws(()=>inventory(path),/ACTIVE_LEASE/);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('approval gate bootstraps without npm dependencies and demands private repo, exact branch, real review',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ci-bootstrap-'));try{
  for(const file of ['ci-cloud-preflight.mjs','remote-backup-runtime.mjs'])writeFileSync(join(dir,file),readFileSync(new URL('../scripts/'+file,import.meta.url)));
  const code=`import {run} from './ci-cloud-preflight.mjs';
  Object.assign(process.env,{GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'jacky450710/stock-lens',GITHUB_REF:'refs/heads/feature/market-daily-engine-acceptance',GITHUB_RUN_ID:'1001',GITHUB_ACTOR:'initiator',GH_TOKEN:'synthetic-not-a-real-credential'});
  globalThis.fetch=async url=>({ok:true,json:async()=>url.endsWith('/approvals')?[{state:'approved',user:{login:'reviewer'},environments:[{id:42}]}]:url.endsWith('/deployment-branch-policies')?{total_count:1,branch_policies:[{name:'feature/market-daily-engine-acceptance',type:'branch'}]}:url.endsWith('/market-test')?{id:42,name:'market-test',deployment_branch_policy:{custom_branch_policies:true,protected_branches:false},protection_rules:[{type:'required_reviewers',prevent_self_review:true,reviewers:[{}]}]}:{private:true}});
  await run(['--check-approval']);await run(['--verify-review']);`;
  const r=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:dir,encoding:'utf8',shell:false,timeout:10000});assert.equal(r.status,0,r.stderr);assert.ok(r.stdout.includes('verified'));assert.ok(!r.stdout.includes('synthetic-not-a-real-credential'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
