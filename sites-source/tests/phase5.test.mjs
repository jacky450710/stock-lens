import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {institutionalAnomaly,investorAnomaly,anomalyCandidates,canonicalInstitutionalDays}=await loadTS('lib/institutional-anomaly.ts');
const {institutionalShares,canonicalFromStock}=await loadTS('lib/institutional-canonical.ts');
const days=Array.from({length:21},(_,i)=>({date:`2026-08-${String(i+1).padStart(2,'0')}`,foreign:i===20?1000:i*10,trust:i===20?-900:-i*7,dealer:i*3,volume:1000000,turnoverValue:100000000}));
test('20 preceding observations, population sigma, signed participation and normalized score',()=>{
 const r=investorAnomaly(days,'foreign'),mean=95,sd=Math.sqrt(3325);
 assert.equal(r.historyCount,20);assert.equal(r.historicalMean,mean);assert.ok(Math.abs(r.zScore-(1000-mean)/sd)<1e-10);assert.equal(r.participationRate,.1);
 assert.equal(r.sameDirectionDays,5);assert.ok(r.score>=0&&r.score<=100);
 const c=r.components;assert.ok(Math.abs(r.score-(c.zScore*.35+c.participation*.25+c.continuity*.2+c.acceleration*.1+c.liquidity*.1)*r.liquidityConfirmation/100)<1e-9);
});
test('missing history and zero variance never fabricate sigma or score',()=>{
 assert.equal(investorAnomaly(days.slice(1),'foreign').status,'INSUFFICIENT_HISTORY');
 const r=investorAnomaly(days.map((d,i)=>({...d,foreign:i===20?900:1})),'foreign');assert.equal(r.status,'ZERO_VARIANCE');assert.equal(r.zScore,null);assert.equal(r.score,null);
 assert.equal(investorAnomaly(days.map(d=>({...d,turnoverValue:null})),'foreign').score,null);
});
test('same institution cannot enter both sides; total uses aggregate, not maximum score',()=>{
 for(const net of [-100000,-1,0,1,100000]){const a=institutionalAnomaly(days.map((d,i)=>({...d,foreign:i===20?net:d.foreign})));for(const key of ['foreign','trust','dealer','total'])assert.ok(!(anomalyCandidates(a,'buy',key).length&&anomalyCandidates(a,'sell',key).length));assert.equal(a.total.net,a.foreign.net+a.trust.net+a.dealer.net);assert.equal(a.institutionalAnomalyScore,a.total.score)}
});
test('lots conversion and missing values',()=>{assert.equal(institutionalShares(300,'lots'),300000);assert.equal(institutionalShares(null,'shares'),null);assert.equal(institutionalShares('','shares'),null)});
test('conflicting duplicate is null and cannot count as two history observations',()=>{const r=canonicalInstitutionalDays([...days,{...days[20],foreign:-1000}]);assert.equal(r.length,21);assert.equal(r[20].foreign,null)});
test('low liquidity discounts identical statistical shock; signed acceleration',()=>{
 const a=investorAnomaly(days,'foreign'),b=investorAnomaly(days.map(d=>({...d,volume:1000,turnoverValue:1000})),'foreign');assert.ok(b.score<a.score);assert.ok(a.acceleration>0);assert.ok(investorAnomaly(days,'trust').acceleration<0);
});
test('newer quote does not contaminate older institutional day and missing chip is null',()=>{
 const c=canonicalFromStock({id:'2330',bars:[{date:'2026-08-21',volume:1000,turnoverValue:20000},{date:'2026-08-22',volume:999999,turnoverValue:999999}],chips:[{stock_id:'2330',date:'2026-08-21',name:'Investment_Trust',buy:50,sell:10}]});assert.equal(c.institutionalDataDate,'2026-08-21');assert.equal(c.days[0].volume,1000);assert.equal(c.days[0].foreign,null);assert.equal(c.days[0].trust,40);
});
test('FinMind Foreign_Dealer_Self and official Foreign_Dealer are aliases, never missing-as-zero',()=>{
 const base={id:'4104',bars:[{date:'2026-09-10',volume:1000,turnoverValue:20000}],chips:[{date:'2026-09-10',name:'Foreign_Investor',buy:100,sell:20},{date:'2026-09-10',name:'Foreign_Dealer_Self',buy:5,sell:2}]};assert.equal(canonicalFromStock(base).days[0].foreign,83);
 assert.equal(canonicalFromStock({...base,chips:base.chips.map(c=>({...c,name:c.name==='Foreign_Dealer_Self'?'Foreign_Dealer':c.name}))}).days[0].foreign,83);
});
