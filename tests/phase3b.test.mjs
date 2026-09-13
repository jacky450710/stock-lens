import test from 'node:test';import assert from 'node:assert/strict';import {loadTS} from './load-ts.mjs';
const {requestMarketJSON,adjustmentFailure,sanitizedBody}=await loadTS('lib/upstream-data.ts');
const {CHART_RANGES,visibleBarCount}=await loadTS('lib/chart-range.ts');
test('HTTP failures and timeout retain REQUEST_FAILED, redact developer log credentials',async()=>{
 const original=globalThis.fetch,log=console.error,logs=[];console.error=(...args)=>logs.push(args);
 try{for(const status of [400,429,500]){globalThis.fetch=async()=>new Response(JSON.stringify({msg:'denied',token:'SECRET'}),{status});await assert.rejects(()=>requestMarketJSON(new URL('https://example.test/data?token=SECRET'),{symbol:'2327',market:'上市'}),e=>{assert.equal(adjustmentFailure(e),'REQUEST_FAILED');assert.equal(e.httpStatus,status);assert.equal(e.responseBody.token,'[redacted]');return true})}
 globalThis.fetch=async()=>{throw new Error('timeout')};await assert.rejects(()=>requestMarketJSON(new URL('https://example.test/data'),{symbol:'6488',market:'上櫃'}),e=>adjustmentFailure(e)==='REQUEST_FAILED');assert.ok(!JSON.stringify(logs).includes('SECRET'));
 }finally{globalThis.fetch=original;console.error=log}
});
test('successful empty data is distinct from request failure',async()=>{const original=globalThis.fetch;try{globalThis.fetch=async()=>new Response(JSON.stringify({status:200,data:[]}));assert.deepEqual((await requestMarketJSON(new URL('https://example.test'),{symbol:'2308',market:'上市'})).data,[]);assert.equal(adjustmentFailure(new Error('ADJUSTMENT_DATA_MISSING')),'DATA_UNAVAILABLE')}finally{globalThis.fetch=original}});
test('credential redaction includes nested authorization',()=>assert.deepEqual(sanitizedBody({nested:{authorization:'secret'},msg:'Bearer abc'}),{nested:{authorization:'[redacted]'},msg:'Bearer [redacted]'}));
test('calendar ranges handle leap day and all loaded history; no bar-count options',()=>{
 assert.deepEqual(CHART_RANGES.day.map(x=>x.label),['3個月','6個月','1年']);assert.deepEqual(CHART_RANGES.week.map(x=>x.months),[12,36,60]);assert.deepEqual(CHART_RANGES.month.map(x=>x.months),[60,120,null]);
 const bars=['2023-02-27','2023-02-28','2024-02-29'].map(date=>({date}));assert.equal(visibleBarCount(bars,12),2);assert.equal(visibleBarCount(bars,null),3);assert.equal(visibleBarCount([],null),0);
 const adjusted=bars.map(b=>({...b,close:123}));assert.equal(visibleBarCount(adjusted,12),visibleBarCount(bars,12));
});
