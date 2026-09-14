import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';
const {selectAnomalyRanking:select}=await loadTS('lib/anomaly-ranking.ts');
const audit=JSON.parse(readFileSync('reports/phase5-numeric-audit.json'));
const key=r=>`${r.symbol}:${r.institution}:${r.tradeDate}`;
for(const id of ['4104','2308','2330','2344','6488'])test(`saved real Phase 5 ${id}: no mixed institution/date or BUY/SELL overlap`,()=>{
 const s=audit.stocks.find(s=>s.symbol===id);assert.ok(s);
 for(const institution of ['total','trust']){
  const buy=select(s,institution,'buy'),sell=select(s,institution,'sell');
  assert.equal(buy.filter(b=>sell.some(s=>key(s)===key(b))).length,0);
  for(const r of buy)assert.ok(r.netBuySell>0&&r.zScore>=1.5);
  for(const r of sell)assert.ok(r.netBuySell<0&&r.zScore<=-1.5);
 }
});
test('4104 September 10 aggregate +339489 cannot be SELL',()=>{
 const s=audit.stocks.find(s=>s.case==='4104-2026-09-10');assert.ok(s);
 assert.equal(select(s,'total','buy')[0].netBuySell,339489);
 assert.equal(select(s,'total','sell').length,0);
});
// Synthetic records below are test-only selector fixtures, never UI data.
const base={symbol:'A',tradeDate:'2026-09-10',institution:'total',status:'VALID',direction:'BUY',netBuySell:10,zScore:2,anomalyScore:80};
test('both categories and directions sort by score, not shares; stale date and null score excluded',()=>{
 for(const institution of ['total','trust'])for(const side of ['buy','sell']){
  const sign=side==='buy'?1:-1;
  const records=[{...base,institution,direction:side.toUpperCase(),netBuySell:sign*9000,zScore:sign*2},{...base,symbol:'B',institution,direction:side.toUpperCase(),netBuySell:sign*10,zScore:sign*2,anomalyScore:91}];
  const s={tradeDate:base.tradeDate,records:[...records,{...records[0],symbol:'NULL',anomalyScore:null},{...records[0],symbol:'OLD',tradeDate:'2026-09-09'}]};
  assert.deepEqual(select(s,institution,side).map(r=>r.symbol),['B','A']);
  assert.equal(select(s,institution,side==='buy'?'sell':'buy').length,0);
 }
});
test('conflicting canonical duplicate fails closed; identical duplicate counted once',()=>{
 const s={tradeDate:base.tradeDate,records:[base,{...base}]};assert.equal(select(s,'total','buy').length,1);
 s.records.push({...base,direction:'SELL',netBuySell:-10,zScore:-2});
 assert.equal(select(s,'total','buy').length+select(s,'total','sell').length,0);
});
