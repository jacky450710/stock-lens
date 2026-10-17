import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,statSync,chmodSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {fixture,date} from './fixture.mjs';
import {load} from './helpers.mjs';
import {MARKET_TABLES,inspectDatabase,encryptSqlBackup,restoreSqlBackup} from '../scripts/backup.mjs';
const {signedHeaders,readCompatibleSnapshot}=await load('client');
const wrangler=resolve('../node_modules/wrangler/bin/wrangler.js');
const delay=ms=>new Promise(r=>setTimeout(r,ms));

test('real local Wrangler migration → bounded HTTP Writer → immutable Reader → SQL/encryption → isolated restore', {timeout:60000},async()=>{
  const project=mkdtempSync(resolve('.local/wrangler-run-'));mkdirSync(join(project,'config'));
  const config={name:'stock-lens-phase1-isolated-test',main:resolve('.build/test/index.mjs'),compatibility_date:'2026-04-01',workers_dev:false,vars:{SERVICE_ENABLED:'1',ALLOW_FIXTURES:'1',ALLOW_OFFICIAL_FETCH:'0'},d1_databases:[{binding:'MARKET_DB',database_name:'phase1-isolated-test',database_id:'00000000-0000-0000-0000-000000000001',remote:false,migrations_dir:resolve('migrations')}]};
  writeFileSync(join(project,'wrangler.json'),JSON.stringify(config));
  const admin=randomBytes(32).toString('hex'),reader=randomBytes(32).toString('hex');
  writeFileSync(join(project,'.dev.vars'),`ADMIN_KEY=${admin}\nREADER_KEY=${reader}\n`,{mode:0o600});
  const env={...process.env,XDG_CONFIG_HOME:join(project,'config'),WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',WRANGLER_LOG_PATH:join(project,'logs'),MINIFLARE_REGISTRY_PATH:join(project,'registry')};
  const run=(args)=>{
    const result=spawnSync(process.execPath,[wrangler,...args],{cwd:project,env,encoding:'utf8',timeout:20000});
    if(result.status!==0)throw Error(`LOCAL_WRANGLER_FAILED: ${result.stderr}\n${result.stdout}`);
    return result.stdout;
  };
  run(['d1','migrations','apply','MARKET_DB','--local']);
  const port=18000+Math.floor(Math.random()*10000),base=`http://127.0.0.1:${port}`;
  let logs='';
  const start=()=>{
    const child=spawn(process.execPath,[wrangler,'dev','--local','--ip','127.0.0.1','--port',String(port)],{cwd:project,env,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',x=>{logs+=x;});child.stderr.on('data',x=>{logs+=x;});return child;
  };
  let server=start();
  const stop=async()=>{if(server.exitCode===null){server.kill('SIGTERM');await Promise.race([once(server,'exit'),delay(3000)]);if(server.exitCode===null)server.kill('SIGKILL');}};
  const request=async(path,method='GET',input,role='admin')=>{
    const body=input===undefined?'':JSON.stringify(input);
    return fetch(base+path,{method,body:body||undefined,headers:await signedHeaders(role==='admin'?admin:reader,role,method,path,body),signal:AbortSignal.timeout(5000)});
  };
  const metrics=[];
  const waitReady=async()=>{
    let ready=false;for(let i=0;i<80;i++){try{const res=await fetch(base+'/v1/snapshot',{signal:AbortSignal.timeout(250)});if(res.status===401){ready=true;break;}}catch{}await delay(100);}
    assert.ok(ready,logs);
  };
  try {
    await waitReady();
    const noAuth=await fetch(base+'/v1/snapshot',{headers:{'x-user-id':'owner','x-role':'admin'}});assert.equal(noAuth.status,401);
    const data=fixture(63);for(let i=0;i<15;i++)data.tables[0].data[i][1]='大型 JSON 無截斷驗證'.repeat(500)+i;
    const input={tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:data};
    const created=await request('/admin/jobs','POST',input);assert.equal(created.status,200);const job=await created.json();
    assert.equal((await request('/admin/jobs','POST',input,'reader')).status,401);
    assert.equal((await request('/v1/snapshot?key=official-price-day:TWSE:'+date, 'GET',undefined,'reader')).status,404);
    let result;
    for(let i=0;i<30;i++) {
      const res=await request(`/admin/jobs/${job.id}/step`,'POST',{batchSize:25});
      assert.equal(res.status,200,await res.clone().text());result=await res.json();metrics.push(result.job.last_metrics);
      if(i===0) {
        assert.equal(result.job.cursor,25);await stop();server=start();await waitReady();
        const resumed=await (await request(`/admin/jobs/${job.id}`)).json();assert.equal(resumed.cursor,25);assert.equal(resumed.stage,'write');
      }
      if(result.job.stage==='complete')break;
    }
    assert.equal(result.job.stage,'complete');assert.equal(result.job.processed_items,63);assert.equal(result.job.verify_cursor,63);
    // Include four authentication statements and the final job read, which are
    // outside the stored step meter. This is statement count, not a CPU claim.
    assert.ok(metrics.every(m=>m.sqlStatements+5<=50));
    const cached=await request(`/admin/jobs/${job.id}/step`,'POST',{batchSize:25});assert.equal((await cached.json()).skipped,true);
    const same=await request('/admin/jobs','POST',input);assert.equal((await same.json()).id,job.id);
    const snapshot=await readCompatibleSnapshot(base,reader,date,{fixture:true});
    assert.equal(snapshot.data.rows.length,63);assert.equal(snapshot.data.rows[0].name,data.tables[0].data[0][1]);
    assert.equal(snapshot.data.rows[0].close,102);assert.equal(snapshot.data.rows[0].change,null);
    await stop(); // Quiescent local DB. No writer may run while making the SQL backup.
    const folder=join(project,'.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
    const filename=readdirSync(folder).find(x=>x.endsWith('.sqlite')&&x!=='metadata.sqlite');assert.ok(filename);
    const source=join(folder,filename),before=inspectDatabase(source),sqlPath=join(project,'market.sql');
    run(['d1','export','MARKET_DB','--local','--output',sqlPath,...MARKET_TABLES.flatMap(t=>['--table',t])]);
    chmodSync(sqlPath,0o600);
    const after=inspectDatabase(source);assert.deepEqual(after,before);
    const key=randomBytes(32),exportId='phase1-local-'+crypto.randomUUID(),directory=join(project,'encrypted');
    const backup=await encryptSqlBackup({sqlPath,directory,key,exportId,inventory:before});
    assert.ok(backup.chunkCount>1);assert.ok(readdirSync(directory).every(x=>x.endsWith('.encrypted')));
    const destination=join(project,'restored.sqlite'),restored=await restoreSqlBackup({directory,key,exportId,receipt:backup.receipt,destination});
    assert.deepEqual(restored.inventory,before);
    const db=new DatabaseSync(destination);assert.equal(db.prepare('SELECT COUNT(*) n FROM quotes').get().n,63);
    assert.throws(()=>db.exec('UPDATE quotes SET payload=payload'),/IMMUTABLE/);
    assert.equal(db.prepare('SELECT payload FROM quotes ORDER BY ordinal LIMIT 1').get().payload.includes(data.tables[0].data[0][1]),true);db.close();
    await assert.rejects(restoreSqlBackup({directory,key,exportId,receipt:backup.receipt,destination}),/EEXIST/);
    await assert.rejects(restoreSqlBackup({directory,key:randomBytes(32),exportId,receipt:backup.receipt,destination:join(project,'wrong.sqlite')}),/AUTHENTICATION/);
    const first=join(directory,'000000.json.encrypted'),original=readFileSync(first,'utf8'),modified=JSON.parse(original);
    modified.ciphertext=(modified.ciphertext[0]==='A'?'B':'A')+modified.ciphertext.slice(1);writeFileSync(first,JSON.stringify(modified),{mode:0o600});
    await assert.rejects(restoreSqlBackup({directory,key,exportId,receipt:backup.receipt,destination:join(project,'tampered.sqlite')}),/CHECKSUM/);
    writeFileSync(first,original,{mode:0o600});
    const sizes=new DatabaseSync(source,{readOnly:true});const storageBytes=sizes.prepare('PRAGMA page_count').get().page_count*sizes.prepare('PRAGMA page_size').get().page_size;sizes.close();
    const report={runtime:'Wrangler local D1',provenance:'fixture',records:63,migration:'pass',checkpoint:'pass',reader:'pass',backupRestore:'pass',sqlBytes:backup.sqlBytes,chunkCount:backup.chunkCount,storageBytes,mainFileBytes:statSync(source).size,stages:metrics,cpuMs:null,memoryBytes:null,productionDeployed:false};
    writeFileSync(resolve('.local/local-report.json'),JSON.stringify(report,null,2),{mode:0o600});
    console.log(JSON.stringify({localIntegration:'pass',records:63,sqlBytes:backup.sqlBytes,encryptedChunks:backup.chunkCount,metrics}));
  } finally {await stop();}
});
