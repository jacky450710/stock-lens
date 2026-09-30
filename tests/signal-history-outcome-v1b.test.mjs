import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';

const {calculateEventOutcomes}=await loadTS('lib/signal-history-outcome-v1b.ts');
const event=(date,symbol,direction='buy',close=100)=>({signalDate:date,priceDataDate:date,
 institutionalDataDate:date,symbol,direction,close,capturedAt:'2026-09-29T10:00:00Z',
 signalStrength:1,institutionalSignals:[],etfSignals:[],reasons:[]});
const weekdays=(date,count)=>{
 const d=new Date(date+'T00:00:00Z'),days=[];
 while(days.length<count){d.setUTCDate(d.getUTCDate()+1);if(d.getUTCDay()!==0&&d.getUTCDay()!==6)
  days.push(d.toISOString().slice(0,10))}return days;
};
test('production 2026-09-29 cohort remains 1837 pending without future close',()=>{
 const events=[...Array.from({length:854},(_,i)=>event('2026-09-29',String(1000+i))),
  ...Array.from({length:983},(_,i)=>event('2026-09-29',String(4000+i),'sell'))];
 const original=JSON.stringify(events),out=calculateEventOutcomes(events,[]);
 assert.equal(out.length,1837);assert.equal(new Set(out.map(x=>`${x.signalDate}:${x.symbol}:${x.direction}`)).size,1837);
 for(const row of out)for(const n of [5,10,20])assert.deepEqual(row[`outcome${n}D`],{
  status:'PENDING',outcomeDate:null,outcomeClose:null,return:null,favorableReturn:null});
 assert.equal(JSON.stringify(events),original);
});
test('5/10/20 actual trading sessions mature once, preserve SELL raw return',()=>{
 const date='2026-08-03',signals=[event(date,'3293'),event(date,'4771','sell')],original=JSON.stringify(signals);
 const dates=weekdays(date,20),days=dates.map((d,i)=>({dataDate:d,sourceKey:'canonical',closes:{'3293':101+i,'4771':99-i}}));
 const first=calculateEventOutcomes(signals,days.slice(0,4));assert.equal(first[0].outcome5D.status,'PENDING');
 const five=calculateEventOutcomes(signals,days.slice(0,5));assert.ok(Math.abs(five[0].outcome5D.return-5)<1e-10);
 assert.ok(Math.abs(five[1].outcome5D.return+5)<1e-10);assert.ok(Math.abs(five[1].outcome5D.favorableReturn-5)<1e-10);
 assert.equal(five[0].outcome10D.status,'PENDING');
 const ten=calculateEventOutcomes(signals,days.slice(0,10));assert.ok(Math.abs(ten[0].outcome10D.return-10)<1e-10);
 assert.equal(ten[0].outcome20D.status,'PENDING');
 const twenty=calculateEventOutcomes(signals,days);assert.ok(Math.abs(twenty[0].outcome20D.return-20)<1e-10);
 const previous={version:'signal-history-outcome-v1b',signalDate:date,events:twenty};
 assert.deepEqual(calculateEventOutcomes(signals,days,previous),twenty);
 assert.equal(JSON.stringify(signals),original);
});
// Isolated verified snapshots: Aug 5 is a weekday holiday; Aug 8/9 are closed.
const verifiedDates=['2026-08-04','2026-08-06','2026-08-07','2026-08-10','2026-08-11','2026-08-12'];
const verifiedDays=()=>verifiedDates.map((dataDate,i)=>({dataDate,sourceKey:'canonical',closes:{'3293':101+i}}));
test('weekday holiday and weekend are excluded by verified snapshot sequence',()=>{
 const result=calculateEventOutcomes([event('2026-08-03','3293')],verifiedDays());
 assert.equal(result[0].outcome5D.status,'MATURED');
 assert.equal(result[0].outcome5D.outcomeDate,'2026-08-11');
 assert.equal(result[0].outcome5D.outcomeClose,105);
});
test('target missing price never rolls forward, then canonical correction matures exact target',()=>{
 const signals=[event('2026-08-03','3293')],days=verifiedDays();days[4].closes={};
 const first=calculateEventOutcomes(signals,days);
 assert.deepEqual(first[0].outcome5D,{status:'TARGET_PRICE_MISSING',outcomeDate:'2026-08-11',
  outcomeClose:null,return:null,favorableReturn:null});
 const previous={signalDate:'2026-08-03',events:first};
 assert.deepEqual(calculateEventOutcomes(signals,days,previous),first);
 days[4].closes={'3293':105};
 const corrected=calculateEventOutcomes(signals,days,previous);
 assert.equal(corrected[0].outcome5D.outcomeDate,'2026-08-11');
 assert.equal(corrected[0].outcome5D.outcomeClose,105);
 assert.equal(corrected[0].outcome5D.status,'MATURED');
});
test('duplicate event and future price cannot fabricate maturity',()=>{
 const e=[event('2026-08-03','3293')];
 assert.throws(()=>calculateEventOutcomes([...e,...e],[]),/INVALID_SIGNAL_LEDGER/);
 assert.throws(()=>calculateEventOutcomes(e,[{dataDate:'2099-01-01',closes:{'3293':100}}]),/FUTURE_PRICE_DAY/);
});
