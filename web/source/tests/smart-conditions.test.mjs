import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';
const {smartStockFacts,smartConditions,mergeScreenMetric,technicalScreenMetrics}=await loadTS('lib/smart-stock-screen.ts');
const {parseTdccScreenSummary,TDCC_SCREEN_PENDING}=await loadTS('lib/tdcc-screen-summary.ts');
const {applyTwseCorrections}=await loadTS('lib/nas-analytics-client.ts');
const {screenFacts}=await loadTS('lib/institutional-screener.ts');
const {parseOfficialForeign}=await loadTS('lib/today-market-summary.ts');
const calendar=[1,2,3,4,7,8,9,10].map(n=>'2026-12-'+String(n).padStart(2,'0'));
const date=calendar.at(-1),prior=calendar.at(-2);
const benchmark={date,close:100,ma5:105,ma10:106,ma20:107,changePercent:1};
const id={symbol:'2330',market:'TWSE'};
const quote={...id,date,close:110,open:100,shares:1000,pct:10,previousClose:100};
const snap={calendar,quotes:[quote],calendarByMarket:{TWSE:calendar}};
const day=(date,foreign=40,trust=20,dealer=0)=>({date,foreign,trust,dealer,total:foreign+trust+dealer});
const rows=calendar.map(d=>day(d));
const flow=(foreign,trust,n=3)=>({days:rows.map((r,i)=>i<rows.length-n?r:day(r.date,foreign,trust))});
const cross={date,previousDate:prior,close:110,samples:61,three:true,four:true};
const tdcc={date:'2026-12-11',previousDate:'2026-12-04',records:{'2330':[.1,-.1]}};
const metric={...id,date,availablePriceDays:60,maCross:cross,ma5:109,ma10:108,ma20:107,volumeRatio5:1.6,volumeDays5:5,
 high20:109,kdK:38,kdD:37,kdPrevK:36,kdPrevD:36,dif:1,dem:.5,osc:.5,previousOsc:0,rsi6:61,rsi12:60,
 burger:true,burgerDate:date,valuationDate:date,pe:14.99,pb:1.49,yield:4.01,revenueMonth:'2026-11',yoy:51,
 revenueGrowing:true,revenueHigh12:true,financial:{period:8106,comparison:'qoq',changes:{gross:1,net:1,operating:1},threeRatesUp:true},
 cashFlow:{cashFountain:true,history:[]}};
