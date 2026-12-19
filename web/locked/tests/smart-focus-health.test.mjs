import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {focusPresets,stockHealth}=await loadTS('lib/focus-health.ts');
const {smartStockFacts}=await loadTS('lib/smart-stock-screen.ts');
const calendar=['2026-11-26','2026-11-27','2026-11-30'],date=calendar.at(-1);
const quote={date,market:'TPEx',symbol:'1234',close:110,pct:2};
const stock={...quote,days:calendar.map(date=>({date,foreign:1300,trust:600,total:1900,dealer:0}))};
const snapshot={quotes:[quote],calendar,calendarByMarket:{TPEx:calendar},date};
const daily={...quote,ma5:106,ma10:104,ma20:100,availablePriceDays:20,volumeRatio5:1.6,volumeDays5:5};
const revenue={revenueMonth:'2026-10',yoy:21};
const benchmark={date,close:90,ma5:95,ma10:100,ma20:110,changePercent:-1};
const metrics={...daily,...revenue,valuationDate:date,pe:14,pb:1.45,yield:4.1,cashFlow:{cashFountain:true},burger:true,burgerDate:date};
const boundaries=[{volumeRatio5:1.5},{ma20:110},{pe:15},{burger:false},{yield:4}];
assert.equal(focusPresets.length,5);
focusPresets.forEach(({name,conditions},i)=>test(name+' uses the smart screener intersection',()=>{
 const check=(changes)=>smartStockFacts(snapshot,[stock],{'TPEx:1234':{...metrics,...changes}},conditions,benchmark)[0].matches;
 assert.equal(check({}),true);
 assert.equal(check(boundaries[i]),false);
}));
const tones=(...args)=>stockHealth(...args).map(light=>light.tone);
test('three complete sessions, closing on both averages and positive YoY',()=>{
 const lights=stockHealth(quote,stock,calendar,{...daily,ma5:110,ma20:110},revenue);
 assert.deepEqual(lights.map(l=>l.tone),['green','green','green']);
 assert.match(lights[0].reason,/5\.7 張/);
});
test('neutral and warning states use aggregate shares and full windows',()=>{
 const flows=trust=>({...stock,days:stock.days.map(day=>({...day,trust}))});
 assert.deepEqual(tones(quote,flows(-1300),calendar,{...daily,ma5:111},{...revenue,yoy:0}),['yellow','yellow','yellow']);
 assert.deepEqual(tones(quote,flows(-1301),calendar,{...daily,ma5:115,ma20:120},{...revenue,yoy:-5}),['red','red','red']);
});
test('missing session, stale averages, incomplete history and null YoY cannot signal',()=>{
 const missing=['unknown','unknown','unknown'];
 assert.deepEqual(tones(),missing);
 for(const patch of [{date:calendar[1]},{ma20Days:19},{ma5:NaN}]){
  assert.deepEqual(tones(quote,{...stock,days:[stock.days[0],stock.days[0],stock.days[2]]},calendar,
   {...daily,...patch},{...revenue,yoy:null}),missing);
 }
});
