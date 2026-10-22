import test from 'node:test';
import assert from 'node:assert/strict';
import {load,sqliteD1} from './helpers.mjs';
import {date,fixture} from './fixture.mjs';
const twse=await load('twse'),jobs=await load('jobs');
const response=()=>Response.json(fixture(1000));

test('official adapter: one valid daily JSON response, exact date; no DB writes',async()=>{
  let calls=0;
  const result=await twse.fetchOfficialDay(date,{fetch:async(url,options)=>{
    calls++;assert.equal(new URL(url).hostname,'www.twse.com.tw');assert.equal(options.redirect,'manual');return response();
  }});
  assert.equal(calls,1);assert.equal(result.table.data.length,1000);
  const normalized=twse.validateRows(result.table.fields,result.table.data.slice(0,25),date);
  assert.ok(normalized.rows.every(r=>r.previousClose===null&&r.change===null));
});

test('timeout aborts source once; network and malformed JSON have distinct sanitized codes',async()=>{
  let calls=0;
  await assert.rejects(twse.fetchOfficialDay(date,{timeoutMs:5,fetch:async(url,{signal})=>{
    calls++;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true}));
  }}),/OFFICIAL_TIMEOUT/);assert.equal(calls,1);
  await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>{throw new TypeError('private network details');}}),e=>e.message==='OFFICIAL_NETWORK_ERROR');
  await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>new Response('{bad',{headers:{'content-type':'application/json'}})}),/OFFICIAL_JSON_INVALID/);
});

for(const location of ['https://evil.example/','https://www.twse.com.tw/error.html','http://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX','']) {
  test(`unsafe/missing redirect rejected without following: ${location||'(missing)'}`,async()=>{
    let calls=0;
    await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>{calls++;return new Response(null,{status:302,headers:location?{location}:{}});}}),/OFFICIAL_REDIRECT_REJECTED/);
    assert.equal(calls,1);
  });
}

test('one official same-path redirect allowed; redirect loops and HTML error pages rejected',async()=>{
  let calls=0;const location=twse.twseUrl(date);
  await twse.fetchOfficialDay(date,{fetch:async()=>++calls===1?new Response(null,{status:302,headers:{location}}):response()});assert.equal(calls,2);
  calls=0;await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>{calls++;return new Response(null,{status:302,headers:{location}});}}),/OFFICIAL_REDIRECT_LIMIT/);assert.equal(calls,2);
  calls=0;await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>++calls===1?new Response(null,{status:302,headers:{location}}):new Response('<html>Error</html>',{headers:{'content-type':'text/html'}})}),/OFFICIAL_CONTENT_TYPE_INVALID/);assert.equal(calls,2);
});

for(const status of [429,500,503]) test(`HTTP ${status}: backoff, maximum three fetches, exhausted checkpoint stops`,async()=>{
  const {env,sqlite,db}=sqliteD1();env.ALLOW_OFFICIAL_FETCH='1';const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response(null,{status});};
  try {
    const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true);
    for(let i=0;i<3;i++) {
      if(i)sqlite.prepare('UPDATE jobs SET next_attempt_at=0 WHERE id=?').run(job.id);
      await assert.rejects(jobs.stepJob(env,job.id),new RegExp('OFFICIAL_HTTP_'+status));
      const state=await jobs.getJob(db,job.id);
      assert.equal(state.fetch_attempts,i+1);assert.equal(state.stage,'fetch');assert.equal(state.last_error,'OFFICIAL_HTTP_'+status);
      assert.ok(state.next_attempt_at>=Math.floor(Date.now()/1000)+30*2**i-2);
      await assert.rejects(jobs.stepJob(env,job.id),new RegExp(i===2?'FETCH_RETRY_EXHAUSTED':'FETCH_BACKOFF'));
      assert.equal(calls,(i+1)*(status>=500?2:1));
    }
    assert.equal((await jobs.getJob(db,job.id)).stage,'failed');
    assert.equal((await jobs.stepJob(env,job.id)).skipped,true);assert.equal(calls,3*(status>=500?2:1));
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM quotes').get().n,0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  } finally {globalThis.fetch=original;sqlite.close();}
});

test('wrong official date/content stops job; no invalid publication or retry loop',async()=>{
  const {env,sqlite,db}=sqliteD1();env.ALLOW_OFFICIAL_FETCH='1';const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return Response.json({...fixture(1000),date:'20261013'});};
  try {
    const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true);
    await assert.rejects(jobs.stepJob(env,job.id),/OFFICIAL_DATE_OR_STATUS_INVALID/);
    assert.equal((await jobs.getJob(db,job.id)).stage,'failed');assert.equal((await jobs.stepJob(env,job.id)).skipped,true);
    assert.equal(calls,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM publications').get().n,0);
  } finally {globalThis.fetch=original;sqlite.close();}
});

for(const code of ['OFFICIAL_TIMEOUT','OFFICIAL_NETWORK_ERROR']) test(`${code}: persisted finite retry budget then terminal failure`,async()=>{
  const {env,sqlite,db}=sqliteD1();env.ALLOW_OFFICIAL_FETCH='1';const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;if(code==='OFFICIAL_NETWORK_ERROR')throw new TypeError('network unavailable');throw Error('OFFICIAL_TIMEOUT');};
  try {
    const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID()},true);
    for(let i=0;i<3;i++) {
      sqlite.prepare('UPDATE jobs SET next_attempt_at=0 WHERE id=?').run(job.id);
      await assert.rejects(jobs.stepJob(env,job.id),new RegExp(code));
      assert.equal((await jobs.getJob(db,job.id)).last_error,code);
    }
    await assert.rejects(jobs.stepJob(env,job.id),/FETCH_RETRY_EXHAUSTED/);
    assert.equal((await jobs.getJob(db,job.id)).stage,'failed');
    assert.equal((await jobs.stepJob(env,job.id)).skipped,true);assert.equal(calls,3);
  } finally {globalThis.fetch=original;sqlite.close();}
});

test('one bounded official legacy fallback on 5xx, exact date and provenance; never bypass rate-limit/auth/invalid payload',async()=>{
 let calls=[];const r=await twse.fetchOfficialDay(date,{fetch:async url=>{calls.push(String(url));return calls.length===1?new Response(null,{status:503}):response();}});assert.equal(calls.length,2);assert(new URL(calls[1]).pathname==='/exchangeReport/MI_INDEX');assert.equal(r.source,calls[1]);
 for(const status of [401,403,429]){let n=0;await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>{n++;return new Response(null,{status});}}),new RegExp('OFFICIAL_HTTP_'+status));assert.equal(n,1);}
 let n=0;await assert.rejects(twse.fetchOfficialDay(date,{fetch:async()=>{n++;return n===1?new Response(null,{status:503}):new Response(null,{status:302,headers:{location:twse.twseUrl(date)}});}}),/OFFICIAL_REDIRECT_LIMIT/);assert.equal(n,2);
});
