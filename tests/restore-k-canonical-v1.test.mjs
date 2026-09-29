import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';

const {restoreKCanonical}=await loadTS('lib/restore-k-canonical.ts');
const {normalizeCorporateActions}=await loadTS('lib/corporate-action-normalization.ts');
const fixture=JSON.parse(readFileSync(new URL('./fixtures/phase3/2330.json',import.meta.url)));
const structural=JSON.parse(readFileSync(new URL('./fixtures/restore-k-6949.json',import.meta.url)));

test('captured 2330 reference actions adjust OHLC equally, accumulate, and preserve raw volume',()=>{
 const raw=fixture.bars,original=JSON.stringify(raw),result=restoreKCanonical(raw,fixture.actions,'2330');
 assert.equal(result.status,'PARTIAL_COVERAGE');assert.equal(result.actions.length,4);assert.equal(result.unsupported.length,0);
 assert.equal(result.records.length,raw.length);
 assert.equal(new Set(result.records.map(b=>b.date)).size,raw.length);
 assert.ok(result.records.every((b,i)=>b.date===raw[i].date&&b.volume===raw[i].volume&&b.date<='2026-09-30'));
 for(const date of ['2025-09-15','2025-12-10','2026-03-16']){
  const i=raw.findIndex(b=>b.date===date),b=result.records[i],factor=fixture.actions.filter(a=>date<a.date).reduce((n,a)=>n*a.factor,1);
  for(const key of ['open','high','low','close'])assert.ok(Math.abs(b[key]-raw[i][key]*factor)<1e-8);
 }
 assert.equal(JSON.stringify(raw),original);
});

test('explicit structural reference is calculable; unknown or unverified actions are flagged',()=>{
 const raw=fixture.bars.slice(0,5),prior=raw[1],action={date:raw[2].date,beforePrice:prior.close,afterPrice:prior.close*2,kind:'CAPITAL_REDUCTION',source:'verified reference fixture'};
 const r=restoreKCanonical(raw,[action],'2330');
 assert.equal(r.actions[0].kind,'CAPITAL_REDUCTION');assert.equal(r.records[1].close,prior.close*2);
 assert.equal(r.records[2].close,raw[2].close);
 const partial=restoreKCanonical(raw,[action,{...action,kind:'UNVERIFIED',date:raw[3].date}],'2330');
 assert.equal(partial.unsupported[0].reason,'UNSUPPORTED_ACTION');
 assert.ok(partial.records.every(b=>b.date>=raw[3].date));
 assert.throws(()=>restoreKCanonical([raw[1],raw[0]],[],'2330'),/INVALID_RAW_HISTORY/);
 assert.equal(restoreKCanonical(raw,[],'2330').status,'NO_VERIFIED_ACTIONS');
});

test('6949 actual pre-halt 1490 → 74.5 reference, resume 2026-09-07; raw and volume unchanged',()=>{
 const raw=structural.bars,original=JSON.stringify(raw),normalized=normalizeCorporateActions('6949',raw,[]);
 assert.equal(normalized.unsupported.length,0);assert.equal(normalized.actions.length,1);
 const action=normalized.actions[0];
 assert.equal(action.kind,'PAR_VALUE_CHANGE');assert.equal(action.beforePrice,1490);
 assert.equal(action.afterPrice,74.5);assert.equal(action.afterPrice/action.beforePrice,0.05);
 const r=restoreKCanonical(raw,normalized.actions,'6949');
 assert.equal(r.unsupported.length,0);assert.equal(r.actions.length,1);
 assert.ok(r.records.length>0);assert.equal(new Set(r.records.map(b=>b.date)).size,r.records.length);
 assert.ok(r.records.every((b,i,a)=>i===0||b.date>a[i-1].date));
 assert.ok(r.records.every(b=>b.date<='2026-09-30'&&b.open>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)));
 const before=r.records.find(b=>b.date==='2026-08-26'),after=r.records.find(b=>b.date==='2026-09-07');
 assert.equal(before.close,74.5);assert.equal(before.adjustmentFactor,0.05);
 assert.equal(after.adjustmentFactor,1);assert.equal(after.close,raw.find(b=>b.date===after.date).close);
 assert.equal(before.volume,raw.find(b=>b.date===before.date).volume);
 assert.equal(after.volume,raw.find(b=>b.date===after.date).volume);
 assert.ok(!r.records.some(b=>b.date>='2026-08-27'&&b.date<'2026-09-07'));
 assert.ok(Math.abs(after.close/before.close-1)<0.2,'no 20x false structural gap');
 assert.equal(JSON.stringify(raw),original);
});
