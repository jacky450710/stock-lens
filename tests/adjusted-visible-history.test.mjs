import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {loadRuntime} from './v2-runtime.mjs';
const {adjustedWindow}=await loadRuntime('lib/adjusted-window.ts');
const {parseOfficialPriceMonth}=await loadRuntime('lib/official-price-history.ts');
const {stockChartView}=await loadRuntime('lib/stock-chart-state.ts');
const {assertReaderHistory}=await loadRuntime('lib/reader-history-validation.ts');
const stored=JSON.parse(readFileSync('tests/fixtures/persisted/adjusted-1303-20261013.json'));
const actions=JSON.parse(readFileSync('tests/fixtures/persisted/corporate-actions-1303.json'));
const official=JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-stock-1303-202610.json.gz')));
assert.match(official.title,/1303/);
const raw=parseOfficialPriceMonth(official,'2026-10','上市');
const candidate={adjusted:stored.rows,revision:actions.revision};
test('real saved 1303 history retains eight exactly matched days from a 265-row published basis',()=>{
 const w=adjustedWindow(raw,candidate,'1303','上市');assert(w);
 assert.equal(w.adjusted.length,8);assert.equal(w.from,'2026-10-01');assert.equal(w.through,'2026-10-13');
 assert.equal(w.publishedFrom,'2025-09-08');assert.equal(w.omittedPrefixCount,257);
 assert.equal(w.revision,actions.revision);assert.equal(w.validation.complete,false);
 for(const a of w.adjusted){const b=raw.find(r=>r.date===a.date);assert.equal(a.volume,b.volume);for(const k of ['open','high','low','close'])assert(Math.abs(a[k]-b[k]*a.adjustmentFactor)<=.001);}
});
test('saved action revision matches exact event list, without asserting new official event coverage',()=>{
 assert.equal(createHash('sha256').update(JSON.stringify(actions.actions)).digest('hex'),actions.revision);
 assert.equal(actions.coverageEnd,'2026-10-13');
 for(const a of actions.actions){assert.equal(a.date,'2026-07-08');assert.equal(a.factor,a.afterPrice/a.beforePrice);}
 assert.equal(candidate.adjusted.at(-1).adjustment_factor,1);
});
test('trimming cannot hide invalid stored shape/revision or visible OHLCV/factor mismatches',()=>{
 for(const patch of [{volume:1},{close:1},{adjustment_factor:.5}]){
  const rows=stored.rows.map((r,i)=>i===stored.rows.length-2?{...r,...patch}:r);
  assert.equal(adjustedWindow(raw,{adjusted:rows},'1303','上市'),null);
 }
 for(const patch of [{corporate_action_revision:'wrong'},{high:0}]){
  const rows=stored.rows.map((r,i)=>i===0?{...r,...patch}:r);
  assert.equal(adjustedWindow(raw,{adjusted:rows},'1303','上市'),null);
 }
 assert.equal(adjustedWindow(raw,{...candidate,revision:'wrong'},'1303','上市'),null);
 assert.equal(adjustedWindow(raw.filter(r=>r.date!=='2026-10-06'),candidate,'1303','上市'),null);
 assert.equal(adjustedWindow(raw.filter(r=>r.date<'2026-10-13'),candidate,'1303','上市'),null);
 assert.equal(adjustedWindow(raw,candidate,'2330','上市'),null);
});
test('saved-data raw/adjusted/raw on day/week/month preserves basis, end date and volume',()=>{
 const source={id:'1303',market:'上市',bars:raw},history={raw,adjusted:stored.rows,adjustmentVersion:actions.revision};
 const window=adjustedWindow(raw,candidate,'1303','上市');
 for(const period of ['day','week','month']){
  const r=stockChartView(source,history,period,'raw'),a=stockChartView(source,history,period,'adjusted');
  assert.equal(r.bars.at(-1).date,'2026-10-22');assert.equal(a.bars.at(-1).date,'2026-10-13');
  assert.equal(a.analysis.priceMode,'adjusted');assert.equal(r.analysis.priceMode,'raw');
  assert.equal(a.bars.reduce((sum,b)=>sum+b.volume,0),window.raw.reduce((sum,b)=>sum+b.volume,0));
  assert.deepEqual(stockChartView(source,history,period,'raw'),r);
 }
});
test('Reader history validates the retained actual period; missing 2330 remains unavailable',()=>{
 const w=adjustedWindow(raw,candidate,'1303','上市');
 assertReaderHistory({symbol:'1303',raw,adjusted:w.adjusted,adjustmentVersion:w.revision,latestDataDate:'2026-10-22',adjustedLatestDataDate:'2026-10-13',adjustmentCompleteness:'partial'},'1303');
 const raw2330=parseOfficialPriceMonth(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-stock-2330-202610.json.gz'))),'2026-10','上市');
 assert.equal(adjustedWindow(raw2330,{adjusted:[]},'2330','上市'),null);
 assert.equal(stockChartView({id:'2330',market:'上市',bars:raw2330},null,'day','adjusted'),null);
});
