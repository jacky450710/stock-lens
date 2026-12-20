import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';

const {stockBullBear}=await loadTS('lib/stock-bull-bear.ts');
const symbol='3037',market='上市';
const dates=Array.from({length:140},(_,i)=>new Date(Date.UTC(2026,4,i+1)))
 .filter(d=>d.getUTCDay()>0&&d.getUTCDay()<6).slice(-60).map(d=>d.toISOString().slice(0,10));
const date=dates.at(-1);
const bars=dates.map((date,i)=>({date,open:90+i,close:91+i,low:89+i,high:92+i,volume:i===59?2000:1000,volumeBasis:'official'}));
const days=dates.slice(-5).map(date=>({symbol,market,date,unit:'shares',foreign:1700,trust:300,dealer:-200,total:1800}));
const institution={generationId:'generation',calendarDates:dates,calendarVerified:true,days};
const margin={tradeDate:date,marginBalance:100,marginChange:10,estMaintenance:150};
const fixture={symbol,market,date,bars,historyVerified:true,institution,margin,marginGeneration:'generation',changePercent:3.01};

test('verified current rows contribute daily, five-day, streak, financing and complete technical conditions',()=>{
 const list=new Map(stockBullBear(fixture).map(item=>[item.id,item]));
 for(const key of ['foreign-day','foreign-5','foreign-run','trust-run','joint','ma5','ma10','ma20','ma60','bias','change','volume','week-run']){
  assert.equal(list.get(key)?.side,'bull',key);
 }
 for(const key of ['dealer-day','dealer-5','margin-change','maintenance'])assert.equal(list.get(key)?.side,'bear',key);
 assert.match(list.get('foreign-run').detail,/5 個已核對/);
 assert.equal(list.get('dealer-day').detail,'-0.2 張');
 assert.equal(list.get('month-run')?.side,'bull');
});

test('gaps, mixed volume sources, stale data and exact thresholds do not manufacture hits',()=>{
 const list=new Map(stockBullBear({...fixture,
  bars:bars.map((row,i)=>i===47?{...row,volumeBasis:'yahoo'}:row),
  institution:{...institution,days:[days[0],...days.slice(-2)]},changePercent:3,
  margin:{...margin,estMaintenance:166,marginChange:undefined},
 }).map(item=>[item.id,item]));
 assert.match(list.get('foreign-run').detail,/2 個已核對/);
 for(const key of ['foreign-5','volume','change','maintenance','margin-change'])assert(!list.has(key),key);
 assert.deepEqual(stockBullBear({...fixture,date:'2026-12-01',changePercent:null}),[]);
 assert.deepEqual(stockBullBear({symbol,market,date,bars:[],historyVerified:false}),[]);
});

test('verified falling prices, comparable lower volume and declining leverage reflect the correct sides',()=>{
 const falling=bars.map((bar,i)=>({...bar,open:160-i,close:159-i,low:158-i,high:161-i,volume:i===59?500:1000}));
 const list=new Map(stockBullBear({...fixture,bars:falling,changePercent:-3.01,
  margin:{...margin,marginChange:-80,estMaintenance:185},
  institution:{...institution,days:days.map(row=>({...row,foreign:-1000,trust:-300,dealer:100,total:-1200}))},
 }).map(item=>[item.id,item]));
 for(const key of ['ma60','bias','volume','change','joint','week-run'])assert.equal(list.get(key)?.side,'bear',key);
 for(const key of ['margin-change','maintenance'])assert.equal(list.get(key)?.side,'bull',key);
});
