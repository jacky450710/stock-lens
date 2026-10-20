import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {checkRemoteTest,readRemoteTest} from '../scripts/remote-test-policy.mjs';
import {load,sqliteD1} from './helpers.mjs';
import {fixture,date} from './fixture.mjs';
const {testScheduleTick}=await load('test-scheduler'),jobs=await load('jobs'),worker=(await load('index')).default;
const tpex=await load('tpex-check');
const client=await load('client');

test('remote test policy accepts only the exact test account/database, disabled defaults and empty Cron',()=>{
 const base=readRemoteTest();assert.equal(checkRemoteTest(base,'test').offlineConfig,'pass');
 assert.throws(()=>checkRemoteTest(base,'production'),/EXPLICIT_TEST/);
 for(const change of [r=>r.env.test.account_id='0'.repeat(32),r=>r.env.test.name='premium-source',r=>r.env.test.d1_databases[0].database_id='00000000-0000-0000-0000-000000000001',r=>r.env.test.vars.ALLOW_FIXTURES='1',r=>r.env.test.triggers.crons=['* * * * *'],r=>r.env.test.routes=['example.com/*'],r=>r.env.test.services=[{binding:'SOURCE'}]]){
  const r=structuredClone(base);change(r);assert.throws(()=>checkRemoteTest(r,'test'));
 }
 const child=spawnSync(process.execPath,['scripts/remote-test-ops.mjs','deploy-disabled','--env','production'],{encoding:'utf8'});assert.notEqual(child.status,0);assert.match(child.stderr,/USAGE_ACTION_EXPLICIT_ENV_TEST/);
});
test('scheduler default/expired flags perform zero SQL; enabled event advances one queued official batch only',async()=>{
 const denied={prepare(){throw Error('UNEXPECTED_SQL');}};
 assert.deepEqual(await testScheduleTick({MARKET_DB:denied}),{status:'disabled',steps:0});
 assert.deepEqual(await testScheduleTick({MARKET_DB:denied,SERVICE_ENABLED:'1',TEST_SCHEDULE_ENABLED:'1',ALLOW_FIXTURES:'0',ALLOW_OFFICIAL_FETCH:'1',TEST_SCHEDULE_UNTIL:'1000000000'}),{status:'disabled',steps:0});
 const {env,sqlite}=sqliteD1();
 try {
  const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true);
  const data=fixture(70).tables[0]; // synthetic unit input, never external evidence
  sqlite.prepare("UPDATE jobs SET raw_json=?,total_items=70,stage='write' WHERE id=?").run(JSON.stringify(data),job.id);
  const result=await testScheduleTick({...env,ALLOW_FIXTURES:'0',ALLOW_OFFICIAL_FETCH:'1',TEST_SCHEDULE_ENABLED:'1',TEST_SCHEDULE_UNTIL:String(Math.floor(Date.now()/1000)+60)});
  assert.equal(result.steps,1);assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).cursor,25);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
 }finally{sqlite.close();}
});
test('anonymous source-check and scheduler tick are refused before DB or upstream',async()=>{
 let calls=0;const original=globalThis.fetch;globalThis.fetch=async()=>{calls++;throw Error('NETWORK_FORBIDDEN');};
 try {for(const path of ['/admin/source-check/tpex','/admin/test-scheduler/tick']){
  const response=await worker.fetch(new Request('https://test.invalid'+path,{method:'POST',body:'{}'}),{MARKET_DB:{prepare(){throw Error('UNEXPECTED_SQL');}},SERVICE_ENABLED:'1',ADMIN_KEY:'a'.repeat(32),READER_KEY:'b'.repeat(32)});
  assert.equal(response.status,401);
 }assert.equal(calls,0);}finally{globalThis.fetch=original;}
});
test('TPEx check makes one request, preserves official HTTP and rejects redirect/HTML/wrong date without publishing',async()=>{
 const original=globalThis.fetch;let calls=0;
 try {
  for(const [response,expected] of [[new Response('',{status:302}),'TPEX_PUBLISHED_HTTP_302'],[new Response('<html>denied</html>',{headers:{'content-type':'text/csv'}}),'TPEX_PUBLISHED_HTML']]){
   calls=0;globalThis.fetch=async()=>{calls++;return response;};
   const r=await tpex.checkTpex({ALLOW_OFFICIAL_FETCH:'1'},{kind:'price',date});assert.equal(calls,1);assert.equal(r.error,expected);assert.equal(r.persisted,false);
  }
  calls=0;globalThis.fetch=async()=>{calls++;return new Response('資料日期,代號,名稱,收盤,開盤,最高,最低,成交股數,成交金額\n115/10/13,2330,合成,100,100,101,99,1000,100000',{headers:{'content-type':'text/csv'}});};
  const r=await tpex.checkTpex({ALLOW_OFFICIAL_FETCH:'1'},{kind:'price',date});assert.equal(calls,1);assert.equal(r.sourceHttp,200);assert.equal(r.valid,false);assert.equal(r.error,'TPEX_PUBLISHED_DATE_UNAVAILABLE');
 }finally{globalThis.fetch=original;}
});
test('remote receipt obtains the actual verified Reader root instead of a canned checksum',async()=>{
 const {env,sqlite}=sqliteD1();
 try {
  const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:fixture(2)},true);
  for(let i=0;i<8;i++){if((await jobs.getJob(env.MARKET_DB,job.id)).stage==='complete')break;await jobs.stepJob(env,job.id);}
  const snapshot=await client.readCompatibleSnapshot('http://localhost',env.READER_KEY,date,{fixture:true,fetch:(url,options)=>worker.fetch(new Request(url,options),env)});
  assert.equal(snapshot.rootHash,sqlite.prepare('SELECT root_hash FROM quote_versions').get().root_hash);
  assert.match(snapshot.rootHash,/^[a-f0-9]{64}$/);
 }finally{sqlite.close();}
});
