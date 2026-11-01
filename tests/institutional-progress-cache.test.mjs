import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const db=runtime(),root='tests/fixtures/official/t86-periods/',dates=JSON.parse(readFileSync(root+'manifest.json')).latest60ExpectedDates;
const oldFetch=globalThis.fetch,oldCaches=globalThis.caches,clock=Date.now;
const payloads=new Map(dates.map(date=>[date,JSON.parse(gunzipSync(readFileSync(root+date+'.json.gz')))]));
function setup(){const entries=new Map();globalThis.caches={default:{match:async key=>entries.get(String(key))?.clone(),put:async(key,value)=>{entries.set(String(key),value.clone());}}};let dated=0;globalThis.fetch=async input=>{const url=new URL(input);if(url.pathname.includes('holidaySchedule'))return Response.json(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz'))));const date=url.searchParams.get('date').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');assert(payloads.has(date),String(url));dated++;return Response.json(payloads.get(date));};return {entries,get dated(){return dated;}};}
test.afterEach(()=>{globalThis.fetch=oldFetch;Date.now=clock;if(oldCaches===undefined)delete globalThis.caches;else globalThis.caches=oldCaches;});test.after(()=>db.close());
test('retained real T86: separate Source module per page accumulates60sessions; reloaded analysis reads all60 without dated refetch',async()=>{
 const edge=setup(),before=db.prepare('SELECT total_changes() n').get().n;
 for(let i=0;i<60;i+=4){const source=await loadRuntime('lib/official-institutional-page.ts',true),wanted=dates.slice(i,i+4),page=await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,wanted);assert.equal(page.days.length,4);}
 assert.equal(edge.dated,60);const analysis=await loadRuntime('lib/official-analysis-datasets.ts',true),result=await analysis.onlineInstitutionalHistory('2330','上市',dates.at(-1));assert.equal(result.days.length,60);assert.equal(result.complete,true);assert.deepEqual(result.missingDates,[]);assert.equal(edge.dated,60);assert(result.windows.every(w=>w.complete));assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
 const source=await loadRuntime('lib/official-institutional-page.ts',true),cached=await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,dates.slice(-4));assert(cached.sourceChecks.every(c=>c.cacheMode==='verified-stock-cache'&&c.httpStatus===null));assert.equal(edge.dated,60);
});
test('six retained days survive Source reload and grow by bounded12-date increments instead of restarting at six',async()=>{
 const edge=setup(),source=await loadRuntime('lib/official-institutional-page.ts',true);await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,dates.slice(-4));await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,dates.slice(-6,-4));
 assert.equal(edge.dated,6);for(const n of [18,30]){const analysis=await loadRuntime('lib/official-analysis-datasets.ts',true),result=await analysis.onlineInstitutionalHistory('2330','上市',dates.at(-1));assert.equal(result.days.length,n);assert.equal(result.complete,false);assert.equal(result.missingDates.length,60-n);}assert.equal(edge.dated,30);
});
test('cache integrity/identity/age fail closed and cache does not claim durable storage',async()=>{
 const edge=setup(),source=await loadRuntime('lib/official-institutional-page.ts',true);await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,dates.slice(-4));
 const key=[...edge.entries.keys()].find(key=>key.includes('__institutional-progress/'));assert(key);assert.equal(edge.entries.get(key).headers.get('Cache-Control'),'max-age=21600');
 let cache=await loadRuntime('lib/institutional-progress-cache.ts',true);assert.deepEqual(await cache.readInstitutionalProgress('1802','上市',dates.at(-1)),[]);
 const tampered=await edge.entries.get(key).clone().json();tampered.rows[0].foreign++;edge.entries.set(key,Response.json(tampered));cache=await loadRuntime('lib/institutional-progress-cache.ts',true);assert.deepEqual(await cache.readInstitutionalProgress('2330','上市',dates.at(-1)),[]);
 edge.entries.set(key,Response.json({...tampered,rows:[],contentHash:'not-a-hash'}));cache=await loadRuntime('lib/institutional-progress-cache.ts',true);assert.deepEqual(await cache.readInstitutionalProgress('2330','上市',dates.at(-1)),[]);
 await assert.rejects(()=>cache.retainInstitutionalProgress('2330','上市',dates.at(-1),[{...tampered.rows[0],id:'1802'}]),/PROGRESS_INVALID|TOTAL/);
});
test('expired verified rows do not become fresh merely because progress is read or re-saved',async()=>{
 setup();const source=await loadRuntime('lib/official-institutional-page.ts',true);await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,dates.slice(-4));Date.now=()=>clock()+7*3600000;const cache=await loadRuntime('lib/institutional-progress-cache.ts',true);assert.deepEqual(await cache.readInstitutionalProgress('2330','上市',dates.at(-1)),[]);
});
test('one uncached date gets a finite6second deadline; cold four-date batch stays3.5seconds per official call',async()=>{
 setup();const timeout=AbortSignal.timeout,deadlines=[];AbortSignal.timeout=ms=>{deadlines.push(ms);return timeout(ms);};
 try{let source=await loadRuntime('lib/official-institutional-page.ts',true);await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,dates.slice(-4));assert(deadlines.includes(3500));deadlines.length=0;source=await loadRuntime('lib/official-institutional-page.ts',true);await source.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,[dates.at(-5)]);assert(deadlines.includes(6000));assert(!deadlines.includes(3500));}finally{AbortSignal.timeout=timeout;}
});
