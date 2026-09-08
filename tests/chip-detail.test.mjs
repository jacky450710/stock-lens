import test from 'node:test';import assert from 'node:assert/strict';import {loadTS} from './load-ts.mjs';
const {summarizeChipDetail}=await loadTS('lib/chip-detail.ts');
test('summarizes margin, foreign ownership and lending without inventing missing values',()=>{
 const data=summarizeChipDetail([
  {date:'2026-09-07',MarginPurchaseTodayBalance:1200,MarginPurchaseYesterdayBalance:1000,ShortSaleTodayBalance:120,ShortSaleYesterdayBalance:150,OffsetLoanAndShort:5}
 ],[
  {date:'2026-09-06',ForeignInvestmentShares:100000,ForeignInvestmentSharesRatio:20},
  {date:'2026-09-07',ForeignInvestmentShares:103000,ForeignInvestmentSharesRatio:20.6}
 ],[
  {date:'2026-09-07',volume:100,fee_rate:1},{date:'2026-09-07',volume:300,fee_rate:2}
 ]);
 assert.equal(data.margin.financeChange,200);assert.equal(data.margin.shortChange,-30);assert.equal(data.margin.shortFinanceRatio,10);
 assert.equal(data.foreign.change,3000);assert.equal(data.lending.volume,400);assert.equal(data.lending.averageFee,1.75);
});
test('returns null sections for unavailable sources',()=>{const data=summarizeChipDetail([],[],[]);assert.equal(data.margin,null);assert.equal(data.foreign,null);assert.equal(data.lending,null)});
