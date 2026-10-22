import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const sqlite=runtime(),vars=globalThis.__v2env;vars.STOCK_LENS_MODE='unlocked';vars.DATA_JOB_OWNER_PRIVATE='1';
const daily=await loadRuntime('lib/official-daily.ts'),writer=await loadRuntime('lib/premium-batch-writer.ts'),snapshot=await loadRuntime('lib/server-snapshot.ts'),official=await loadRuntime('lib/official-fetch.ts');
const payload=date=>JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-official-'+date.replaceAll('-','')+'.json.gz')));
test('original Sites officialDay and 25-row Writer publish real 10/22 without Cloudflare Token or schema changes',async()=>{
 const old=fetch;let calls=0;globalThis.fetch=async input=>{calls++;const url=new URL(input);assert.equal(url.origin,'https://www.twse.com.tw');assert.equal(url.searchParams.get('date'),'20261022');return calls===1?new Response(null,{status:503}):Response.json(payload('2026-10-22'));};
 try{const before=sqlite.prepare('SELECT total_changes() n').get().n,rows=await daily.officialDay('上市','2026-10-22',{persist:false});assert.equal(calls,2);assert.equal(sqlite.prepare('SELECT total_changes() n').get().n,before);assert.equal(rows.length,1242);assert(rows.every(r=>r.tradeDate==='2026-10-22'));assert.equal(rows.find(r=>r.symbol==='8046').close,1265);
 const key='official-price-day:TWSE:2026-10-22';let job=await writer.beginRowWrite(key,{market:'上市',source:'TWSE',tradeDate:'2026-10-22',rows},'2026-10-22','isolated-original-source',25);let steps=0;
 while(job.stage!=='complete'&&steps++<180){const prior=job.processedItems;job=await writer.stepRowWrite(job);assert(job.processedItems-prior<=25);}
 assert.equal(job.stage,'complete');const saved=await snapshot.readSnapshot(key,true);assert.equal(saved.data.rows.length,1242);assert.equal(saved.dataDate,'2026-10-22');assert.deepEqual(saved.data.rows,rows);console.log(JSON.stringify({evidence:'ORIGINAL_SITES_WRITER_ISOLATED_SQLITE',date:saved.dataDate,records:rows.length,steps,cloudflareTokenUsed:false,remoteWrites:false}));
 }finally{globalThis.fetch=old;}
});
test('original official parser rejects corrupt bars and duplicates instead of publishing a silently reduced market',async()=>{
 const old=fetch;
 for(const mutate of [p=>{p.tables.find(t=>t.fields?.includes('證券代號')).data.find(r=>r[0]==='8046')[6]='1'},p=>{const t=p.tables.find(t=>t.fields?.includes('證券代號'));t.data.push(t.data.find(r=>r[0]==='8046'));}]){
 const value=payload('2026-10-21');mutate(value);let calls=0;globalThis.fetch=async()=>{calls++;return Response.json(value);};const before=sqlite.prepare('SELECT total_changes() n').get().n;await assert.rejects(daily.officialDay('上市','2026-10-21',{persist:false}),/OFFICIAL_PRICE_(OHLCV|IDENTITY)_INVALID/);assert.equal(calls,1);assert.equal(sqlite.prepare('SELECT total_changes() n').get().n,before);
 }globalThis.fetch=old;
});
test('5xx fallback is bounded to the exact official price endpoint; auth/rate-limit and unsafe redirect do not trigger alternate',async()=>{
 const old=fetch;
 try{for(const status of [401,403,429]){let calls=0;globalThis.fetch=async()=>{calls++;return new Response(null,{status})};const r=await official.fetchOfficialJson('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20261022');assert.equal(r.status,status);assert.equal(calls,1);}
 let calls=0;globalThis.fetch=async()=>{calls++;return new Response(null,{status:503})};await official.fetchOfficialJson('https://www.twse.com.tw/rwd/zh/fund/T86');assert.equal(calls,1);
 calls=0;globalThis.fetch=async()=>{calls++;return calls===1?new Response(null,{status:503}):new Response(null,{status:302,headers:{location:'https://evil.invalid/'}})};await assert.rejects(official.fetchOfficialJson('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX'),/REDIRECT_LIMIT/);assert.equal(calls,2);
 }finally{globalThis.fetch=old;}
});
test('legacy TPEx errors are not successful data and latest CSV cannot be relabelled to an older cursor',async()=>{
 const old=fetch;let calls=0;const header='資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額';
 globalThis.fetch=async input=>{calls++;const u=new URL(input);assert.equal(u.origin,'https://www.tpex.org.tw');return calls===1?new Response(null,{status:302,headers:{location:'https://www.tpex.org.tw/errors'}}):new Response(header+'\n115/10/22,6488,SYNTHETIC TRANSPORT TEST,101,1,100,102,99,100000,10000000',{headers:{'content-type':'text/csv'}});};
 try{const before=sqlite.prepare('SELECT total_changes() n').get().n;await assert.rejects(daily.officialDay('上櫃','2026-10-12',{persist:false}),/TPEX_PUBLISHED_DATE_UNAVAILABLE/);assert.equal(calls,2);assert.equal(sqlite.prepare('SELECT total_changes() n').get().n,before);}finally{globalThis.fetch=old;}
});
test('production entry remains write-denying and scheduling inert; local prototype does not bypass deployed capabilities',()=>{
 const entry=readFileSync('worker/index.ts','utf8'),runtimeCode=readFileSync('lib/source-reader-runtime.ts','utf8');assert.match(entry,/async scheduled\(\)\{return;\}/);assert.doesNotMatch(entry,/runUpdateStep|ctx.waitUntil/);assert.match(runtimeCode,/run:blocked/);assert.match(runtimeCode,/batch:blocked/);
});
