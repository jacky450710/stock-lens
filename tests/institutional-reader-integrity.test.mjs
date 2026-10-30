import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {runtime,loadRuntime} from './v2-runtime.mjs';
import {seedInstitutional,seedSnapshot,mutations} from './institutional-readonly-fixture.mjs';
const db=runtime();globalThis.__v2env.STOCK_LENS_MODE='unlocked';
const dir='tests/fixtures/official/t86-periods/',manifest=JSON.parse(readFileSync(dir+'manifest.json')),dates=manifest.latest60ExpectedDates,normalizer=await loadRuntime('lib/institutional-market-history.ts'),store=await loadRuntime('lib/institutional-history-store.ts');
const rowsFor=symbol=>dates.map(date=>normalizer.normalizeTwseDay(date,JSON.parse(gunzipSync(readFileSync(dir+date+'.json.gz')))).rows.find(r=>r.id===symbol));
const rows=rowsFor('2330');
const oldFetch=globalThis.fetch;
test.after(()=>{globalThis.fetch=oldFetch;db.close();});
test('retained real60T86 rows: actual persisted-table Reader preserves dates, sums and exact integer shares without mutation or upstream work',async()=>{
 seedInstitutional(db,'2330','上市',rows,dates);const before=mutations(db);globalThis.fetch=()=>{throw Error('READER_MUST_NOT_FETCH');};const reader=await loadRuntime('lib/institutional-reader.ts',true),data=await reader.attachReadyInstitutional({id:'2330',market:'上市',bars:[],chips:[]});
 assert.equal(data.institutionalHistoryDays,60);assert.equal(data.institutionalCalendarVerified,true);assert.deepEqual(data.institutionalHistory.map(r=>r.date),dates);
 for(const n of [60,20,10,5,3]){const window=data.flowAnalysis.institutionalPeriods.find(w=>w.period===n);assert.equal(window.complete,true);assert.equal(window.total,rows.slice(-n).reduce((s,r)=>s+r.total,0));assert(window.model914.total);}
 assert.equal(mutations(db),before);
});
test('unverified institutional calendar is not certified by price bars',async()=>{
 seedInstitutional(db,'1303','上市',rowsFor('1303'),dates,{calendarVerified:false});const reader=await loadRuntime('lib/institutional-reader.ts',true),data=await reader.attachReadyInstitutional({id:'1303',market:'上市',bars:dates.map(date=>({date,close:100,volume:1000})),chips:[]});assert.equal(data.institutionalHistoryDays,60);assert.equal(data.institutionalCalendarVerified,false);assert(data.flowAnalysis.institutionalPeriods.every(w=>!w.complete&&w.total===null));
});
test('missing real session remains missing after persisted Reader, even if a price bar exists for it',async()=>{
 const missing=dates.at(-2);seedInstitutional(db,'1802','上市',rowsFor('1802').filter(r=>r.date!==missing),dates);const reader=await loadRuntime('lib/institutional-reader.ts',true),data=await reader.attachReadyInstitutional({id:'1802',market:'上市',bars:dates.map(date=>({date,close:100,volume:1000})),chips:[]});for(const n of [60,20,10,5,3]){const window=data.flowAnalysis.institutionalPeriods.find(w=>w.period===n);assert.equal(window.complete,false);assert.equal(window.total,null);assert.deepEqual(window.missingDates,[missing]);assert.equal(window.model914.total,null);}
});
test('complete historical rows cannot be partially replaced; conflicting complete revisions are rejected',()=>{
 const latest=rows.at(-1),merged=store.mergeInstitutionalDays(rows,[{date:latest.date,foreign:999,trust:null,dealer:null}]);assert.equal(merged.length,60);assert.equal(merged.at(-1).foreign,latest.foreign);
 assert.throws(()=>store.mergeInstitutionalDays(rows,[{...latest,foreign:latest.foreign+1,total:latest.total+1}]),/DUPLICATE_DATE_CONFLICT/);
});
test('wrong-market aggregate latest row cannot contaminate a stock Reader',async()=>{
 seedSnapshot(db,'institutional-history:official-v1',{rows:[{id:'2330',market:'上櫃',...rows.at(-1),date:dates.at(-1)}].map(r=>({...r,market:'上櫃'}))},dates.at(-1));const reader=await loadRuntime('lib/institutional-reader.ts',true);await assert.rejects(()=>reader.readInstitutionalStock('2330'),/MARKET_CONFLICT/);
});
