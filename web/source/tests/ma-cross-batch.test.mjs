import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';

const {loadMaCrossScreen}=await loadTS('lib/ma-cross-screen-client.ts');
const {smartStockFacts}=await loadTS('lib/smart-stock-screen.ts');
const date='2026-12-21',prior='2026-12-18',generationId='verified';
const entry=(symbol,three,four)=>({symbol,market:'TWSE',date,
 maCross:{date,previousDate:prior,close:110,samples:four===undefined?59:61,three,four}});
const report={kind:'ma-cross-market',asOf:date,generationId,totalShards:3,
 sources:['one','two','three'],records:[entry('2330',true),entry('2308',false,true),entry('2317',false,false)]};

test('one market request covers stocks without previous MA fields',async()=>{
 const paths=[];
 const result=await loadMaCrossScreen(new AbortController().signal,false,async input=>{
  paths.push(input);
  return Response.json(report);
 });
 assert.deepEqual(paths,['/api/today-dashboard?screen=ma-cross-market']);
 const stocks=Object.values(result.records).map(row=>({symbol:row.symbol,market:'TWSE',days:[]}));
 const quotes=stocks.map(row=>({...row,close:110,date}));
 const facts=smartStockFacts({quotes,calendar:[prior,date]},stocks,result.records,['maCross20','maCross60']);
 assert.deepEqual(facts.map(row=>[row.truth.maCross20,row.truth.maCross60]),[
  [true,undefined],[false,true],[false,false],
 ]);
 const stale=smartStockFacts({quotes:quotes.map(q=>({...q,date:'2026-12-22'})),calendar:[date,'2026-12-22']},
  stocks,result.records,['maCross20','maCross60']);
 assert(stale.every(row=>row.unknown.length===2));
});

test('unavailable or incomplete market data is rejected instead of returning a partial result',async()=>{
 const signal=new AbortController().signal;
 await assert.rejects(()=>loadMaCrossScreen(signal,false,async()=>Response.json({...report,sources:['one']})),
  /R2_DAILY_CROSS_MARKET_INVALID/);
 await assert.rejects(()=>loadMaCrossScreen(signal,true,async input=>{
  assert.equal(input,'/api/today-dashboard?screen=ma-cross-market&refresh=1');
  return Response.json({errorCode:'R2_DAILY_CROSS_SHARD_UNAVAILABLE'},{status:503});
 }),/R2_DAILY_CROSS_SHARD_UNAVAILABLE/);
});
