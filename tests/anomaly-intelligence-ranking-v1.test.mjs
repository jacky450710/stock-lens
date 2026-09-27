import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAnomalyIntelligenceV1 } from '../lib/anomaly-intelligence-v1.ts';
import { canonicalMarketRecord } from '../lib/canonical-market.ts';
import { buildAnomalyRankingV1 } from '../lib/anomaly-intelligence-ranking-v1.ts';

const date='2026-09-24';
const dailyRows=[
 {id:'1001',name:'甲',tradeDate:date,foreign:70000,trust:20000,dealer:10000,total:100000},
 {id:'1002',name:'乙',tradeDate:date,foreign:50000,trust:10000,dealer:10000,total:70000},
 {id:'1003',name:'丙',tradeDate:date,foreign:40000,trust:10000,dealer:10000,total:60000},
 {id:'1004',name:'丁',tradeDate:date,foreign:1000,trust:0,dealer:0,total:1000},
 {id:'2001',name:'戊',tradeDate:date,foreign:-70000,trust:-20000,dealer:-10000,total:-100000},
 {id:'2002',name:'己',tradeDate:date,foreign:-50000,trust:-10000,dealer:-10000,total:-70000},
 {id:'2003',name:'庚',tradeDate:date,foreign:-40000,trust:-10000,dealer:-10000,total:-60000},
 {id:'6770',name:'舊紀錄保護',tradeDate:'2026-09-18',foreign:999999,trust:0,dealer:0,total:999999},
];
const prices=dailyRows.map(row=>canonicalMarketRecord({symbol:row.id,name:row.name,tradeDate:date,
 close:100,previousClose:99,change:1,turnoverValue:100000000,source:'same-day official'}, {symbol:row.id,tradeDate:date}));
const institutional={tradeDate:date,institutionalDataDate:date,dailyRows,records:[{symbol:'6770',tradeDate:'2026-09-18',anomalyScore:999}]};
const rows=calculateAnomalyIntelligenceV1(institutional,prices,null).map(row=>row.symbol==='1004'
 ? {...row,etfSignals:['ETF 同步加碼']} : row);
const intelligence={institutionalDataDate:date,priceDataDate:date,
 institutionalSource:'institutional-ranking:canonical-daily:v1.dailyRows',etfSource:'Phase 9 canonical ETF resonance',rows};

test('Phase 10B builds directional rankings from Phase 10A signals, with no ETF requirement or stale fallback',()=>{
 const result=buildAnomalyRankingV1(intelligence,prices,date);
 assert.equal(result.status,'READY');
 assert.deepEqual(result.abnormalBuy.map(row=>row.symbol),['1001','1002','1003','1004']);
 assert.deepEqual(result.abnormalSell.map(row=>row.symbol),['2001','2002','2003']);
 assert.equal(result.abnormalBuy[0].close,100);
 assert.equal(result.abnormalBuy[0].changePercent,prices[0].changePercent);
 assert.equal(result.abnormalBuy[0].participationRatio,10);
 assert.deepEqual(result.abnormalBuy[0].etfSignals,[]);
 assert.deepEqual(result.abnormalBuy[3].etfSignals,['ETF 同步加碼']);
 assert.equal(result.abnormalBuy[0].signalStrength.source,'same_day_institutional_participation');
 assert(!result.abnormalBuy.concat(result.abnormalSell).some(row=>row.symbol==='6770'));
});

test('Phase 10B excludes mismatched dates, duplicate prices and absent participation',()=>{
 const mismatch=buildAnomalyRankingV1({...intelligence,priceDataDate:'2026-09-18'},prices,date);
 assert.equal(mismatch.status,'DATE_MISMATCH');
 assert.equal(mismatch.abnormalBuy.length,0);
 const duplicate=buildAnomalyRankingV1(intelligence,[...prices,prices[0]],date);
 assert(!duplicate.abnormalBuy.some(row=>row.symbol==='1001'));
 const missing=buildAnomalyRankingV1({...intelligence,rows:[...rows,{...rows[0],symbol:'3001',participationRatio:null,turnoverValue:null}]},prices,date);
 assert(!missing.abnormalBuy.some(row=>row.symbol==='3001'));
});
