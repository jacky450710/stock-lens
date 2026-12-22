import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';

const {loadMaCrossScreen}=await loadTS('lib/ma-cross-screen-client.ts');
const {smartStockFacts}=await loadTS('lib/smart-stock-screen.ts');
const date='2026-12-21',prior='2026-12-18',generationId='verified';
const entry=(symbol,three,four)=>({symbol,market:'TWSE',date,
 maCross:{date,previousDate:prior,close:110,samples:four===undefined?59:61,three,four}});
const makePage=(cursor,records)=>({kind:'ma-cross',asOf:date,generationId,totalShards:18,
 cursor,nextCursor:cursor<12?cursor+6:null,records,failed:[]});

test('batch fallback is generation-pinned and can cover stocks lacking all previous MA fields',async()=>{
 const paths=[];
 const pages=new Map([
  [0,makePage(0,[entry('2330',true)])],
  [6,makePage(6,[entry('2308',false,true)])],
  [12,makePage(12,[entry('2317',false,false)])],
 ]);
 const read=async input=>{
  const url=new URL(input,'https://example.test'),cursor=Number(url.searchParams.get('cursor'));
  paths.push(cursor);
  assert.equal(url.pathname,'/api/today-dashboard');
  assert.equal(url.searchParams.get('screen'),'ma-cross');
  if(cursor)assert.equal(url.searchParams.get('generation'),generationId);
  assert.equal(url.searchParams.has('symbol'),false);
  return Response.json(pages.get(cursor));
 };
 const result=await loadMaCrossScreen(new AbortController().signal,false,read);
 assert.deepEqual(paths,[0,6,12]);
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

test('does not combine shards from different releases',async()=>{
 await assert.rejects(()=>loadMaCrossScreen(new AbortController().signal,false,async input=>{
  const offset=Number(new URL(input,'https://example.test').searchParams.get('cursor'));
  return Response.json({...makePage(offset,[]),generationId:offset?'different':generationId});
 }),/R2_DAILY_CROSS_PAGE_INVALID/);
});
