import test from 'node:test';
import assert from 'node:assert/strict';
import archived from '../../../lib/etf-verified-snapshots.json' with { type: 'json' };
import { ETF_SOURCES, compareFullHoldings } from '../lib/etf-holdings.ts';
import { resonanceFromCanonicalResponses } from '../lib/etf-resonance-view.ts';
import { calculateAnomalyIntelligenceV1, rankAnomalyIntelligenceV1 } from '../lib/anomaly-intelligence-v1.ts';
import { canonicalMarketRecord } from '../lib/canonical-market.ts';

const date='2026-09-24';
const etf=()=>resonanceFromCanonicalResponses(Object.entries(archived).map(([id,[previous,current]])=>({
  status:'READY',complete:true,changeStatus:'READY',fund:{id,name:ETF_SOURCES[id].name,issuer:ETF_SOURCES[id].issuer,type:ETF_SOURCES[id].type,source:ETF_SOURCES[id].basic},
  disclosureDate:current.disclosureDate,previousDisclosureDate:previous.disclosureDate,expectedCount:current.expectedCount,previousExpectedCount:previous.expectedCount,
  holdings:current.records,previousHoldings:previous.records,weightChanges:compareFullHoldings(previous,current),
})));
const daily=(rows, day=date)=>({tradeDate:day,institutionalDataDate:day,dailyRows:rows.map(r=>({name:r.id,id:r.id,tradeDate:day,...r}))});
const price=(symbol,close=100,turnoverValue=100000000,day=date)=>canonicalMarketRecord({symbol,name:symbol,tradeDate:day,close,previousClose:close-1,change:1,turnoverValue,source:'TWSE official'}, {symbol,tradeDate:day});
const row=(rows,symbol)=>rows.find(x=>x.symbol===symbol);

test('latest daily shares and same-day canonical price yield transparent buy/sell ratios and nine kinds of institutional signals',()=>{
 const input=daily([
  {id:'1001',foreign:70000,trust:20000,dealer:10000,total:100000},
  {id:'1002',foreign:-60000,trust:-25000,dealer:-15000,total:-100000},
  {id:'1003',foreign:1000,trust:70000,dealer:1000,total:72000},
  {id:'1004',foreign:1000,trust:2000,dealer:70000,total:73000},
 ]);
 const result=calculateAnomalyIntelligenceV1(input,['1001','1002','1003','1004'].map(id=>price(id)),null);
 assert.deepEqual(row(result,'1001').institutionalSignals,['法人異常買超','外資主導','外資＋投信同向買超','三大法人同步買超']);
 assert.deepEqual(row(result,'1002').institutionalSignals,['法人異常賣超','外資主導','外資＋投信同向賣超','三大法人同步賣超']);
 assert(row(result,'1003').institutionalSignals.includes('投信主導'));
 assert(row(result,'1004').institutionalSignals.includes('自營商主導'));
 assert.equal(row(result,'1001').institutionalEstimatedAmount,10000000);
 assert.equal(row(result,'1001').participationRatio,10);
 assert.equal(row(result,'1002').participationRatio,-10);
 assert.match(row(result,'1001').reasons.join(' '),/100000 股 × 收盤價 100 元 ÷ 成交金額 100000000 元 = 10.000%/);
 assert.deepEqual(rankAnomalyIntelligenceV1(result,'buy').map(r=>r.symbol),['1001','1004','1003']);
 assert.deepEqual(rankAnomalyIntelligenceV1(result,'sell').map(r=>r.symbol),['1002']);
});

test('stale institutional snapshot, mismatched dates, missing turnover, duplicates and weak liquidity cannot invent same-day anomaly',()=>{
 const stale=daily([{id:'6770',foreign:900000,trust:900000,dealer:900000,total:2700000}],'2026-09-18');
 const newest=daily([{id:'6770',foreign:1000,trust:2000,dealer:3000,total:6000}]);
 const todayPrice=[price('6770')];
 const withOldRanking={...newest,records:[{symbol:'6770',tradeDate:'2026-09-18',anomalyScore:99,zScore:9,direction:'BUY'}]};
 assert.equal(row(calculateAnomalyIntelligenceV1(withOldRanking,todayPrice,null),'6770').participationRatio,0.6);
 assert(!row(calculateAnomalyIntelligenceV1(withOldRanking,todayPrice,null),'6770').institutionalSignals.includes('法人異常買超'));
 assert.equal(row(calculateAnomalyIntelligenceV1(stale,todayPrice,null),'6770').participationRatio,null);
 assert.deepEqual(row(calculateAnomalyIntelligenceV1(stale,todayPrice,null),'6770').institutionalSignals,[]);
 assert.equal(row(calculateAnomalyIntelligenceV1(newest,[price('6770',100,100000000,'2026-09-23')],null),'6770').participationRatio,null);
 assert.equal(row(calculateAnomalyIntelligenceV1(newest,[],null),'6770').turnoverValue,null);
 assert.deepEqual(row(calculateAnomalyIntelligenceV1(newest,[price('6770'),price('6770')],null),'6770').institutionalSignals,[]);
 assert.deepEqual(row(calculateAnomalyIntelligenceV1(daily([newest.dailyRows[0],newest.dailyRows[0]]),todayPrice,null),'6770').institutionalSignals,[]);
 const illiquid=calculateAnomalyIntelligenceV1(daily([{id:'6770',foreign:10000,trust:1000,dealer:0,total:11000}]),[price('6770',100,10000000)],null);
 assert(!row(illiquid,'6770').institutionalSignals.includes('法人異常買超'));
 assert.equal(row(illiquid,'6770').signalStrength.absoluteParticipationPct,11);
});

test('real issuer-verified holdings preserve 2454/2303/2345 and active/passive without implying money flow',()=>{
 const result=calculateAnomalyIntelligenceV1(null,[],etf());
 for(const [symbol,signal] of [['2454','ETF 同步加碼'],['2303','ETF 同步減碼'],['2345','ETF 多空分歧']]){
  const r=row(result,symbol);
  assert(r.etfSignals.includes(signal));
  assert.equal(r.etfPreviousDate,'2026-09-23');assert.equal(r.etfCurrentDate,'2026-09-24');
  assert.equal(r.participationRatio,null);assert.equal(r.institutionalEstimatedAmount,null);
  assert.match(r.reasons.join(' '),/不是實際資金或買賣金額/);
 }
 assert(row(result,'2454').etfSignals.includes('Active × Passive 同向'));
 assert(row(result,'2308').activePassive.matched);
 assert.equal(row(result,'2345').etfCount,0);
 const incompatible={...etf(),excludedEtfs:[{etfSymbol:'0050',previousDate:'2026-09-20',currentDate:'2026-09-24',reason:'日期不相容'}]};
 assert.equal(row(calculateAnomalyIntelligenceV1(null,[],incompatible),'2454'),undefined);
});
