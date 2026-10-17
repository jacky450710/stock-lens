import test from 'node:test';
import assert from 'node:assert/strict';
import {load,sqliteD1} from './helpers.mjs';
import {date,fixture} from './fixture.mjs';
const jobs=await load('jobs');
const create=env=>jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:fixture(2)},true);
const originalFetch=globalThis.fetch;
function gate(db,predicate) {
  const original=db.batch.bind(db);
  let release,reached,armed=true;
  const ready=new Promise(resolve=>{reached=resolve;});
  const resume=new Promise(resolve=>{release=resolve;});
  db.batch=async statements=>{
    if(armed&&statements.some(s=>predicate(s.sql))) {armed=false;reached();await resume;}
    return original(statements);
  };
  return {ready,release};
}
const expire=(sqlite,id)=>sqlite.prepare('UPDATE jobs SET lease_until=unixepoch()-1 WHERE id=?').run(id);
const inventory=sqlite=>Object.fromEntries(['jobs','quote_versions','quotes','publications','transaction_guards'].map(t=>[t,sqlite.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()]));
async function atStage(env,stage) {
  const job=stage==='fetch'?await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true):await create(env);
  for(let i=0;i<4&&(await jobs.getJob(env.MARKET_DB,job.id)).stage!==stage;i++)await jobs.stepJob(env,job.id,25);
  assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).stage,stage);return job;
}

for(const [stage,needle] of [['fetch','raw_json=?'],['write','INSERT INTO quotes'],['write','SET cursor='],['verify','SET verify_cursor='],['publish',"SET status='published'"]]) {
  test(`deterministic ${stage}/${needle}: expired old request resumes AFTER successor; no stale mutations`,async()=>{
    const {env,sqlite,db}=sqliteD1();env.ALLOW_OFFICIAL_FETCH='1';
    globalThis.fetch=async()=>Response.json(fixture(1000));
    try {
      const job=await atStage(env,stage),barrier=gate(db,sql=>sql.includes(needle));
      const old=jobs.stepJob(env,job.id,25);
      // Attach rejection handler before advancing the successor, avoiding unhandled rejections.
      const rejected=assert.rejects(old,e=>e.message==='LEASE_LOST'&&e.status===409);
      await barrier.ready;expire(sqlite,job.id);
      // Simulate the persisted backoff having elapsed; do not wait in real time.
      if(stage==='fetch')sqlite.prepare('UPDATE jobs SET next_attempt_at=0 WHERE id=?').run(job.id);
      await jobs.stepJob(env,job.id,25);
      const before=inventory(sqlite);barrier.release();await rejected;
      assert.deepEqual(inventory(sqlite),before,'old worker must not change successor status, errors, lease, rows or metrics');
      if(stage==='publish') {
        assert.equal(before.publications.length,1);assert.equal(before.jobs[0].stage,'complete');
        assert.equal((await jobs.stepJob(env,job.id,25)).skipped,true);
      }
    } finally {globalThis.fetch=originalFetch;sqlite.close();}
  });
}

test('lease expired WITHOUT takeover: cannot publish; later owner can resume',async()=>{
  const {env,sqlite,db}=sqliteD1(),job=await atStage(env,'publish');
  const barrier=gate(db,sql=>sql.includes("SET status='published'"));
  const rejection=assert.rejects(jobs.stepJob(env,job.id,25),/LEASE_LOST/);
  await barrier.ready;expire(sqlite,job.id);barrier.release();await rejection;
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  assert.equal(sqlite.prepare('SELECT status FROM quote_versions').get().status,'sealed');
  assert.equal((await jobs.getJob(db,job.id)).stage,'publish');
  await jobs.stepJob(env,job.id,25);
  assert.equal((await jobs.getJob(db,job.id)).stage,'complete');sqlite.close();
});

test('token takeover with live expiry: stale cleanup cannot alter new owner',async()=>{
  const {env,sqlite,db}=sqliteD1(),job=await atStage(env,'verify');
  const barrier=gate(db,sql=>sql.includes('SET verify_cursor='));
  const rejection=assert.rejects(jobs.stepJob(env,job.id,25),/LEASE_LOST/);
  await barrier.ready;
  sqlite.prepare("UPDATE jobs SET lease_token='new-owner',lease_until=unixepoch()+30,last_error='SUCCESSOR_MARKER' WHERE id=?").run(job.id);
  const before=inventory(sqlite);barrier.release();await rejection;assert.deepEqual(inventory(sqlite),before);sqlite.close();
});

