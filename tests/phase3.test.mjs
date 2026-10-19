import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {loadTS} from './load-ts.mjs';
const {chartView}=await loadTS('lib/chart-view.ts');const {aggregateBars,validatedAdjusted}=await loadTS('lib/timeframes.ts');
for(const symbol of ['2308','2330','2344','6488']){
 const fixture=JSON.parse(readFileSync(`tests/fixtures/phase3/${symbol}.json`)),raw=fixture.bars;
 test(symbol+' real captured canonical series: day/week/month indicators, deductions, plan and return-to-day',()=>{
  const original=JSON.stringify(raw),daily=chartView(raw,symbol,'day','raw');
  for(const tf of ['day','week','month']){const view=chartView(raw,symbol,tf,'raw'),b=view.bars,a=view.analysis,n=b.length-1;
   assert.equal(a.priceDate,raw.at(-1).date);assert.equal(b.at(-1).date,a.priceDate);assert.equal(a.tradePlan.priceDate,a.priceDate);assert.ok(a.tradePlan.cacheKey.includes(`:${tf}:raw:`));
   assert.equal(a.kd.length,b.length);assert.equal(a.hist.length,b.length);assert.equal(a.indicatorInputDate,b.at(-1).date);
   for(const p of [5,10,20,60]){const expected=b.length>=p?b.slice(-p).reduce((sum,x)=>sum+x.close,0)/p:null;assert.equal(a['m'+p][n],expected);const d=a.deductions.rows.find(x=>x.period===p);assert.equal(d.drop,b.length>=p?b[b.length-p].close:null)}
   assert.equal(b.reduce((s,x)=>s+x.volume,0),raw.reduce((s,x)=>s+x.volume,0));
  }
  assert.equal(chartView(raw,symbol,'day','raw'),daily);assert.equal(JSON.stringify(raw),original);
 });
}
test('holiday week and calendar month totals, sorting and null turnover',()=>{
 const b=[{date:'2025-12-31',open:20,high:23,low:19,close:22,volume:10,turnoverValue:200},{date:'2026-01-02',open:22,high:25,low:21,close:24,volume:20,turnoverValue:400}];
 assert.deepEqual(aggregateBars(b.slice().reverse(),'week')[0],{date:'2026-01-02',open:20,high:25,low:19,close:24,volume:30,turnoverValue:600});assert.equal(aggregateBars(b,'month').length,2);assert.equal(aggregateBars([b[0],{...b[1],turnoverValue:null}],'week')[0].turnoverValue,null);
});
test('adjusted gate rejects missing days, foreign symbols and inconsistent OHLC scaling',()=>{
 const raw=[{date:'2025-01-02',open:100,high:110,low:90,close:105,volume:10},{date:'2025-01-03',open:50,high:55,low:45,close:52.5,volume:20}];
 const rows=raw.map((b,i)=>({stock_id:'TEST',date:b.date,open:b.open*(i?1:.5),max:b.high*(i?1:.5),min:b.low*(i?1:.5),close:b.close*(i?1:.5)}));
 const adjusted=validatedAdjusted(raw,rows,'TEST');assert.equal(adjusted[0].adjustmentFactor,.5);assert.deepEqual(adjusted[0].rawOHLC,{open:100,high:110,low:90,close:105});
 assert.equal(aggregateBars(adjusted,'week')[0].high,55);assert.equal(aggregateBars(adjusted,'month')[0].open,50);
 assert.throws(()=>validatedAdjusted(raw,[],'TEST'));assert.throws(()=>validatedAdjusted(raw,rows,'OTHER'));assert.throws(()=>validatedAdjusted(raw,[{...rows[0],open:51},rows[1]],'TEST'));
});
test('six mode calculations do not mutate bars or retain another mode result',()=>{
 const raw=JSON.parse(readFileSync('tests/fixtures/phase3/2308.json')).bars;
 // Explicit synthetic split fixture for algorithm verification only; never production data.
 const rows=raw.map((b,i)=>{const factor=i<100?.5:1;return {stock_id:'2308',date:b.date,open:b.open*factor,max:b.high*factor,min:b.low*factor,close:b.close*factor}}),adj=validatedAdjusted(raw,rows,'2308');
 const before=chartView(raw,'2308','day','raw');for(const pm of ['raw','adjusted'])for(const tf of ['day','week','month']){const v=chartView(pm==='raw'?raw:adj,'2308',tf,pm,'test');assert.equal(v.analysis.timeframe,tf);assert.equal(v.analysis.priceMode,pm)}assert.equal(chartView(raw,'2308','day','raw'),before);
});
