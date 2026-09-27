import test from 'node:test';
import assert from 'node:assert/strict';
import {phase10aDiagnostic} from '../lib/phase10a-diagnostic.ts';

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
