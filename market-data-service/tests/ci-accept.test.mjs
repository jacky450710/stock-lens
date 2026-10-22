import test from 'node:test';import assert from 'node:assert/strict';
import {canonical,sha} from '../scripts/ci-release-core.mjs';
import {selectAcceptanceDate,drainDataset,readDataset} from '../scripts/ci-accept.mjs';
const session={candidateDate:'2026-10-22',calendarDate:'2026-10-22',canCheckDaily:true};
test('candidate is dynamic Taipei date, bounded official window, never hardcoded publication proof',()=>{
 assert.equal(selectAcceptanceDate(session,''),'2026-10-22');assert.equal(selectAcceptanceDate(session,'2026-10-20'),'2026-10-20');
 for(const date of ['2026-10-23','2026-10-18','2026-09-01','2026-02-30','invalid'])assert.throws(()=>selectAcceptanceDate(session,date));
 assert.throws(()=>selectAcceptanceDate({...session,canCheckDaily:false},''),/WINDOW_NOT_OPEN/);
});
test('bounded checkpoint steps and idempotent zero-step repeat are paced across datasets',async()=>{
 let time=100000,calls=0;const waits=[];
 const result=await drainDataset({dataset:'TWSE:price',date:'2026-10-22',now:()=>time,sleep:async ms=>{waits.push(ms);time+=ms;},deadline:1000000,call:async()=>++calls===1?{steps:1,status:'write'}:calls===2?{steps:1,status:'complete'}:{steps:0,status:'published'}});
 assert.equal(result.idempotentRepeatSteps,0);assert.equal(calls,3);assert.deepEqual(waits,[31000,31000]);
});
test('first HTTP failure stops without retry and source cooldown cannot loop',async()=>{
 for(const failure of [Error('T86_HTTP_429'),Error('T86_HTTP_302'),Error('NETWORK_ERROR')]){
  let calls=0;await assert.rejects(()=>drainDataset({dataset:'TWSE:institutional',date:'2026-10-22',call:async()=>{calls++;throw failure;}}));assert.equal(calls,1);
 }
 let calls=0;await assert.rejects(()=>drainDataset({dataset:'TWSE:price',date:'2026-10-22',call:async()=>{calls++;return {steps:0,status:'waiting-source-cooldown'};}}),/NOT_PROGRESSING/);assert.equal(calls,1);
});
test('step cap, deadline and non-idempotent repeated update fail closed',async()=>{
 let time=100000,calls=0;await assert.rejects(()=>drainDataset({dataset:'TWSE:price',date:'2026-10-22',now:()=>time,sleep:async ms=>{time+=ms;},deadline:100000000,call:async()=>{calls++;return {steps:1,status:'write'};}}),/STEP_LIMIT/);assert.equal(calls,140);
 await assert.rejects(()=>drainDataset({call:async()=>assert.fail(),now:()=>10,deadline:9}),/DEADLINE/);
 await assert.rejects(()=>drainDataset({call:async()=>({steps:1,status:'complete'}),sleep:async()=>{},pacer:{lastPost:0}}),/IDEMPOTENCY/);
});
function fixture(){const rows=[{symbol:'2330',foreignBuy:12},{symbol:'2383',foreignBuy:7}],records=rows.map((row,ordinal)=>({row,ordinal,sha256:sha(canonical(row))}));let root='0'.repeat(64);for(const r of records)root=sha(root+':'+r.sha256);return {protocol:'stock-lens-dataset-reader-v1',dataset:'TWSE:institutional',dataDate:'2026-10-22',generation:'generation',rootHash:root,recordCount:2,metadata:{completeness:'partial'},cursor:0,nextCursor:null,records};}
test('T86 Reader verifies actual page order, every row hash and final root',async()=>{
 const page=fixture();const result=await readDataset({date:page.dataDate,call:async()=>page});assert.equal(result.count,2);assert.equal(result.rootHash,page.rootHash);assert.equal(result.completeness,'partial');
 for(const change of [{dataDate:'2026-10-20'},{metadata:{completeness:'complete'}},{recordCount:3},{rootHash:'0'.repeat(64)},{records:[{...page.records[0],row:{symbol:'fake'}}]},{records:[page.records[1],page.records[0]]},{nextCursor:0}])await assert.rejects(()=>readDataset({date:page.dataDate,call:async()=>({...page,...change})}));
});
test('T86 pagination fixes generation and rejects same-length changed content',async()=>{
 const p=fixture();let calls=0;
 const r=await readDataset({date:p.dataDate,call:async()=>{calls++;return calls===1?{...p,records:p.records.slice(0,1),nextCursor:1}:{...p,cursor:1,records:p.records.slice(1)};}});assert.equal(r.count,2);assert.equal(calls,2);
 calls=0;await assert.rejects(()=>readDataset({date:p.dataDate,call:async()=>++calls===1?{...p,records:p.records.slice(0,1),nextCursor:1}:{...p,cursor:1,generation:'changed',records:p.records.slice(1)}}),/VERSION_INVALID/);
});
