import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './load-ts.mjs';
const i=await loadTS('lib/intraday-candles.ts'),e=await loadTS('lib/cdp-resonance.ts');
const asOf=new Date('2026-10-15T07:00:00Z');
function minutes(date='2026-10-14') {return Array.from({length:54},(_,n)=>({startTime:new Date(Date.parse(date+'T09:00:00+08:00')+n*300000).toISOString(),symbol:'2330',source:'EXPLICIT SYNTHETIC TEST',open:100,high:101,low:99,close:100,volume:1000}));}
function snapshot(){const rows=[];for(let n=0;n<28;n++){const d=new Date(Date.parse('2026-09-14')+n*86400000);if(![0,6].includes(d.getUTCDay()))rows.push(...minutes(d.toISOString().slice(0,10)));}const bars=i.aggregateIntraday60(rows,'2330',5,asOf);return {symbol:'2330',market:'上市',source:rows[0].source,timezone:'Asia/Taipei',intervalMinutes:5,bars,fetchedAt:asOf.toISOString(),dataDate:bars.at(-1).tradeDate,validation:{valid:true,complete:true}};}

test('Taipei 09:00 buckets, short 13:00–13:30 close, after-hours/weekends omitted, no gap filling',()=>{
 const rows=minutes(),bars=i.aggregateIntraday60([...rows,...minutes('2026-10-11'),{...rows[0],startTime:'2026-10-14T13:30:00+08:00'}],'2330',5,asOf);
 assert.equal(bars.length,5);assert.equal(bars[0].startTime,'2026-10-14T01:00:00.000Z');assert.equal(bars[4].endTime,'2026-10-14T05:30:00.000Z');assert.equal(bars[4].volume,6000);
 const partial=i.aggregateIntraday60([rows[0],rows[2]],'2330',5,asOf);assert.equal(partial.length,1);assert.equal(partial[0].inputCount,2);assert.equal(partial[0].volume,2000);assert.equal(partial[0].completeness,'partial');
 const live=i.aggregateIntraday60(rows.slice(0,2),'2330',5,new Date('2026-10-14T09:07:00+08:00'));assert.equal(live[0].provisional,true);
});
test('duplicate instant in different timezone formats, milliseconds and invalid OHLCV rejected; reverse input sorted',()=>{
 const rows=minutes();
 assert.throws(()=>i.aggregateIntraday60([rows[0],{...rows[0],startTime:'2026-10-14T09:00:00+08:00'}],'2330',5,asOf),/DUPLICATE/);
 assert.throws(()=>i.aggregateIntraday60([{...rows[0],startTime:'2026-10-14T01:00:00.001Z'}],'2330',5,asOf),/ALIGNMENT/);
 for(const change of [{volume:-1},{high:90},{low:110},{close:NaN},{symbol:'6488'}])assert.throws(()=>i.aggregateIntraday60([{...rows[0],...change}],'2330',5,asOf));
 assert.deepEqual(i.aggregateIntraday60([...rows].reverse(),'2330',5,asOf),i.aggregateIntraday60(rows,'2330',5,asOf));
});

test('actual sixty-minute chart renderer emits candles/MA60 for valid data and readable empty state otherwise',async()=>{
 const s=snapshot();i.assertIntradayPublication(s,undefined,asOf);
 const dates=[...new Set(s.bars.map(b=>b.tradeDate))];
 const reference={symbol:'2330',sourceTradeDate:dates.at(-2),applicableTradeDate:s.dataDate,ohlc:{high:101,low:99,close:100},levels:{AL:98,NL:99,CDP:100,NH:101,AH:102},calculationVersion:'existing-cdp-hl2c-v1'};
 const model=e.buildCdpResonance(reference,s,asOf);assert.ok(model.bars.length>=60);assert.ok(model.availableMa.includes('MA60'));
 mkdirSync('work',{recursive:true});const file=resolve('work/intraday-display-renderer.mjs');
 await build({entryPoints:['components/stock/resonance-chart.tsx'],bundle:true,format:'esm',platform:'node',outfile:file,external:['react','react-dom'],logLevel:'silent'});
 const Chart=(await import(pathToFileURL(file))).default;
 const html=renderToStaticMarkup(React.createElement(Chart,{model,zone:null,onPick:()=>{},currentPrice:100}));
 assert.match(html,/<svg/);assert.match(html,/candle-up/);assert.match(html,/MA60/);assert.match(html,/60 分/);
 const empty=renderToStaticMarkup(React.createElement(Chart,{model:{...model,bars:[]},zone:null,onPick:()=>{},currentPrice:100}));
 assert.match(empty,/沒有可驗證/);assert.doesNotMatch(empty,/<svg/);
});

test('daily/weekly/monthly raw and adjusted chart paths remain independent of intraday mapping',async()=>{
 const {stockChartView}=await loadTS('lib/stock-chart-state.ts');
 const raw=[{date:'2026-09-07',open:10,high:12,low:9,close:11,volume:100},{date:'2026-09-08',open:11,high:13,low:10,close:12,volume:200},{date:'2026-09-14',open:12,high:15,low:11,close:14,volume:300},{date:'2026-10-01',open:14,high:16,low:13,close:15,volume:400}];
 const adjusted=raw.map(b=>({...b,open:b.open*.8,high:b.high*.8,low:b.low*.8,close:b.close*.8}));
 for(const tf of ['day','week','month']) {
  const a=stockChartView({id:'2330'}, {raw,adjusted,adjustmentVersion:'TEST ONLY'},tf,'raw');
  const b=stockChartView({id:'2330'}, {raw,adjusted,adjustmentVersion:'TEST ONLY'},tf,'adjusted');
  assert.equal(a.bars.length,b.bars.length);assert.equal(a.bars.at(-1).close,15);assert.equal(b.bars.at(-1).close,12);
  assert.equal(a.bars.at(-1).volume,b.bars.at(-1).volume);
 }
});
