import test from 'node:test';
import assert from 'node:assert/strict';
import {matchingRankingDates} from '../lib/anomaly-ranking-cache-guard.ts';

const date='2026-09-24';
const row={symbol:'3293',direction:'buy',priceDataDate:date,institutionalDataDate:date};
const saved={status:'READY',dataDate:date,priceDataDate:date,
  buyCount:759,sellCount:1031,abnormalBuy:[row],abnormalSell:[],trustBuy:[],trustSell:[]};

test('a verified same-date ranking is reusable without recalculating 1,843 signals',()=>{
 assert.equal(matchingRankingDates(saved,date,date),true);
 assert.equal(matchingRankingDates(saved,'2026-09-25',date),false);
 assert.equal(matchingRankingDates(saved,date,'2026-09-25'),false);
});

test('incomplete or stale ranking cannot masquerade as a current cohort',()=>{
 assert.equal(matchingRankingDates({...saved,status:'DATE_MISMATCH'},date,date),false);
 assert.equal(matchingRankingDates({...saved,buyCount:0},date,date),false);
 assert.equal(matchingRankingDates({...saved,trustBuy:null},date,date),false);
 assert.equal(matchingRankingDates({...saved,abnormalBuy:[{...row,institutionalDataDate:'2026-09-18'}]},date,date),false);
 assert.equal(matchingRankingDates(saved,null,date),false);
});
