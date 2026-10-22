import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {load,sqliteD1} from './helpers.mjs';
import {fixture,date} from './fixture.mjs';
import {PassThrough} from 'node:stream';
import {hiddenTestKey} from '../scripts/secure-test-input.mjs';
const {dailyUpdateStep}=await load('daily-update'),jobs=await load('jobs'),worker=(await load('index')).default;
function clock(instant){const Original=globalThis.Date;globalThis.Date=class extends Original{constructor(...args){super(...(args.length?args:[instant]));}static now(){return new Original(instant).getTime();}};return()=>{globalThis.Date=Original;};}
const enabled={SERVICE_ENABLED:'1',ALLOW_OFFICIAL_FETCH:'1',ALLOW_FIXTURES:'0',DATASET_ENGINE_ENABLED:'1'};
test('daily updater defaults fail closed, rejects historical replay before SQL and does not run before 16:00 Taipei',async()=>{
 const db={prepare(){throw Error('UNEXPECTED_SQL');}};
 await assert.rejects(dailyUpdateStep({MARKET_DB:db}),/OFFICIAL_UPDATE_DISABLED/);
 await assert.rejects(dailyUpdateStep({...enabled,MARKET_DB:db},{date:'2000-01-01'}),/BOUNDED_TRADE_DATE_REQUIRED/);
 assert.equal((await dailyUpdateStep({...enabled,MARKET_DB:db},{scheduled:true})).status,'disabled');
 const restore=clock('2026-10-20T01:00:00Z');try{assert.equal((await dailyUpdateStep({...enabled,MARKET_DB:db,DAILY_UPDATE_ENABLED:'1',ENGINE_SCHEDULE_ENABLED:'1',TEST_SCHEDULE_UNTIL:'1999999999',MARKET_DB:{prepare(){return {bind(){return this},async first(){return null}}}}},{scheduled:true})).status,'waiting-official-check-window');}finally{restore();}
});
test('already-published current date performs no job mutations or official fetch',async()=>{
 const restore=clock('2026-10-21T09:00:00Z');let reads=0;const db={prepare(sql){assert.match(sql,/SELECT version_id FROM publications/);reads++;return {bind(){return this;},async first(){return {version_id:'published-version'};}};}};
 let r;try{r=await dailyUpdateStep({...enabled,MARKET_DB:db});}finally{restore();}assert.equal(r.status,'published');assert.equal(r.steps,0);assert.equal(reads,1);assert.equal(r.completeness,'partial');
});
test('current-date job progresses one 25-row checkpoint, while resource failures never create replacement jobs',async()=>{
 const restore=clock('2026-10-14T10:00:00Z'),{env,sqlite}=sqliteD1();
 try{
  const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true);
  sqlite.prepare("UPDATE jobs SET raw_json=?,total_items=70,stage='write' WHERE id=?").run(JSON.stringify(fixture(70).tables[0]),job.id);
  const result=await dailyUpdateStep({...env,...enabled});assert.equal(result.steps,1);assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).cursor,25);
  sqlite.prepare("UPDATE jobs SET stage='resource_exceeded' WHERE id=?").run(job.id);
  const stopped=await dailyUpdateStep({...env,...enabled});assert.equal(stopped.steps,0);assert.equal(stopped.requiresOperator,true);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
 }finally{sqlite.close();restore();}
});
test('force-update endpoint refuses anonymous requests before DB/source; continuation rejects non-test environment',async()=>{
 const response=await worker.fetch(new Request('https://example.invalid/admin/update-day',{method:'POST',body:'{}'}),{...enabled,ADMIN_KEY:'a'.repeat(32),READER_KEY:'b'.repeat(32),MARKET_DB:{prepare(){throw Error('UNEXPECTED_SQL');}}});assert.equal(response.status,401);
 const child=spawnSync(process.execPath,['scripts/complete-remote-test.mjs','--env','production'],{encoding:'utf8'});assert.notEqual(child.status,0);assert.match(child.stderr,/EXPLICIT_TEST_ENV_REQUIRED/);
});
test('native terminal key entry never echoes key characters and restores terminal state',async()=>{
 const input=new PassThrough();input.isTTY=true;input.isRaw=false;input.setRawMode=value=>{input.isRaw=value;};let printed='';
 const pending=hiddenTestKey('Hidden test key: ',{input,output:{write(value){printed+=value;}}});
 input.write('Synthetic-Test-Key-For-Local-Unit-Only\r');
 assert.equal(await pending,'Synthetic-Test-Key-For-Local-Unit-Only');assert.equal(printed,'Hidden test key: \n');assert.equal(input.isRaw,false);assert.equal(input.listenerCount('keypress'),0);input.destroy();
});
test('cancelled or non-TTY key entry fails before any credential operation',async()=>{
 assert.throws(()=>hiddenTestKey('Hidden',{input:new PassThrough(),output:{write(){}}}),/SECURE_TERMINAL_REQUIRED/);
 const input=new PassThrough();input.isTTY=true;input.setRawMode=()=>{};
 const pending=hiddenTestKey('Hidden',{input,output:{write(){}}});input.write('\x03');await assert.rejects(pending,/SECRET_ENTRY_CANCELLED/);assert.equal(input.listenerCount('keypress'),0);input.destroy();
});
test('official not-yet-published remains a bounded resumable fetch, and cooldown ticks do not write or refetch',async()=>{const restore=clock('2026-10-21T08:00:00Z'),{env,sqlite}=sqliteD1(),old=fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({stat:'很抱歉，沒有符合條件的資料!',date:'20261021',tables:[]});};try{await assert.rejects(dailyUpdateStep({...env,...enabled}),/OFFICIAL_NOT_YET_PUBLISHED/);const j=sqlite.prepare('SELECT * FROM jobs').get();assert.equal(j.stage,'fetch');assert.equal(j.fetch_attempts,1);assert.equal(j.next_attempt_at-Math.floor(Date.now()/1000),900);const changes=sqlite.prepare('SELECT total_changes() n').get().n;const waiting=await dailyUpdateStep({...env,...enabled});assert.equal(waiting.steps,0);assert.equal(waiting.status,'waiting-source-cooldown');assert.equal(calls,1);assert.equal(sqlite.prepare('SELECT total_changes() n').get().n,changes);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);}finally{globalThis.fetch=old;sqlite.close();restore();}});
test('morning/weekend manual updates report pending status without any SQL, and never guess a published holiday',async()=>{const env={...enabled,MARKET_DB:{prepare(){throw Error('UNEXPECTED_SQL')}}};for(const time of ['2026-10-21T01:00:00Z','2026-10-24T09:00:00Z']){const restore=clock(time);try{const r=await dailyUpdateStep(env);assert.equal(r.steps,0);assert.equal(r.status,'waiting-official-check-window');}finally{restore();}}});