function evaluate(c,{days=rows,q={},m={},index=benchmark,weekly=tdcc}={}){
 const record={...metric,...m};
 return smartStockFacts({...snap,quotes:[{...quote,...q}]},[{...id,days}],{'TWSE:2330':record},[c],index,undefined,weekly)[0];
}
const M=m=>({m}),Q=q=>({q});
const cases={
 foreignBuy:[flow(1,1),flow(0,1)],foreignSell:[flow(-1,1),flow(0,1)],
 trustBuy:[flow(1,1),flow(1,0)],trustSell:[flow(1,-1),flow(1,0)],
 totalBuy:[flow(2,-1),flow(1,-1)],totalSell:[flow(1,-2),flow(1,-1)],
 together:[flow(1,1),flow(0,1)],trustTurn:[{days:[day(prior,1,0),day(date,1,1)]},flow(1,1)],
 unusual:[flow(91,0,1),flow(90,0,1)],participation:[flow(101,0,1),flow(100,0,1)],
 tdccDistribution:[{},{weekly:{...tdcc,records:{'2330':[0,-.1]}}}],
 maCross20:[{},M({maCross:{...cross,three:false}})],maCross60:[{},M({maCross:{...cross,four:false}})],
 ma5:[{},M({ma5:110})],ma10:[{},M({ma10:110})],ma20:[{},M({ma20:110})],
 aligned:[{},M({ma10:109})],tangled:[{},M({ma5:103,ma10:102,ma20:100})],
 volume:[{},M({volumeRatio5:1.5})],bigRed:[Q({close:103.01}),Q({close:103})],
 red:[{},Q({close:100})],strong:[Q({pct:4.01}),Q({pct:4})],limit:[{},Q({close:109.5,pct:9.5})],
 high20:[{},M({high20:110})],kdCross:[{},M({kdK:37})],kdLow:[{},M({kdK:40})],
 kdHigh:[M({kdK:85,kdD:83,kdHigh3:true}),M({kdHigh3:false})],
 macdTurn:[{},M({osc:0})],macdBull:[{},M({dem:0})],rsiBull:[{},M({rsi6:60,rsi12:59})],
 burger:[{},M({burger:false})],yoy:[M({yoy:20.01}),M({yoy:20})],yoy50:[{},M({yoy:50})],
 growing:[{},M({revenueGrowing:false})],revenueHigh:[{},M({revenueHigh12:false})],
 pe:[{},M({pe:15})],pb:[{},M({pb:1.5})],yield:[{},M({yield:4})],
 threeRatesUp:[{},M({financial:{...metric.financial,threeRatesUp:false}})],
 relativeStrength:[M({ma5:110}),M({ma5:111})],
 cashFountain:[{},M({cashFlow:{...metric.cashFlow,cashFountain:false}})]
};
test('case registry covers all 41 IDs exactly once',()=>{
 assert.equal(smartConditions.length,41);
 assert.deepEqual(Object.keys(cases).sort(),smartConditions.map(([id])=>id).sort());
});
for(const [c,label,group] of smartConditions)test(c+' · '+label,()=>{
 const [yes,no]=cases[c];
 assert.equal(evaluate(c,yes).truth[c],true);
 assert.equal(evaluate(c,no).truth[c],false);
 const empty=smartStockFacts(null,[{...id,days:[]}],{},[c])[0];
 assert.equal(empty.matches,false);
 assert.deepEqual(empty.unknown,[c]);
 if(group==='技術'||c==='relativeStrength'||c==='burger'){
  const stale={...yes,m:{...yes.m,date:prior,burgerDate:prior,r2Technical:true},index:{...benchmark,date:prior}};
  assert.deepEqual(evaluate(c,stale).unknown,[c]);
  assert.equal(evaluate(c,{...yes,q:{date:undefined}}).matches,false);
 }
});
test('only full volume windows contribute and a merge cannot promote a short ratio',()=>{
 for(const c of ['volume','bigRed']){
  assert.equal(evaluate(c,M({volumeRatio5:8,volumeDays5:4,volumeRatio20:1,volumeDays20:20})).truth[c],false);
  assert.equal(evaluate(c,M({volumeRatio5:1,volumeRatio20:8,volumeDays20:19})).truth[c],false);
  assert.equal(evaluate(c,M({volumeDays5:4,volumeRatio20:8,volumeDays20:19})).truth[c],undefined);
  const full=mergeScreenMetric(metric,{...id,date,volumeDays5:4,volumeRatio5:9});
  assert.equal(full.volumeRatio5,1.6);
 }
});
test('each exchange has its own calendar and missing sessions break streaks',()=>{
 const days=rows.filter(r=>r.date!==prior),snapshot={...snap,calendarByMarket:{TWSE:calendar,TPEx:days.map(d=>d.date)}};
 const stocks=['TWSE','TPEx'].map(market=>({...id,market,days}));
 const facts=smartStockFacts(snapshot,stocks,{},['trustBuy','foreignBuy','totalBuy']);
 assert.deepEqual(facts.map(f=>f.matches),[false,true]);
 assert.deepEqual(facts.map(f=>f.foreignStreak),[1,7]);
 assert.deepEqual(screenFacts(snapshot,stocks).map(f=>f.foreignStreak),[1,7]);
});
test('T86 updates only the same date and market, preserves margin and recomputes both rankings',()=>{
 const stocks=['TWSE','TPEx'].map(market=>({...id,market,days:rows,marginEstimate:{estMaintenance:175}}));
 const corrected={...id,...day(date,-25,-15),source:'TWSE T86',market:'上市',unit:'shares',fetchedAt:date+'T12:00:00Z'};
 const apply=row=>applyTwseCorrections(stocks,new Map([[id.symbol,row]]),date);
 for(const bad of [{date:prior},{total:1},{symbol:'2317'},{unit:'lots'}])assert.equal(apply({...corrected,...bad}),stocks);
 const next=apply(corrected);
 assert.equal(next[1],stocks[1]);
 assert.equal(next[0].marginEstimate,stocks[0].marginEstimate);
 assert.equal(screenFacts(snap,next)[0].foreign,-25);
 assert.equal(smartStockFacts(snap,next,{},['foreignBuy'])[0].matches,false);
});
test('BFI82U uses included total or adds dealer once, never both',()=>{
 const report={stat:'OK',date:date.replaceAll('-',''),fields:['單位名稱','買進金額','賣出金額','買賣差額'],
  data:[['外資及陸資(不含外資自營商)',10,4,6],['外資自營商',4,3,1]]};
 assert.equal(parseOfficialForeign(report,date).amount,7);
 report.data.push(['外資及陸資(含外資自營商)合計',14,7,7]);
 assert.equal(parseOfficialForeign(report,date).amount,7);
});
test('valuation and burger cannot resolve with previous dates, revenue requires a period',()=>{
 for(const c of ['pe','pb','yield'])assert.deepEqual(evaluate(c,M({valuationDate:prior})).unknown,[c]);
 assert.deepEqual(evaluate('burger',M({burgerDate:prior})).unknown,['burger']);
 assert.deepEqual(evaluate('growing',M({revenueMonth:null})).unknown,['growing']);
});
test('undated data cannot borrow a newer quote date or a price count as volume coverage',()=>{
 const merged=mergeScreenMetric({...metric,date:undefined},{...id,date,close:110});
 assert.equal(merged.ma5,undefined);
 assert.equal(mergeScreenMetric({...id,date,close:110},{...metric,date:undefined}).osc,undefined);
 assert.deepEqual(evaluate('volume',M({volumeDays5:undefined})).unknown,['volume']);
});


