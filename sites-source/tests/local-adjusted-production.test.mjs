import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {bundle} from './market-product-fixtures.mjs';import {loadTS} from './load-ts.mjs';import {captured,environment,datasets,events} from './local-adjusted-fixtures.mjs';
const {technicalView}=await loadTS('lib/technical-view.ts');
const fields=['open','high','low','close'];
for(const id of ['2330','2409','0050','2317','6488'])test(id+' production-style: external adjusted APIs offline, local OHLC/actions -> durable adjusted series',async t=>{
 const f=captured(id),x=await environment(t,f),pending=await x.get();assert.equal(pending.adjustmentStatus,'INITIALIZING');assert.equal(pending.diagnostics.rawDataCount,f.bars.length);assert.equal(x.calls.length,0,'reader never calls upstream');
 await x.prepare();const h=await x.get();assert.equal(h.adjustmentStatus,'VALIDATED',JSON.stringify(h.diagnostics));assert.equal(h.diagnostics.cacheStatus,'HIT');assert.equal(h.diagnostics.adjustedCalculationStatus,'READY');assert.equal(h.diagnostics.failureStage,null);assert.equal(h.diagnostics.corporateActionCount,events(f).length);
 assert.ok(x.calls.every(u=>!u.href.includes('TaiwanStockPriceAdj')&&!u.hostname.includes('yahoo')));
 assert.equal(h.adjusted.length,f.bars.length);assert.equal(h.adjusted.at(-1).close,f.bars.at(-1).close);
 for(let i=0;i<f.bars.length;i++){const r=f.bars[i],a=h.adjusted[i],factor=events(f).filter(e=>e.date>r.date&&e.date<=f.bars.at(-1).date).reduce((p,e)=>p*e.factor,1);for(const k of fields)assert.ok(Math.abs(a[k]-r[k]*factor)<1e-8);assert.equal(a.volume,r.volume);assert.ok(a.high>=Math.max(a.open,a.close));assert.ok(a.low<=Math.min(a.open,a.close));}
 if(events(f).length)assert.notEqual(h.raw[0].close,h.adjusted[0].close);else assert.deepEqual(h.raw.map(b=>b.close),h.adjusted.map(b=>b.close));
 const before=x.calls.length;await x.prepare();assert.equal((await x.get()).adjustmentStatus,'VALIDATED');assert.equal(x.calls.length,before);assert.ok(globalThis.productDB.has('history-v6-local:'+id));assert.ok(globalThis.productDB.has('corporate-actions-v1:'+id));
 for(const tf of ['day','week','month']){const raw=technicalView(f,h,tf,'raw'),adj=technicalView(f,h,tf,'adjusted');assert.equal(raw.effectiveMode,'raw');assert.equal(adj.effectiveMode,'adjusted');assert.equal(adj.bars.at(-1).close,f.bars.at(-1).close);assert.ok(adj.analysis.kd.every(v=>Number.isFinite(v.k)&&Number.isFinite(v.d)));assert.ok(adj.analysis.dif.every(Number.isFinite));if(events(f).length){assert.notDeepEqual(adj.bars.map(b=>fields.map(k=>b[k])),raw.bars.map(b=>fields.map(k=>b[k])));if(adj.bars.length>1){assert.notDeepEqual(adj.analysis.kd,raw.analysis.kd);assert.notDeepEqual(adj.analysis.dif,raw.analysis.dif)}}else{assert.deepEqual(adj.analysis.kd,raw.analysis.kd)} }
});
test('split and face-value reference prices both use local latest-day basis, including reverse factors',async()=>{
 const {locallyAdjusted}=await bundle('lib/history-view.ts'),f=captured('0050'),face=JSON.parse(readFileSync('tests/fixtures/technical/par-value-4763.json'));
 assert.ok(JSON.stringify(face).includes('88.5')||JSON.stringify(face).includes('88.50'));
 for(const factor of [.1,4]){const a={date:f.bars[5].date,factor,source:'official reference regression'},r=locallyAdjusted(f.bars,[a]);assert.equal(r.adjusted[0].close,f.bars[0].close*factor);assert.equal(r.adjusted.at(-1).close,f.bars.at(-1).close);assert.equal(r.adjusted[0].volume,f.bars[0].volume)}
});
test('mixed source priority completes each action family independently; global FinMind feeds omit symbol filter',async t=>{
 const f=captured('0050'),x=await environment(t,f,{official:true,failOfficial:2});await x.prepare();const h=await x.get();assert.equal(h.adjustmentStatus,'VALIDATED');assert.match(h.diagnostics.corporateActionSource,/TWSE.*FinMind/);assert.equal(h.diagnostics.fallbackUsed,true);assert.ok(x.calls.find(u=>u.searchParams.get('dataset')===datasets[2]&&!u.searchParams.has('data_id')));
});
test('all upstream offline retains previously verified ledger and D1 ready series past short TTL',async t=>{
 const f=captured('2409'),options={},x=await environment(t,f,options);await x.prepare();const one=await x.get();options.failAll=true;
 for(const v of globalThis.productDB.values())v.updatedAt=Date.now()-86400000;
 const ledger=globalThis.productDB.get('corporate-actions-v1:'+f.id).data;ledger.nextCheckAt=Date.now()-1;
 await x.prepare();const two=await x.get();assert.equal(two.adjustmentStatus,'VALIDATED');assert.equal(two.diagnostics.cacheStatus,'HIT');assert.equal(two.diagnostics.refreshFailureStage,'CORPORATE_ACTIONS');assert.equal(two.sourceRevision,one.sourceRevision);assert.deepEqual(two.adjusted,one.adjusted);assert.equal(globalThis.productJobLease,false);
});
test('missing action family is explicit retryable failure and keeps raw technical page populated',async t=>{
 const f=captured('2330'),options={failFamily:datasets[1]},x=await environment(t,f,options);await x.prepare();const bad=await x.get();assert.equal(bad.adjusted,null);assert.equal(bad.diagnostics.failureStage,'CORPORATE_ACTIONS');assert.equal(bad.diagnostics.corporateActionCount,null);assert.ok(bad.retryAfterSeconds>0);assert.equal(technicalView(f,bad,'day','adjusted').effectiveMode,'raw');assert.ok(technicalView(f,bad,'day','adjusted').analysis.m20.at(-1));
 const count=x.calls.length;await x.prepare();assert.equal(x.calls.length,count,'failed jobs back off');options.failFamily=null;await x.prepare(true);assert.equal((await x.get()).adjustmentStatus,'VALIDATED');assert.equal(globalThis.productJobLease,false);
});
test('corporate revision invalidates adjusted series; source labels alone do not change factors',async t=>{
 const f=captured('2330'),x=await environment(t,f);await x.prepare();const one=await x.get(),entry=globalThis.productDB.get('corporate-actions-v1:'+f.id),{contentRevision}=await bundle('lib/corporate-action-ledger.ts');
 entry.data.actions[0].afterPrice-=1;entry.data.actions[0].factor=entry.data.actions[0].afterPrice/entry.data.actions[0].beforePrice;entry.data.revision=await contentRevision(entry.data.actions.map(a=>[a.date,a.factor]));
 assert.equal((await x.get()).adjusted,null,'changed revision cannot serve old adjusted prices');await x.prepare();const two=await x.get();assert.equal(two.adjustmentStatus,'VALIDATED');assert.notEqual(two.sourceRevision,one.sourceRevision);assert.notEqual(two.adjusted[0].close,one.adjusted[0].close);assert.equal(two.adjusted.at(-1).close,one.adjusted.at(-1).close);assert.equal(x.calls.filter(u=>u.searchParams.has('dataset')).length,4);
 entry.data.actions[0].source='another verified reference';await x.prepare();assert.equal((await x.get()).sourceRevision,two.sourceRevision);
});
test('new trading day without action reuses prefix; new event recomputes only affected historical prefix',async t=>{
 const f=captured('2330'),last=f.bars.pop(),x=await environment(t,f);await x.prepare();const old=await x.get(),stock=globalThis.productDB.get('stock:'+f.id).data,ledger=globalThis.productDB.get('corporate-actions-v1:'+f.id).data;
 stock.bars.push(last);const count=x.calls.length;assert.equal((await x.get()).adjusted,null);await x.prepare();let prepared=globalThis.productDB.get('history-v6-local:'+f.id).data;assert.equal(prepared.diagnostics.recomputedBars,1);assert.equal(prepared.diagnostics.reusedBars,f.bars.length);assert.ok(x.calls.length>count,'new day extends corporate-action coverage through verified sources');assert.equal(ledger.coverageThrough,f.bars.at(-1).date);assert.equal(globalThis.productDB.get('corporate-actions-v1:'+f.id).data.coverageThrough,last.date);assert.deepEqual(prepared.adjusted.slice(0,-1),old.adjusted);
 const {contentRevision}=await bundle('lib/corporate-action-ledger.ts');const currentLedger=globalThis.productDB.get('corporate-actions-v1:'+f.id).data;currentLedger.actions.push({date:last.date,beforePrice:100,afterPrice:95,factor:.95,source:'test of newly published action'});currentLedger.revision=await contentRevision(currentLedger.actions.map(a=>[a.date,a.factor]));await x.prepare();prepared=globalThis.productDB.get('history-v6-local:'+f.id).data;assert.equal(prepared.diagnostics.recomputedBars,f.bars.length);assert.equal(prepared.diagnostics.reusedBars,1);assert.equal(prepared.adjusted.at(-1).close,last.close);
});
test('financially unchanged stock timestamp does not invalidate durable adjusted cache',async t=>{
 const f=captured('2409'),x=await environment(t,f);await x.prepare();const one=await x.get(),count=x.calls.length;globalThis.productDB.get('stock:'+f.id).data.fetchedAt='different-check-time';await x.prepare();const two=await x.get();assert.equal(two.sourceRevision,one.sourceRevision);assert.equal(x.calls.length,count);assert.deepEqual(two.adjusted,one.adjusted);
});
test('same-day native correction invalidates price hash and recalculates only corrected bar',async t=>{
 const f=captured('2330'),x=await environment(t,f);await x.prepare();const one=await x.get(),entry=globalThis.productDB.get('stock:'+f.id);entry.data=structuredClone(entry.data);const b=entry.data.bars[0];for(const k of fields)b[k]*=1.001;assert.equal((await x.get()).adjusted,null);await x.prepare();const two=await x.get();assert.notEqual(two.sourceRevision,one.sourceRevision);assert.notEqual(two.adjusted[0].close,one.adjusted[0].close);assert.equal(globalThis.productDB.get('history-v6-local:'+f.id).data.diagnostics.recomputedBars,1);
});
test('duplicate preparation is shared and releases the cross-worker D1 lease',async t=>{
 const f=captured('6488'),x=await environment(t,f);await Promise.all([x.prepare(),x.prepare(),x.prepare()]);assert.equal((await x.get()).adjustmentStatus,'VALIDATED');assert.equal(x.calls.length,4);assert.equal(globalThis.productJobLease,false);
});
test('empty raw cannot masquerade as ready; diagnostics never contain upstream error bodies or credentials',async t=>{
 const f=captured('2330'),x=await environment(t,f,{failAll:true});globalThis.productDB.get('stock:'+f.id).data.bars=[];const j=await x.get();assert.equal(j.diagnostics.rawDataCount,0);assert.equal(j.adjusted,null);
 const {safeFailure}=await bundle('lib/corporate-action-ledger.ts');assert.equal(safeFailure(Error('token=private-value, failed request')),'SOURCE_UNAVAILABLE');assert.equal(safeFailure(Error('HTTP_503 secret-value')),'UPSTREAM_HTTP_503');
});
test('invalid reference and incomplete ledger coverage cannot be accepted as a valid empty action list',async t=>{
 const f=captured('2330'),x=await environment(t,f,{rows:{[datasets[0]]:[{stock_id:f.id,date:f.events[0].date,before_price:0,after_price:1}]}});await x.prepare();assert.equal((await x.get()).adjustmentStatus,'REQUEST_FAILED');assert.ok(!globalThis.productDB.has('corporate-actions-v1:'+f.id));
});
test('D1 adjusted write failure retains the old pointer, reports persistence stage, keeps raw and releases lease',async t=>{
 const f=captured('2330'),x=await environment(t,f);await x.prepare();const previous=structuredClone(globalThis.productDB.get('history-v6-local:'+f.id));const entry=globalThis.productDB.get('stock:'+f.id);entry.data=structuredClone(entry.data);for(const k of fields)entry.data.bars[0][k]*=1.001;
 const set=globalThis.productDB.set;t.mock.method(globalThis.productDB,'set',function(k,v){if(k==='history-v6-local:'+f.id)throw Error('SNAPSHOT_WRITE_COUNT_MISMATCH');return set.call(this,k,v)});
 await x.prepare();const j=await x.get();assert.equal(j.adjusted,null);assert.equal(j.diagnostics.failureStage,'PERSISTENCE');assert.equal(j.raw[0].close,entry.data.bars[0].close);assert.deepEqual(globalThis.productDB.get('history-v6-local:'+f.id),previous);assert.equal(globalThis.productJobLease,false);
});
test('action coverage and revision hash are mandatory; corrupt cache cannot relabel raw candles as adjusted',async t=>{
 const f=captured('2409'),x=await environment(t,f);await x.prepare();const entry=globalThis.productDB.get('corporate-actions-v1:'+f.id);entry.data.coverageThrough=f.bars.at(-2).date;assert.equal((await x.get()).adjusted,null);entry.data.coverageThrough=f.bars.at(-1).date;entry.data.actions[0].factor=.25;assert.equal((await x.get()).adjusted,null);
});
