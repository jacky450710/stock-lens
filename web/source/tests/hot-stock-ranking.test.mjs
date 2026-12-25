import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';

const {hotIndustryLabel,selectHotSparkline,hotQuoteLimit,rankHotStocks,summarizeHotHistory,sparklineSegments}=await loadTS('lib/hot-stock-ranking.ts');
const dates=Array.from({length:21},(_,i)=>new Date(Date.UTC(2026,10,12+i)).toISOString().slice(0,10));
const date=dates.at(-1);
const quote=(symbol,values={})=>({symbol,name:'樣本 '+symbol,market:'TWSE',date,close:100,pct:0,shares:1000,turnover:2000,previousClose:100,...values});
const snapshot=(quotes,calendar=dates)=>({quotes,quoteDate:date,calendar});
const symbols=rows=>rows.map(row=>row.quote.symbol);
const order=(quotes,kind,history=new Map(),calendar=dates)=>symbols(rankHotStocks(snapshot(quotes,calendar),kind,history));
const candles=(value=100)=>dates.map((day,i)=>{
 const close=i===20?value:100;
 return [day,close,close,close,close,1000,0];
});

test('official close, shares, turnover and change determine the four basic rankings',()=>{
 const quotes=[
  quote('1301',{pct:3,shares:1234000,turnover:1200000000}),
  quote('2301',{pct:-4,shares:1910999,turnover:300000000}),
  quote('1101',{pct:0,shares:500000,turnover:null,market:'TPEx'}),
  quote('3001',{pct:-99,shares:0,turnover:1e9}),
  quote('3002',{pct:99,close:null,shares:1e9}),
  quote('3003',{pct:99,date:dates.at(-2),shares:1e9}),
 ];
 assert.deepEqual(order(quotes,'strong'),['1301','1101','2301']);
 assert.deepEqual(order(quotes,'weak'),['2301','1101','1301']);
 assert.deepEqual(order(quotes,'volume'),['2301','1301','1101']);
 assert.deepEqual(order(quotes,'turnover'),['1301','2301']);
 assert.deepEqual(symbols(rankHotStocks(snapshot(quotes),'volume',new Map(),'１１０１')),['1101']);
});

test('limit rankings use exact official reference and price ticks, never approximate percent only',()=>{
 const up=quote('1301',{close:10.9,previousClose:9.92,pct:9.88});
 const down=quote('1302',{close:90,pct:-10});
 const below=quote('1303',{close:10.85,previousClose:9.92,pct:9.38,high:10.9});
 const adjusted=quote('1304',{close:110,pct:10,changeComparisonOnly:true});
 const missing=quote('1305',{close:110,previousClose:null,pct:10});
 const fromChange={...missing,change:10};
 assert.equal(hotQuoteLimit(up),'up');
 assert.equal(hotQuoteLimit(down),'down');
 for(const row of [below,adjusted,missing,{...up,shares:0},quote('0050')])assert.equal(hotQuoteLimit(row),null);
 assert.equal(hotQuoteLimit(fromChange),'up');
 assert.deepEqual(order([up,down,below,adjusted,missing],'limitUp'),['1301']);
 assert.deepEqual(order([up,down,below,adjusted,missing],'limitDown'),['1302']);
});

test('monthly ranking checks both close and intraday daily extremes against the previous 20 sessions',()=>{
 const high=candles(100),low=candles(99),tied=candles();
 high.at(-1)[2]=101;
 const series=[summarizeHotHistory(high,'1101','TWSE',date),summarizeHotHistory(low,'1301','TWSE',date),
  summarizeHotHistory(tied,'2301','TWSE',date)];
 assert.deepEqual(series.map(row=>[row.newHigh,row.newLow]),[[true,false],[false,true],[false,false]]);
 assert.equal(series[0].closes.length,20);
 assert(Math.abs(series[1].change20+1)<1e-9);
 const map=new Map(series.map(row=>[row.market+':'+row.symbol,row]));
 const quotes=[quote('1101'),quote('1301',{close:99}),quote('2301')];
 assert.deepEqual(order(quotes,'monthHigh',map),['1101']);
 assert.deepEqual(order(quotes,'monthLow',map),['1301']);
 assert.deepEqual(order(quotes,'monthHigh',map,dates.slice(1)),[]);
 assert.deepEqual(order([quote('1101',{close:101})],'monthHigh',map),[]);
 const short=summarizeHotHistory(high.slice(1),'1101','TWSE',date);
 assert.equal(short.closes.length,20);
 assert.equal(short.newHigh,undefined);
 assert.equal(summarizeHotHistory(high.slice(0,-1),'1101','TWSE',date),null);
});

test('sparkline changes color precisely at its reference',()=>{
 const result=sparklineSegments([90,110],100);
 assert.deepEqual(result.lines.map(line=>line.above),[false,true]);
 assert.deepEqual(result.lines[0].b,result.lines[1].a);
 assert.equal(result.lines[0].b.y,result.reference);
});


test('sparkline prefers observed same-day minutes with yesterday close, then matching R2 daily prices',()=>{
 const q=quote('1101',{close:102,previousClose:100});
 const series=summarizeHotHistory(candles(102),'1101','TWSE',date);
 const result={market:'TWSE',symbol:'1101',prices:[99,103],daily:series};
 assert.deepEqual(selectHotSparkline(q,undefined,result),{values:[99,103],base:100,kind:'intraday',label:'當日走勢'});
 assert.deepEqual(selectHotSparkline(q,[98,102],result).values,[98,102]);
 assert.equal(selectHotSparkline(q,[],{...result,prices:[100]}).kind,'daily');
 assert.equal(selectHotSparkline({...q,changeComparisonOnly:true},[],result).kind,'daily');
 assert.equal(selectHotSparkline(q,[],{...result,prices:[],daily:{...series,date:'2026-11-11'}}),null);
 assert.equal(selectHotSparkline({...q,close:103},[],{...result,prices:[]}),null);
});

test('industry prefers a fine group, falls back to a verified official label, or stays empty',()=>{
 assert.equal(hotIndustryLabel('資訊安全','資訊服務業'),'資訊安全');
 assert.equal(hotIndustryLabel(undefined,'資訊服務業'),'資訊服務業');
 assert.equal(hotIndustryLabel(' ',null),null);
});

test('visible stocks load in batches without duplicate requests on a tab switch',async()=>{
 const {loadHotTrends,cachedHotTrends}=await loadTS('lib/hot-stock-trend-client.ts');
 const keys=Array.from({length:9},(_,i)=>'TWSE:'+(1101+i));
 const requested=[];
 const fetcher=async input=>{
  const batch=new URL(input,'https://fixture.test').searchParams.get('symbols').split(',');
  requested.push(batch);
  return Response.json({kind:'hot-trends',asOf:date,records:batch.map(id=>({
   symbol:id.split(':')[1],market:'TWSE',daily:null,prices:[],industry:'測試分類',
  }))});
 };
 let count=0;
 await loadHotTrends('g1',date,keys,rows=>{count=rows.size;},()=>true,fetcher);
 assert.deepEqual(requested.map(batch=>batch.length),[6,3]);
 assert.equal(count,9);
 await loadHotTrends('g1',date,[...keys.slice().reverse(),'TWSE:2410'],()=>{},()=>true,fetcher);
 assert.deepEqual(requested[2],['TWSE:2410']);
 assert.equal(cachedHotTrends('g1',date).size,10);
 assert.equal(cachedHotTrends('g2',date).size,0);
});
