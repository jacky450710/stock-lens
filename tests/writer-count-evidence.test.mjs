import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const sqlite=runtime();
const writer=await loadRuntime('lib/premium-batch-writer.ts');
const key='market-flow:summary:count-evidence';
for(const [label,input,received,reason] of [
 ['missing array',{count:2143,privateInput:'must not log'},null,'ROW_ARRAY_MISSING'],
 ['empty array',{rows:[],count:2143,privateInput:'must not log'},0,'ROW_ARRAY_EMPTY'],
 ['over limit',{rows:Array.from({length:3001},()=>({privateInput:'must not log'})),recordCount:3001},3001,'ROW_LIMIT_EXCEEDED'],
])test(`${label}: preserves guard/code, exposes counts only and performs no D1 write`,async()=>{
 const before=sqlite.prepare('SELECT COUNT(*) n FROM data_snapshots').get().n,logs=[],original=console.error;
 try{console.error=(...args)=>logs.push(args);
 await assert.rejects(writer.beginRowWrite(key,input,'2026-10-16','local-count-test'),e=>{
  assert.equal(e.message,'WRITER_ROW_COUNT_INVALID');assert.equal(e.validationEvidence.receivedCount,received);
  assert.equal(e.validationEvidence.expectedMin,1);assert.equal(e.validationEvidence.expectedMax,3000);
  assert.equal(e.validationEvidence.declaredCount,input.count??input.recordCount);assert.equal(e.validationEvidence.reason,reason);
  assert.equal(e.validationEvidence.snapshotKey,key);assert.doesNotMatch(JSON.stringify(e.validationEvidence),/must not log|privateInput/);return true;
 });assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM data_snapshots').get().n,before);assert.doesNotMatch(JSON.stringify(logs),/must not log|privateInput/);
 }finally{console.error=original;}
});
test('date mismatch remains a separate validation failure, never recast as count mismatch',async()=>{
 await assert.rejects(writer.beginRowWrite('official-price-day:TWSE:2026-10-16',{tradeDate:'2026-10-16',rows:[{symbol:'2330',tradeDate:'2026-10-15'}]},'2026-10-16','date-test'),/WRITER_DATASET_DATE_MISMATCH/);
});
