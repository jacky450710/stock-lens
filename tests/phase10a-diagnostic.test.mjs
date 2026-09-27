import test from 'node:test';
import assert from 'node:assert/strict';
import {phase10aDiagnostic,phase10aSignalDiagnostic} from '../lib/phase10a-diagnostic.ts';
import {calculateAnomalyIntelligenceV1} from '../lib/anomaly-intelligence-v1.ts';
import {canonicalMarketRecord} from '../lib/canonical-market.ts';

test('diagnostic projects only fixed symbols, counts and dates without leaking the full snapshot',()=>{
 const data={tradeDate:'2026-09-24',dailyRows:[
  {id:'2308',tradeDate:'2026-09-24',foreign:1,trust:2,dealer:3,total:6,name:'private-to-projection'},
  {id:'2330',tradeDate:'2026-09-24',foreign:-4,trust:5,dealer:6,total:7},
  {id:'9999',tradeDate:'2026-09-24',foreign:9,trust:9,dealer:9,total:27},
 ],records:[{symbol:'9999'}]};
 const result=phase10aDiagnostic({dataDate:'2026-09-24',data});
 assert.equal(result.dailyRowsLength,3);
 assert.equal(result.uniqueSymbols,3);
 assert.equal(result.recordsLength,1);
 assert.deepEqual(result.lookups.map(row=>row.found),[true,true,false,false,false]);
 assert.deepEqual(result.lookups[0],{symbol:'2308',found:true,foreignNet:1,trustNet:2,dealerNet:3,totalNet:6,institutionalDataDate:'2026-09-24'});
 assert(!JSON.stringify(result).includes('9999'));
 assert(!JSON.stringify(result).includes('private-to-projection'));
});

test('diagnostic refuses a mismatched snapshot date',()=>{
 assert.throws(()=>phase10aDiagnostic({dataDate:'2026-09-24',data:{tradeDate:'2026-09-18',dailyRows:[],records:[]}}),/PHASE10A_INVALID_SNAPSHOT/);
});

test('signal diagnostic selects strongest real computed sides, preserves zero-free ratios and guards dates',()=>{
 const date='2026-09-24';
 const dailyRows=[
  {id:'1001',name:'買方',tradeDate:date,foreign:70000,trust:20000,dealer:10000,total:100000},
  {id:'1002',name:'賣方',tradeDate:date,foreign:-60000,trust:-25000,dealer:-15000,total:-100000},
  {id:'6770',name:'保護',tradeDate:date,foreign:10,trust:20,dealer:30,total:60},
 ];
 const prices=dailyRows.map(row=>canonicalMarketRecord({symbol:row.id,name:row.name,tradeDate:date,close:100,previousClose:99,change:1,turnoverValue:100000000,source:'same-day official'}, {symbol:row.id,tradeDate:date}));
 const rows=calculateAnomalyIntelligenceV1({tradeDate:date,institutionalDataDate:date,dailyRows:dailyRows},prices,null);
 const result=phase10aSignalDiagnostic({institutionalDataDate:date,priceDataDate:date,etfSource:'Phase 9 canonical ETF resonance',rows},prices);
 assert.equal(result.realAbnormalBuy.symbol,'1001');
 assert.equal(result.realAbnormalSell.symbol,'1002');
 assert.equal(result.realAbnormalBuy.participationRatio,10);
 assert.equal(result.realAbnormalSell.participationRatio,-10);
 assert.deepEqual(result.realAbnormalBuy.etfSignals,[]);
 assert(Object.values(result.validation).every(x=>x==='PASS'));
 const stale=phase10aSignalDiagnostic({institutionalDataDate:date,priceDataDate:date,etfSource:'UNVERIFIED',rows:[...rows.filter(x=>x.symbol!=='6770'),{...rows.find(x=>x.symbol==='6770'),institutionalDataDate:'2026-09-18',institutionalSignals:['法人異常買超']}]},prices);
 assert.equal(stale.validation.stale6770Guard,'FAIL');
 assert.equal(stale.validation.dateGuard,'FAIL');
});