test('expiry INSIDE publish transaction rolls back version update and publication atomically',async()=>{
  const {env,sqlite,db}=sqliteD1(),job=await atStage(env,'publish'),prepare=db.prepare.bind(db);
  let injected=false;
  db.prepare=sql=>{
    const statement=prepare(sql),run=statement.run;
    statement.run=async()=>{
      const result=await run();
      if(!injected&&sql.includes("SET status='published'")) {injected=true;expire(sqlite,job.id);}
      return result;
    };
    return statement;
  };
  await assert.rejects(jobs.stepJob(env,job.id,25),/LEASE_LOST/);
  assert.equal(injected,true);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  assert.equal(sqlite.prepare('SELECT status FROM quote_versions').get().status,'sealed');
  assert.equal((await jobs.getJob(db,job.id)).stage,'publish');
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM transaction_guards').get().n,0);sqlite.close();
});

test('zero changed completion row rolls back all publish mutations; classified separately from lease loss',async()=>{
  const {env,sqlite,db}=sqliteD1(),job=await atStage(env,'publish');
  sqlite.exec("CREATE TRIGGER ignore_completion BEFORE UPDATE ON jobs WHEN NEW.stage='complete' BEGIN SELECT RAISE(IGNORE); END;");
  await assert.rejects(jobs.stepJob(env,job.id,25),/STATE_WRITE_COUNT_INVALID/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  assert.equal(sqlite.prepare('SELECT status FROM quote_versions').get().status,'sealed');
  assert.equal((await jobs.getJob(db,job.id)).last_error,'STATE_WRITE_COUNT_INVALID');
  assert.equal((await jobs.getJob(db,job.id)).stage,'failed');
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM transaction_guards').get().n,0);sqlite.close();
});

for(const sameKey of [true,false]) test(`concurrent job creation (${sameKey?'same':'different'} key) has one winner, no orphan version`,async()=>{
  const {env,sqlite,db}=sqliteD1();
  const first={tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:fixture(2)};
  const second={...first,idempotencyKey:sameKey?first.idempotencyKey:crypto.randomUUID()};
  const barrier=gate(db,sql=>sql.startsWith('INSERT INTO quote_versions'));
  const old=jobs.createJob(env,first,true);
  const result=sameKey?old:assert.rejects(old,/JOB_ALREADY_ACTIVE/);
  await barrier.ready;const winner=await jobs.createJob(env,second,true);barrier.release();
  if(sameKey) assert.equal((await result).id,winner.id);else await result;
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quote_versions').get().n,1);sqlite.close();
});

test('same-date second publish preserves original immutable root; no half publication',async()=>{
  const {env,sqlite,db}=sqliteD1(),first=await atStage(env,'publish');await jobs.stepJob(env,first.id,25);
  const trusted=sqlite.prepare('SELECT * FROM publications').all();
  const second=await atStage(env,'publish');
  await assert.rejects(jobs.stepJob(env,second.id,25),/DATE_ALREADY_PUBLISHED_IMMUTABLE/);
  assert.deepEqual(sqlite.prepare('SELECT * FROM publications').all(),trusted);
  assert.equal(sqlite.prepare('SELECT status FROM quote_versions WHERE id=?').get(second.version_id).status,'sealed');
  assert.equal((await jobs.stepJob(env,first.id,25)).skipped,true);sqlite.close();
});

test('partial SQL batch interruption rolls back rows and guard; idempotent resume still completes',async()=>{
  const {env,sqlite,db}=sqliteD1(),job=await create(env),prepare=db.prepare.bind(db);let inserts=0;
  db.prepare=sql=>{
    const statement=prepare(sql),run=statement.run;
    statement.run=async()=>{
      const result=await run();
      if(sql.startsWith('INSERT INTO quotes')&&++inserts===2)throw Error('simulated interruption');
      return result;
    };return statement;
  };
  await assert.rejects(jobs.stepJob(env,job.id,10),/TRANSIENT_SOURCE_OR_INTERRUPTION/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM transaction_guards').get().n,0);
  assert.equal((await jobs.getJob(db,job.id)).cursor,0);
  db.prepare=prepare;
  for(let i=0;i<4&&(await jobs.getJob(db,job.id)).stage!=='complete';i++)await jobs.stepJob(env,job.id,10);
  assert.equal((await jobs.getJob(db,job.id)).stage,'complete');
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,2);sqlite.close();
});
