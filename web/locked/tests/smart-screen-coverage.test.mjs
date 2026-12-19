import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {resultStatus,mergeScreenMetric,screenConflicts,missingMarkets,smartStockFacts,normalizeDailyScreenRecords}=await loadTS('lib/smart-stock-screen.ts');
const {mergeScreenDays,revenueScreenMetrics}=await loadTS('lib/screen-batch-model.ts');
const {mergeFinancialRows}=await loadTS('lib/financial-screen-client.ts');
const date='2026-12-10', stock={market:'TWSE',symbol:'2330',date};
test('loading and incomplete data never assert zero results',()=>{
 for(const n of [0,100])assert.equal(resultStatus(true,n,0,0),'資料載入中…');
 assert.equal(resultStatus(false,0,0,0),'資料不足無法判定');
 assert.equal(resultStatus(false,100,2,0),'資料不足無法判定');
 assert.equal(resultStatus(false,100,0,0),'確認符合 0 檔');
 assert.equal(resultStatus(false,100,20,2),'共 2 檔');
});
test('daily fields preserve same-day backup, zero and false without leaking a previous session',()=>{
 const backup={...stock,ma20:90,ma20Days:20,volume:20,kdHigh3:true,pe:12};
 const merged=mergeScreenMetric(backup,{...stock,ma20:null,ma20Days:0,volume:0,pe:undefined,kdHigh3:false,close:100,r2Technical:true});
 assert.deepEqual([merged.ma20,merged.ma20Days,merged.volume,merged.kdHigh3,merged.pe],[90,20,0,false,12]);
 assert.equal(smartStockFacts({quotes:[{...stock,close:100}]},[stock],{'TWSE:2330':merged},['ma20'])[0].matches,true);
 const next=mergeScreenMetric(merged,{...stock,date:'2026-12-11',close:110});
 assert.equal(next.ma20,undefined);
 assert.equal(next.pe,12);
 assert.equal(mergeScreenMetric(next,backup).ma20,undefined);
 const daily=normalizeDailyScreenRecords([backup,{...stock,ma20:null}]);
 assert.equal(daily['TWSE:2330'].ma20,90);
});
test('partial day does not replace the entire exchange',()=>{
 const day={market:'TWSE',date,stocks:[{...stock,volume:10},{...stock,symbol:'2327'}]};
 const [merged]=mergeScreenDays([day],[{...day,stocks:[{...stock,volume:null}]}]);
 assert.equal(merged.stocks.length,2);
 assert.equal(merged.stocks[0].volume,10);
});
test('TWSE and TPEx can independently require financial or revenue supplements',()=>{
 const rows=[{market:'TWSE',truth:{growing:false}},{market:'TPEx',truth:{threeRatesUp:true}}];
 assert.deepEqual(missingMarkets(rows,['growing']),['TPEx']);
 assert.deepEqual(missingMarkets(rows,['threeRatesUp']),['TWSE']);
 assert.deepEqual(missingMarkets([...rows,{market:'TWSE',truth:{}}],['growing']),['TWSE','TPEx']);
 const base={'TWSE:2330':{...stock,revenueGrowing:false,revenueMonth:'2026-11',revenue:3},'TPEx:1234':{revenueMonth:'2026-11',revenue:3}};
 const history=['TWSE','TPEx'].flatMap(market=>[1,2].map(i=>({market,symbol:market==='TWSE'?'2330':'1234',month:i===1?'2026-09':'2026-10',revenue:i})));
 const merged=revenueScreenMetrics(base,history);
 assert.equal(merged['TWSE:2330'].revenueGrowing,false);
 assert.equal(merged['TPEx:1234'].revenueGrowing,true);
});
test('a partial financial summary preserves comparable rates and monthly revenue',()=>{
 const record={...stock,period:8106,comparison:'qoq',changes:{gross:1,net:2,operating:3},threeRatesUp:true,revenueMonth:'2026-11',yoy:15};
 const result=mergeFinancialRows(record,{...record,changes:{gross:null,net:5},threeRatesUp:null,yoy:null});
 assert.deepEqual(result.changes,{gross:1,net:5,operating:3});
 assert.equal(result.yoy,15);
 assert.equal(result.threeRatesUp,true);
});
test('contradictory investor streaks warn immediately',()=>{
 for(const id of ['foreign','trust','total'])assert.equal(screenConflicts([id+'Buy',id+'Sell']).length,1);
 assert.deepEqual(screenConflicts(['foreignBuy','trustBuy','ma5']),[]);
});
test('missing institutional days remain unknown; a measured negative is not unknown',()=>{
 const calendar=['2026-12-08','2026-12-09',date];
 const days=calendar.map(date=>({date,foreign:-10,trust:1,total:-9}));
 const facts=smartStockFacts({calendar},[{...stock,days:[]},{...stock,days:days.slice(1)},{...stock,days}],{},['foreignBuy']);
 assert.deepEqual(facts.map(r=>r.truth.foreignBuy),[undefined,undefined,false]);
});
test('missing YoY uses only the same symbol and same month one year earlier',()=>{
 const metrics={'TWSE:2330':{revenueMonth:'2026-11',revenue:150,yoy:null}};
 const rows=[{...stock,month:'2025-11',revenue:100},{...stock,market:'TPEx',month:'2025-11',revenue:50}];
 assert.equal(revenueScreenMetrics(metrics,rows)['TWSE:2330'].yoy,50);
 assert.equal(revenueScreenMetrics(metrics,rows.slice(1))['TWSE:2330'].yoy,null);
});
test('missing R2 stock can qualify from same-day backup beyond the former pool limit',()=>{
 const stocks=Array.from({length:305},(_,i)=>({...stock,symbol:String(1000+i)}));
 const quotes=stocks.map(row=>({...row,close:105}));
 const partial=normalizeDailyScreenRecords([{...stocks[0],ma5:108,ma5Days:5,close:105}]);
 const metrics={...partial,'TWSE:1304':{...stocks.at(-1),ma5:95,ma5Days:5,close:105}};
 const facts=smartStockFacts({quotes},stocks,metrics,['ma5']);
 assert.deepEqual(facts.filter(row=>row.matches).map(row=>row.symbol),['1304']);
 assert.equal(facts.filter(row=>row.unknown.length).length,303);
});
