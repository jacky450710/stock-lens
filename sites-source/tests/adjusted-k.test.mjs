import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';
import {bundle} from './market-product-fixtures.mjs';
const {adjustDailyBars,adjustmentActions,validatedAdjusted,aggregateBars}=await loadTS('lib/timeframes.ts');
const {chartView}=await loadTS('lib/chart-view.ts');
const fixtures=Object.fromEntries(['2330','0050','2409','2317'].map(id=>[id,JSON.parse(readFileSync('tests/fixtures/adjusted-k/'+id+'.json'))]));
const fields=['open','high','low','close'];
const priceRows=(f,factor=()=>1)=>f.bars.map((b,i)=>({stock_id:f.symbol,date:b.date,open:b.open*factor(b,i),max:b.high*factor(b,i),min:b.low*factor(b,i),close:b.close*factor(b,i),Trading_Volume:b.volume,Trading_money:b.turnoverValue}));
for(const id of Object.keys(fixtures))test(id+' captured official: event boundary, latest close, OHLC and raw volume',()=>{
 const f=fixtures[id],original=JSON.stringify(f.bars),actions=adjustmentActions(f.events,f.dataset),adjusted=adjustDailyBars(f.bars,actions);
 for(let i=0;i<adjusted.length;i++){
  const b=adjusted[i],raw=f.bars[i];assert.ok(fields.every(k=>Number.isFinite(b[k])&&b[k]>0));assert.ok(b.high>=Math.max(b.open,b.close));assert.ok(b.low<=Math.min(b.open,b.close));assert.equal(b.volume,raw.volume);
  const expected=actions.filter(a=>raw.date<a.date).reduce((p,a)=>p*a.factor,1);for(const k of fields)assert.equal(b[k],raw[k]*expected);
 }
 for(const k of fields)assert.equal(adjusted.at(-1)[k],f.bars.at(-1)[k]);
 if(actions.length){assert.notEqual(adjusted[0].close,f.bars[0].close);const action=actions[0],previous=adjusted.filter(b=>b.date<action.date).at(-1);assert.ok(Math.abs(previous.close-action.afterPrice)<1e-9,'pre-event close equals official reference, not next traded close');}
 else assert.deepEqual(adjusted.map(b=>fields.map(k=>b[k])),f.bars.map(b=>fields.map(k=>b[k])));
 assert.equal(JSON.stringify(f.bars),original);
});
test('recent captured 2330 dividends preserve latest 2026 close',()=>{
 const f=JSON.parse(readFileSync('tests/fixtures/phase3/2330.json')),b=adjustDailyBars(f.bars,f.actions);assert.notEqual(b[0].close,f.bars[0].close);assert.equal(b.at(-1).close,2410);assert.equal(b.at(-1).adjustmentFactor,1);
});
test('non-unit provider price basis normalizes to latest date',()=>{
 const f=fixtures['0050'],bars=adjustDailyBars(f.bars,adjustmentActions(f.events)),rows=priceRows(f,(_,i)=>bars[i].adjustmentFactor*.73);
 const adjusted=validatedAdjusted(f.bars,rows,f.symbol,priceRows(f));for(let i=0;i<bars.length;i++)for(const k of fields)assert.ok(Math.abs(adjusted[i][k]-bars[i][k])<1e-10);assert.equal(adjusted.at(-1).close,f.bars.at(-1).close);assert.equal(adjusted.at(-1).adjustmentFactor,1);
});
test('source rounding validates then recomputes all OHLC with one exact factor',()=>{
 const f=fixtures['2330'],expected=adjustDailyBars(f.bars,adjustmentActions(f.events)),rows=priceRows(f,(_,i)=>expected[i].adjustmentFactor);rows[0].open+=.01;
 const b=validatedAdjusted(f.bars,rows,f.symbol,priceRows(f));for(const k of fields)assert.equal(b[0][k],f.bars[0][k]*b[0].adjustmentFactor);assert.equal(b[0].volume,f.bars[0].volume);
});
test('ex-rights uses full reference, not cash-only reference_price',()=>{
 assert.equal(adjustmentActions([{date:'2025-06-18',before_price:100,after_price:80,reference_price:96}])[0].factor,.8);
});
test('par-value split/consolidation aliases support ratios above and below one',()=>{
 const f=fixtures['2330'],date=f.bars[3].date;
 for(const after of [25,400]){const a=adjustmentActions([{date,before_close:100,after_ref_close:after}],'TaiwanStockParValueChange'),b=adjustDailyBars(f.bars,a);assert.equal(b[0].adjustmentFactor,after/100);assert.equal(b.at(-1).adjustmentFactor,1)}
});
test('future events ignored; duplicates deduplicated; invalid/conflicting factors rejected',()=>{
 const f=fixtures['0050'],a=adjustmentActions(f.events);assert.deepEqual(adjustDailyBars(f.bars,[...a,...a,{...a[0],date:'2099-01-01'}]),adjustDailyBars(f.bars,a));assert.throws(()=>adjustDailyBars(f.bars,[a[0],{...a[0],factor:.9}]),/CONFLICTING/);assert.throws(()=>adjustDailyBars(f.bars,[{...a[0],factor:NaN}]),/INVALID/);
});
test('multiple events compound only in applicable historical intervals',()=>{
 const f=fixtures['2330'],a=adjustmentActions([{date:f.bars[4].date,before_price:100,after_price:95},{date:f.bars[10].date,before_price:100,after_price:90}]),b=adjustDailyBars(f.bars,a);assert.equal(b[0].adjustmentFactor,.95*.9);assert.equal(b[4].adjustmentFactor,.9);assert.equal(b[10].adjustmentFactor,1);
});
test('invalid, missing, duplicate, foreign-symbol or differently split-adjusted provider rows fail safely',()=>{
 const f=fixtures['0050'],r=priceRows(f);assert.throws(()=>validatedAdjusted(f.bars,r.slice(1),f.symbol));assert.throws(()=>validatedAdjusted(f.bars,[...r,r[0]],f.symbol));assert.throws(()=>validatedAdjusted(f.bars,r,'2330'));assert.throws(()=>validatedAdjusted(f.bars,[{...r[0],open:NaN},...r.slice(1)],f.symbol));assert.throws(()=>validatedAdjusted(f.bars,r,f.symbol,r.map((b,i)=>i?b:{...b,open:b.open/4,max:b.max/4,min:b.min/4,close:b.close/4})),/MISMATCH/);
});
test('raw/adjusted day/week/month caches and aggregation use genuinely separate series',()=>{
 const f=fixtures['0050'],adj=adjustDailyBars(f.bars,adjustmentActions(f.events));for(const tf of ['day','week','month']){
 const raw=chartView(f.bars,f.symbol,tf,'raw'),a=chartView(adj,f.symbol,tf,'adjusted','fixture');assert.notDeepEqual(raw.bars.map(b=>fields.map(k=>b[k])),a.bars.map(b=>fields.map(k=>b[k])));assert.equal(a.analysis.priceMode,'adjusted');assert.equal(a.bars.at(-1).close,f.bars.at(-1).close);assert.equal(a.bars.reduce((p,b)=>p+b.volume,0),f.bars.reduce((p,b)=>p+b.volume,0));assert.equal(raw,chartView(f.bars,f.symbol,tf,'raw'));assert.equal(aggregateBars(adj,tf).at(-1).close,f.bars.at(-1).close);
 }
});
async function apiFixture(f,failDataset=null){
 globalThis.productEnv={};globalThis.productWrites=0;globalThis.productDB=new Map([['stock:'+f.symbol,{data:{id:f.symbol,bars:f.bars,market:'上市',source:'TWSE STOCK_DAY',fetchedAt:'official-fixture'},updatedAt:Date.now()}]]);
 const calls=[],original=globalThis.fetch;globalThis.fetch=async url=>{
 const dataset=new URL(url).searchParams.get('dataset');calls.push(dataset||String(url));if(dataset==='TaiwanStockPrice')return Response.json({status:200,data:priceRows(f)});
 if(dataset==='TaiwanStockPriceAdj'||dataset===failDataset||!dataset)return Response.json({error:'source unavailable'},{status:503});
 return Response.json({status:200,data:dataset===f.dataset?f.events:[]});
 };
 const route=await bundle('app/api/stock/route.ts');return {route,calls,restore(){globalThis.fetch=original}};
}
test('actual history API falls back to complete actions and persists separate versioned series',async()=>{
 const f=fixtures['2409'],x=await apiFixture(f),log=console.error;console.error=()=>{};
 try{const r=await x.route.GET(new Request('http://test/api/stock?history=1&id=2409')),j=await r.json();assert.equal(r.status,200);assert.equal(j.adjustmentStatus,'VALIDATED');assert.equal(j.adjustmentBasis,'latest-trading-day');assert.notEqual(j.raw[0].close,j.adjusted[0].close);assert.equal(j.adjusted.at(-1).close,f.bars.at(-1).close);assert.equal(j.adjustmentActions[0].factor,15.87/14.7);assert.equal(x.calls.filter(s=>String(s).startsWith('TaiwanStock')).length,6);const prior=x.calls.length;const hit=await(await x.route.GET(new Request('http://test/api/stock?history=1&id=2409'))).json();assert.equal(hit.cacheStatus,'snapshot');assert.equal(x.calls.length,prior);assert.deepEqual(globalThis.productDB.get('stock:2409').data.bars,f.bars)}finally{x.restore();console.error=log}
});
test('failed action family never returns partial restoration as VALIDATED',async()=>{
 const f=fixtures['0050'],x=await apiFixture(f,'TaiwanStockCapitalReductionReferencePrice'),log=console.error;console.error=()=>{};
 try{const j=await(await x.route.GET(new Request('http://test/api/stock?history=1&id=0050'))).json();assert.equal(j.adjusted,null);assert.notEqual(j.adjustmentStatus,'VALIDATED');assert.equal(j.raw.at(-1).close,f.bars.at(-1).close)}finally{x.restore();console.error=log}
});
const {yahooAdjustmentRows}=await loadTS('lib/timeframes.ts');
function yahooSplitFixture(){
 const f=fixtures['0050'],eventDate=f.events[0].date,ts=d=>Date.parse(d+'T01:00:00Z')/1000;
 const splitQuotes=f.bars.map(b=>{const k=b.date<eventDate?.25:1;return Object.fromEntries(fields.map(p=>[p,b[p]*k]))});
 return {timestamp:f.bars.map(b=>ts(b.date)),events:{splits:{event:{date:ts(eventDate),numerator:4,denominator:1}}},indicators:{quote:[Object.fromEntries(fields.map(k=>[k,splitQuotes.map(b=>b[k])]))],adjclose:[{adjclose:splitQuotes.map(b=>b.close*.97)}]}};
}
test('Yahoo split-adjusted quotes are reversed with explicit ratios, while adjclose includes cash basis',()=>{
 const f=fixtures['0050'],r=yahooSplitFixture(),p=yahooAdjustmentRows(r,'0050');for(let i=0;i<f.bars.length;i++){assert.equal(p.providerRaw[i].close,f.bars[i].close);assert.equal(p.quotes[i].close,r.indicators.quote[0].close[i])}
 const a=validatedAdjusted(f.bars,p.rows,'0050',p.providerRaw);assert.ok(Math.abs(a[0].adjustmentFactor-.25)<1e-12);assert.equal(a.at(-1).close,f.bars.at(-1).close);assert.equal(a[0].volume,f.bars[0].volume);
});
test('Yahoo explicit reverse split works and missing/zero split denominator is rejected',()=>{
 const r=yahooSplitFixture();r.events.splits.event.numerator=1;r.events.splits.event.denominator=4;const p=yahooAdjustmentRows(r,'0050');assert.equal(p.providerRaw[0].close,p.quotes[0].close*.25);r.events.splits.event.denominator=0;assert.throws(()=>yahooAdjustmentRows(r,'0050'),/INVALID_SPLIT_RATIO/);
});
test('actual history API restores Yahoo raw basis instead of applying a split twice',async()=>{
 const f=fixtures['0050'],r=yahooSplitFixture();r.meta={symbol:'0050.TW'};
 const quoted=f.bars.map((b,i)=>({...b,open:r.indicators.quote[0].open[i],high:r.indicators.quote[0].high[i],low:r.indicators.quote[0].low[i],close:r.indicators.quote[0].close[i],source:'Yahoo Finance'}));
 globalThis.productEnv={};globalThis.productWrites=0;globalThis.productDB=new Map([['stock:0050',{data:{bars:quoted,market:'上市',source:'Yahoo Finance',fetchedAt:'fixture-yahoo'},updatedAt:Date.now()}]]);
 const original=globalThis.fetch,log=console.error;console.error=()=>{};globalThis.fetch=async url=>String(url).includes('query1.finance.yahoo.com')?Response.json({chart:{result:[r]}}):Response.json({error:'unavailable'},{status:503});
 try{const route=await bundle('app/api/stock/route.ts'),j=await(await route.GET(new Request('http://test/api/stock?history=1&id=0050'))).json();assert.equal(j.adjustmentStatus,'VALIDATED');assert.equal(j.raw[0].close,f.bars[0].close);assert.ok(Math.abs(j.adjusted[0].close-f.bars[0].close*.25)<1e-9);assert.equal(j.adjusted.at(-1).close,f.bars.at(-1).close);assert.equal(j.raw[0].volume,f.bars[0].volume)}finally{globalThis.fetch=original;console.error=log}
});
