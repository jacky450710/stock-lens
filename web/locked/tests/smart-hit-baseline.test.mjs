import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {smartConditions,smartStockFacts,technicalScreenMetrics}=await loadTS('lib/smart-stock-screen.ts');

test('synthetic full coverage and reproducible combination counts',()=>{
 let seed=20261212;
 const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
 const calendar=[];
 for(let t=Date.UTC(2026,11,10);calendar.length<61;t-=86400000){
  const d=new Date(t);
  if(d.getUTCDay()%6)calendar.unshift(d.toISOString().slice(0,10));
 }
 const date=calendar.at(-1),quotes=[],stocks=[],metrics={},weekly={};
 for(let i=0;i<1956;i++){
  const symbol=String(1000+i),market=i<1100?'TWSE':'TPEx';
  weekly[symbol]=[(i%5-2)/10,(i%7-3)/10];
  let price=100;
  const bars=calendar.map(date=>{
   const open=price;
   price*=.95+.1*random();
   return {date,open,close:price,high:Math.max(open,price)+1,low:Math.min(open,price)-1,volume:Math.floor(1e6+random()*5e6)};
  });
  const bar=bars.at(-1);
  quotes.push({...bar,symbol,market,shares:bar.volume,previousClose:bar.open,pct:100*(price/bar.open-1)});
  const net=()=>Math.round((random()-.5)*1e6);
  stocks.push({symbol,market,days:calendar.slice(1).map(date=>{
   const foreign=net(),trust=net(),dealer=net();
   return {date,foreign,trust,dealer,total:foreign+trust+dealer};
  })});
  const changes={gross:net()/1e5,net:net()/1e5,operating:net()/1e5};
  metrics[market+':'+symbol]={...technicalScreenMetrics(symbol,market,bars),
   valuationDate:date,pe:5+random()*30,pb:.5+random()*3,yield:random()*8,
   revenueMonth:'2026-11',yoy:random()*120-50,revenueGrowing:random()<.25,revenueHigh12:random()<.1,
   burgerDate:date,burger:random()<.1,financial:{period:8106,comparison:'qoq',changes,threeRatesUp:Object.values(changes).every(n=>n>0)},
   cashFlow:{cashFountain:random()<.2,history:[]}};
 }
 const facts=smartStockFacts({quotes,calendarByMarket:{TWSE:calendar,TPEx:calendar}},stocks,metrics,
  smartConditions.map(([id])=>id),{date,close:100,ma5:99,ma10:101,ma20:102,changePercent:1},undefined,{date:'2026-12-11',previousDate:'2026-12-04',records:weekly});
 assert.equal(facts.length,1956);
 assert.deepEqual([...new Set(facts.flatMap(f=>f.unknown))],[]);
 const counts={};
 for(const combo of ['ma5 ma10 ma20','foreignBuy trustBuy','ma5 ma20 volume','burger foreignBuy','threeRatesUp yoy','relativeStrength volume','cashFountain pe','ma5 ma10 ma20 foreignBuy trustBuy volume','maCross20','maCross60','tdccDistribution maCross20','tdccDistribution']){
  counts[combo]=facts.filter(f=>combo.split(' ').every(c=>f.truth[c])).length;
 }
 console.log('Synthetic counts',counts);
 assert.deepEqual(counts,{
  'ma5 ma10 ma20': 620,
  'foreignBuy trustBuy': 31,
  'ma5 ma20 volume': 150,
  'burger foreignBuy': 25,
  'threeRatesUp yoy': 104,
  'relativeStrength volume': 184,
  'cashFountain pe': 123,
  'ma5 ma10 ma20 foreignBuy trustBuy volume': 1,
  maCross20: 187,
  maCross60: 124,
  'tdccDistribution maCross20': 33,
  tdccDistribution: 336
});
});