function bars(closes) {
 const dates=[];
 for(let index=0;dates.length<closes.length;index++){
  const day=new Date(Date.UTC(2026,11,10-index));
  if(day.getUTCDay()>0&&day.getUTCDay()<6)dates.unshift(day.toISOString().slice(0,10));
 }
 return closes.map((close,i)=>({date:dates[i],close}));
}
const fromBars=(values)=>technicalScreenMetrics(id.symbol,id.market,bars(values));

test('newly above MA5/10/20 requires two complete dated windows and a strict current crossover',()=>{
 for(const [history,want] of [
  [[...Array(20).fill(100),110],true],
  [[...Array(19).fill(100),105,110],false],
  [[...Array(21).fill(100)],false],
  [[...Array(19).fill(100),110],undefined]
 ]){
  const row=fromBars(history),q={close:history.at(-1)};
  assert.equal(evaluate('maCross20',{q,m:row}).truth.maCross20,want);
 }
 const stale=fromBars([...Array(20).fill(100),110]);
 assert.equal(evaluate('maCross20',{m:stale,q:{close:111}}).truth.maCross20,undefined);
 assert.equal(evaluate('maCross20',{m:{...stale,maCross:{...stale.maCross,previousDate:'2026-12-08'}}}).truth.maCross20,undefined);
 assert.equal(fromBars([...Array(18).fill(1.1),1,1.2,1.1]).maCross.three,false);
});

test('MA60 can be the sole newly crossed line and requires bar 61',()=>{
 const values=[...Array(40).fill(130),...Array(19).fill(70),80,140];
 const full=fromBars(values),short=fromBars(values.slice(1));
 assert.equal(evaluate('maCross60',{q:{close:140},m:full}).truth.maCross60,true);
 assert.equal(evaluate('maCross20',{q:{close:140},m:full}).truth.maCross20,false);
 assert.equal(evaluate('maCross60',{q:{close:140},m:short}).truth.maCross60,undefined);
 assert.equal(fromBars([...values.slice(0,-2),140,141]).maCross.four,false);
 const retained=mergeScreenMetric(full,short);
 assert.equal(retained.maCross.samples,61);
 assert.equal(mergeScreenMetric(full,{...short,date:'2026-12-11',maCross:undefined}).maCross,undefined);
 const missing=bars(values).slice(0,-1);
 const appended=technicalScreenMetrics(id.symbol,id.market,missing,{date,close:140});
 assert.equal(appended.maCross,undefined);
});

test('weekly distribution uses only an adjacent pair, requires opposite strict deltas, and leaves other conditions operational',()=>{
 const payload={schemaVersion:1,...tdcc,thresholdLots:{gt:1000,lte:400}};
 assert.deepEqual(parseTdccScreenSummary(payload),tdcc);
 for(const broken of [null,{...payload,previousDate:null},{...payload,previousDate:'2026-11-27'},
  {...payload,records:{}},{...payload,thresholdLots:{gt:800,lte:400}}]){
  assert.equal(parseTdccScreenSummary(broken),null);
 }
 assert.match(TDCC_SCREEN_PENDING,/需至少 2 週/);
 assert.equal(evaluate('tdccDistribution',{weekly:{...tdcc,records:{'2330':[.1,0]}}}).matches,false);
 assert.deepEqual(evaluate('tdccDistribution',{weekly:{...tdcc,records:{}}}).unknown,['tdccDistribution']);
 assert.equal(evaluate('tdccDistribution',{weekly:null}).matches,false);
 assert.equal(evaluate('ma5',{weekly:null}).matches,true);
 const both=smartStockFacts(snap,[{...id,days:rows}],{'TWSE:2330':metric},['maCross20','tdccDistribution'],null,undefined,tdcc);
 assert.equal(both[0].matches,true);
});
