import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';

const {stockBullBear,summarizeBullBear,BULL_BEAR_CHECKS}=await loadTS('lib/stock-bull-bear.ts');
const {publishedMinuteRows}=await loadTS('lib/intraday-candles.ts');
const symbol='3037',market='上市';
const dates=Array.from({length:140},(_,i)=>new Date(Date.UTC(2026,4,i+1)))
 .filter(d=>d.getUTCDay()>0&&d.getUTCDay()<6).slice(-61).map(d=>d.toISOString().slice(0,10));
const date=dates.at(-1);
const bars=dates.map((date,i)=>({date,open:i===60?104:99,close:i===60?117:100,low:98,high:i===60?118:101,
 volume:i===60?1500:1000,volumeBasis:'official'}));
const days=dates.slice(-5).map(date=>({symbol,market,date,unit:'shares',foreign:1700,trust:-300}));
const institution={generationId:'generation',calendarDates:dates.slice(-60),calendarVerified:true,days};
const margin={tradeDate:date,marginChange:10};
const revenue=Array.from({length:13},(_,i)=>({month:new Date(Date.UTC(2025,6+i,1)).toISOString().slice(0,7),revenue:100+i,yoy:null}));
const tdcc=[
 {date:dates.at(-6),totalHolders:2000,gt:[[17,7],[12,6],[10,5],[8,4]],lte:[[30,40]]},
 {date,totalHolders:1950,gt:[[18,8],[13,6],[11,5],[9,4]],lte:[[29,38]]},
];
const minutes=publishedMinuteRows([['12:45',100],['13:15',102]].map(([time,close])=>({
 symbol,startTime:date+'T'+time+':00+08:00',source:'nas-r2',open:close,high:close,low:close,close,volume:1000,
})),symbol,market);
const fixture={symbol,market,date,bars,historyVerified:true,institution,margin,marginGeneration:'generation',
 marginChanges:{date,shortChange:-20},changePercent:17,tdcc,revenue,intraday:[minutes]};
const hitMap=result=>new Map(result.conditions.map(row=>[row.id,row]));

test('verified chips, 61 R2 bars, same-day minutes and loaded revenue cover all defined checks',()=>{
 const result=stockBullBear(fixture),list=hitMap(result);
 assert.deepEqual(result.coverage,BULL_BEAR_CHECKS);
 for(const key of ['foreign-day','foreign-5','foreign-run','tdcc-gt1000','tdcc-gt400','tdcc-lte50','tdcc-holders',
  'short-change','ma5','ma10','ma20','ma60','bias5','bias20','change','change5','open-gap','price-streak','volume','tail',
  'revenue-yoy','revenue-streak','revenue-high'])assert.equal(list.get(key)?.side,'bull',key);
 for(const key of ['trust-day','trust-5','trust-run','margin-change'])assert.equal(list.get(key)?.side,'bear',key);
 assert.match(list.get('foreign-run').detail,/5 個交易日/);
 assert.match(list.get('tdcc-lte50').detail,/-1 個百分點/);
 assert.match(list.get('tail').detail,/13:00 至 13:30/);
 assert.equal(list.get('foreign-day').detail,'+1.7 張');
});

test('flags a true crossing and omits stale, charged, absent, gapped and incomparable observations',()=>{
 const gapped=stockBullBear({...fixture,bars:bars.map((row,i)=>i===59?{...row,volumeBasis:'yahoo'}:row),
  institution:{...institution,days:[days[0],...days.slice(-2)]},changePercent:3,
  marginGeneration:'old',marginChanges:{date:dates.at(-2),shortChange:-3},tdcc:tdcc.slice(-1),
  revenue:revenue.filter((_,i)=>i!==11),intraday:[{...minutes,symbol:'2330'}],
 });
 const list=hitMap(gapped);
 assert.match(list.get('foreign-run').detail,/2 個交易日/);
 for(const key of ['foreign-5','trust-5','volume','change','margin-change','short-change','tdcc-gt1000','tail','revenue-streak','revenue-high'])
  assert(!list.has(key),key);
 assert(!hitMap(stockBullBear({...fixture,bars:bars.slice(1)})).has('ma60'));
 const extended=bars.map((row,i)=>i===59?{...row,close:117,high:118}:row);
 for(const key of ['ma5','ma10','ma20','ma60'])assert(!hitMap(stockBullBear({...fixture,bars:extended})).has(key));
 assert.deepEqual(stockBullBear({symbol,market,date,bars:[],historyVerified:false}),
  {conditions:[],coverage:{chips:0,price:0,fundamentals:0}});
});

test('lower prices, expanding shorts and closing-hour decline land on the right side',()=>{
 const falling=bars.map((row,i)=>i===60?{...row,open:96,close:83,low:82,high:98,volume:600}:{...row,open:101});
 const minuteBear=publishedMinuteRows([['12:45',100],['13:15',97]].map(([time,close])=>({
  symbol,startTime:date+'T'+time+':00+08:00',source:'nas-r2',open:close,high:close,low:close,close,volume:1000,
 })),symbol,market);
 const list=hitMap(stockBullBear({...fixture,bars:falling,changePercent:-17,intraday:[minuteBear],
  margin:{tradeDate:date,marginChange:-80},marginChanges:{date,shortChange:20}}));
 for(const key of ['ma60','bias20','volume','change','change5','price-streak','open-gap','short-change','tail'])assert.equal(list.get(key)?.side,'bear',key);
 assert.equal(list.get('margin-change')?.side,'bull');
});

test('advantage bar uses only triggered conditions and remains neutral for a tie or no evidence',()=>{
 const items=stockBullBear(fixture).conditions;
 assert.equal(items.length,27);
 const mixed=summarizeBullBear(items);
 assert.deepEqual([mixed.bull,mixed.bear,mixed.advantage],[23,4,'bull']);
 assert.equal(mixed.bullShare+mixed.bearShare,100);
 assert.deepEqual(summarizeBullBear([{side:'bull'},{side:'bear'}]),
  {bull:1,bear:1,advantage:'even',bullShare:50,bearShare:50});
 assert.deepEqual(summarizeBullBear([]),{bull:0,bear:0,advantage:'even',bullShare:0,bearShare:0});
});
