import test from 'node:test';import assert from 'node:assert/strict';import {loadTS} from './load-ts.mjs';
const {sharedStockInstitutional}=await loadTS('lib/shared-stock-institutional.ts'),{integratedObservation}=await loadTS('lib/integrated-observation.ts');
const dates=Array.from({length:30},(_,i)=>new Date(Date.UTC(2026,9,i+1)).toISOString().slice(0,10)),days=dates.map((date,i)=>({date,foreign:(i%2?1:-1)*1000,trust:2000,dealer:-500,total:(i%2?1:-1)*1000+1500})),snapshot={generationId:'same-cache',calendar:dates,quotes:[{symbol:'2330',market:'TWSE',name:'台積電',date:dates.at(-1),close:100,shares:100000,pct:1}]};
test('decision reads the exact cached stock shares immediately with no K lines and no falsely complete calendar',()=>{const result=sharedStockInstitutional({id:'2330',market:'上市',bars:[]},'2330',snapshot,[{symbol:'2330',market:'TWSE',days}]);assert.equal(result.resolvedInstitutionalData.validation.valid,true);assert.equal(result.resolvedInstitutionalData.validation.complete,false);const observation=integratedObservation(result);for(const p of observation.periods){assert.equal(p.availableDays,p.period);assert.equal(p.investors[1].net,2000*p.period);assert.equal(p.ratios[1].buyDayRatio,1);assert.equal(p.complete,false);}assert.equal(observation.institutionalDate,dates.at(-1));});
test('switching stock never leaks old stock history and missing days remain explicit',()=>{const own=days.slice(-8),next=sharedStockInstitutional({id:'2330',bars:[]},'3324',{...snapshot,quotes:[{...snapshot.quotes[0],symbol:'3324',market:'TPEx'}]},[{symbol:'3324',market:'TPEx',days:own}]),m=integratedObservation(next);assert.equal(next.id,'3324');assert.equal(next.market,'上櫃');assert.equal(m.periods.find(p=>p.period===10).availableDays,8);assert.equal(m.periods.find(p=>p.period===10).complete,false);assert.equal(m.periods.find(p=>p.period===5).investors[1].net,10000);});

test('same-date cached R2 reference reaches the header before shards, without crossing date, market, or price',()=>{
 const q={...snapshot.quotes[0],close:550,previousClose:598,previousTradeDate:'2026-10-29',change:-48,pct:-48/598*100};
 const own={...snapshot,quotes:[q]},input={id:'2330',market:'上市',daily:{date:q.date,close:550,source:'original'},bars:[]};
 const a=sharedStockInstitutional(input,'2330',own,[]);
 assert.equal(a.daily.previousClose,598);
 assert.equal(a.daily.previousTradeDate,'2026-10-29');
 assert.equal(a.daily.change,-48);
 assert.equal(a.daily.source,'original');
 for(const patch of [{date:'2026-11-16'},{close:560}]){
  const other={...input,daily:{...input.daily,...patch}};
  assert.equal(sharedStockInstitutional(other,'2330',own,[]).daily.previousClose,undefined);
 }
 assert.equal(sharedStockInstitutional({...input,market:'上櫃'},'2330',own,[]).daily.previousClose,undefined);
 assert.equal(sharedStockInstitutional(input,'2330',{...own,quotes:[{...q,previousTradeDate:undefined}]},[]).daily.previousClose,undefined);
});
