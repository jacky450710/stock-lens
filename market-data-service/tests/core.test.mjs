import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fixture,date,fields} from './fixture.mjs';
import {load,sqliteD1} from './helpers.mjs';
const jobs=await load('jobs'),twse=await load('twse'),client=await load('client');
const create=(env,data=fixture())=>jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:data},true);
async function finish(env,id,batch=10){for(let i=0;i<30;i++){const job=await jobs.getJob(env.MARKET_DB,id);if(job.stage==='complete')return job;await jobs.stepJob(env,id,batch);}throw Error('BOUNDED_TEST_DRIVER_EXHAUSTED');}

test('local command wrapper refuses live deployment and remote/resource creation flags',()=>{
  for(const args of [['dev','--remote'],['deploy'],['deploy','--dry-run','--dry-run=false','--outdir','.build'],['d1','create','anything','--local'],['d1','export','MARKET_DB','--local','--remote=true']]){
    const result=spawnSync('bash',['scripts/wrangler-local.sh',...args],{encoding:'utf8'});assert.equal(result.status,64);assert.match(result.stderr,/LOCAL_ONLY|DRY_RUN_ONLY/);
  }
});

test('existing normalizer/gate: numbers, dated change, invalid OHLC/date/header/volume/duplicates',()=>{
  const table=twse.extractDay(fixture(),date,true), r=twse.validateRows(table.fields,table.data,date,true);
  assert.equal(r.rows.length,63);assert.equal(r.rows[0].volume,10000);assert.equal(r.rows[0].previousClose,null);assert.equal(r.rows[0].change,null);
  assert.throws(()=>twse.extractDay(fixture(),'2026-10-13',true),/DATE/);
  assert.throws(()=>twse.checkDate('2099-10-14'),/DATE/);
  assert.throws(()=>twse.extractDay({stat:'OK',date:'20261014',tables:[{fields:['證券代號'],data:[[]]}]},date,true),/SCHEMA/);
  for(const [index,value] of [[5,90],[2,-1],[2,'--'],[3,'--']]){const bad=fixture(1).tables[0].data;bad[0][index]=value;assert.throws(()=>twse.validateRows(fields,bad,date,true));}
  const duplicate=fixture(1).tables[0].data;assert.throws(()=>twse.validateRows(fields,[...duplicate,...duplicate],date,true),/DUPLICATE/);
});
test('official unpriced records are disclosed, never fabricated into valid bars',()=>{
  const rows=fixture(1).tables[0].data;for(const i of [4,5,6,7])rows[0][i]='--';
  const result=twse.validateRows(fields,rows,date,true);
  assert.equal(result.rows.length,0);assert.equal(result.excluded,1);assert.equal(result.exclusions[0].reason,'OFFICIAL_OHLC_UNAVAILABLE');
  rows[0][4]=100;assert.throws(()=>twse.validateRows(fields,rows,date,true),/OHLCV/);
});
test('bounded write, real readback, checkpoint resume after inserts, idempotency',async()=>{
  const {env,sqlite}=sqliteD1();const input={tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:fixture()};
  const job=await jobs.createJob(env,input,true);
  await assert.rejects(jobs.stepJob(env,job.id,26),/BATCH_LIMIT/);
  await assert.rejects(jobs.stepJob(env,job.id,10,{afterWrite(){throw Error('simulated interruption');}}),/TRANSIENT/);
  assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).cursor,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,10);
  await jobs.stepJob(env,job.id,10);
  assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).cursor,10);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,10);
  const finished=await finish(env,job.id);
  assert.equal(finished.processed_items,63);assert.equal(finished.verify_cursor,63);
  assert.equal((await jobs.createJob(env,input,true)).id,job.id);
  assert.equal((await jobs.stepJob(env,job.id)).skipped,true);
  await assert.rejects(jobs.createJob(env,{...input,fixture:fixture(2)},true),/IDEMPOTENCY_CONFLICT/);
  sqlite.close();
});
test('active/expired lease, duplicate jobs, sealed and published versions are immutable',async()=>{
  const {env,sqlite}=sqliteD1(),job=await create(env);
  await assert.rejects(create(env),/JOB_ALREADY_ACTIVE/);
  sqlite.prepare('UPDATE jobs SET lease_until=? WHERE id=?').run(Math.floor(Date.now()/1000)+60,job.id);
  await assert.rejects(jobs.stepJob(env,job.id),/JOB_LEASED/);
  sqlite.prepare('UPDATE jobs SET lease_until=? WHERE id=?').run(Math.floor(Date.now()/1000)-1,job.id);
  await finish(env,job.id);
  const publishedBefore=sqlite.prepare('SELECT * FROM quote_versions').all();
  for(const sql of ['UPDATE quotes SET payload=payload','DELETE FROM quotes','DELETE FROM publications','UPDATE publications SET trade_date=trade_date','UPDATE quote_versions SET metadata=metadata','DELETE FROM quote_versions','INSERT OR REPLACE INTO quote_versions SELECT * FROM quote_versions','INSERT OR REPLACE INTO publications SELECT * FROM publications'])assert.throws(()=>sqlite.exec(sql),/IMMUTABLE|SEALED|PUBLICATION_GATE_FAILED/);
  assert.deepEqual(sqlite.prepare('SELECT * FROM quote_versions').all(),publishedBefore);
  const other=await create(env,fixture(2));
  await assert.rejects(finish(env,other.id),/DATE_ALREADY_PUBLISHED/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,1);
  sqlite.close();
});
test('invalid batch cannot publish or replace prior trusted data; cross-batch duplicate rejected',async()=>{
  const {env,sqlite}=sqliteD1(),data=fixture(12);data.tables[0].data[11][0]='1000';
  const job=await create(env,data);await jobs.stepJob(env,job.id,10);
  await assert.rejects(jobs.stepJob(env,job.id,10),/READBACK/);
  assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).stage,'failed');
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  sqlite.close();
});
test('1102 fail-fast retains checkpoints and prevents replay of the resource-exceeded job',async()=>{
  const {env,sqlite}=sqliteD1(),job=await create(env);
  await assert.rejects(jobs.stepJob(env,job.id,10,{afterWrite(){throw Error('Cloudflare 1102 Worker exceeded resource limits');}}),/RESOURCE_EXCEEDED/);
  assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).stage,'resource_exceeded');
  assert.equal((await jobs.stepJob(env,job.id)).skipped,true);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,10);sqlite.close();
});
test('Reader matches Premium wrapper, rejects unsealed data and verifies same-length mutations',async()=>{
  const {env,sqlite}=sqliteD1(),job=await create(env,fixture(103)),worker=(await load('index')).default;
  const request=(url,options)=>worker.fetch(new Request(url,options),env);
  await assert.rejects(client.readCompatibleSnapshot('http://localhost',env.READER_KEY,date,{fixture:true,fetch:request}),/404/);
  await finish(env,job.id,25);
  const snapshot=await client.readCompatibleSnapshot('http://localhost',env.READER_KEY,date,{fixture:true,fetch:request});
  assert.equal(snapshot.data.rows.length,103);assert.equal(snapshot.dataDate,date);assert.equal(snapshot.data.completeness,'partial');
  assert.equal(snapshot.data.rows[0].source,'LOCAL FIXTURE — NOT OFFICIAL');
  await assert.rejects(client.readCompatibleSnapshot('http://localhost',env.READER_KEY,date,{fixture:true,fetch:async(url,options)=>{
    const res=await request(url,options),body=await res.json();if(body.records)body.records[0].row.close=101;return Response.json(body);
  }}),/READER_ROW_INVALID/);
  sqlite.close();
});
test('HMAC roles, replay, forged identity, default off, fixture isolation and rate limits',async()=>{
  const {env,sqlite}=sqliteD1(),worker=(await load('index')).default,path='/admin/jobs';
  const body=JSON.stringify({tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:fixture(1)});
  const call=(headers={},overrides={})=>worker.fetch(new Request('http://localhost'+path,{method:'POST',body,headers}),{...env,...overrides});
  assert.equal((await call()).status,401);
  assert.equal((await call({'x-user-id':'admin','x-oai-user-id':'owner','x-role':'admin'})).status,401);
  assert.equal((await call(await client.signedHeaders(env.READER_KEY,'reader','POST',path,body))).status,401);
  const headers=await client.signedHeaders(env.ADMIN_KEY,'admin','POST',path,body);
  assert.equal((await call(headers,{SERVICE_ENABLED:'0'})).status,503);
  assert.equal((await call(headers)).status,200);assert.equal((await call(headers)).status,409);
  assert.equal((await call(await client.signedHeaders(env.ADMIN_KEY,'admin','POST',path,body),{ALLOW_FIXTURES:'0'})).status,403);
  const window=Math.floor(Date.now()/60000);sqlite.prepare('UPDATE access_windows SET hits=240 WHERE role=? AND window=?').run('admin',window);
  assert.equal((await call(await client.signedHeaders(env.ADMIN_KEY,'admin','POST',path,body))).status,429);sqlite.close();
});
test('official fetch is a separate disabled-by-default stage and never starts in create',async()=>{
  const {env,sqlite}=sqliteD1();const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true);
  assert.equal(job.stage,'fetch');assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,0);
  await assert.rejects(jobs.stepJob(env,job.id),/OFFICIAL_FETCH_DISABLED/);
  assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).stage,'fetch');sqlite.close();
});
