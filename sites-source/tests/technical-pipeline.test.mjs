import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,existsSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';import {bundle} from './market-product-fixtures.mjs';
const {technicalView}=await loadTS('lib/technical-view.ts'),{analyze}=await loadTS('lib/analysis.ts'),{adjustDailyBars}=await loadTS('lib/timeframes.ts');
const {parseOfficialStockActions}=await bundle('lib/official-stock-actions.ts');
const defs=[['exRight/TWT49U','資料日期','股票代號','除權息前收盤價','除權息參考價'],['reducation/TWTAUU','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價'],['split/TWTCAU','恢復買賣日期','ETF代號','停止買賣前收盤價格','恢復買賣參考價'],['change/TWTB8U','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價']];
const baseCases=['2330','2409','0050','2317','6488'].map(id=>{
 if(['2330','6488'].includes(id))return {...JSON.parse(readFileSync('tests/fixtures/phase3/'+id+'.json')),rawPriceBasis:'native'};
 const f=JSON.parse(readFileSync('tests/fixtures/adjusted-k/'+id+'.json'));return {...f,id,market:'上市',fetchedAt:'official-captured',rawPriceBasis:'native'};
});
// Replay real captured action references through every report schema. Empty
// unrelated families are transport fixtures, not a claim about live coverage.
const f2330=baseCases[0];
const actionReports={dividends:{stat:'OK',fields:defs[0].slice(1),data:f2330.actions.map(a=>[a.date,'2330',a.beforePrice,a.afterPrice])},...Object.fromEntries(['capital','split','par'].map((k,i)=>[k,{stat:'OK',fields:defs[i+1].slice(1),data:[]}]))};
function actions(f){
 if(f.actions)return f.actions;
 return f.events.map(e=>({date:e.date,factor:(e.after_price||e.PostReductionReferencePrice)/(e.before_price||e.ClosingPriceonTheLastTradingDay),source:f.source}));
}
for(const f of baseCases)test(f.id+' real captured native/adjusted day/week/month: numerical indicators and summary, not just HTTP 200',()=>{
 assert.ok(f.bars.length);const restored=adjustDailyBars(f.bars,actions(f)),history={symbol:f.id,latestDataDate:f.bars.at(-1).date,raw:f.bars,adjusted:restored,adjustmentStatus:'VALIDATED',adjustmentSource:'captured corporate action reference prices',sourceRevision:'captured-actions'};
 const counts=[];for(const tf of ['day','week','month'])for(const pm of ['raw','adjusted']){
  const v=technicalView(f,history,tf,pm),b=v.bars,a=v.analysis,n=b.length-1;assert.equal(v.effectiveMode,pm);assert.equal(a.priceMode,pm);assert.equal(a.timeframe,tf);assert.equal(a.priceDate,f.bars.at(-1).date);assert.equal(b.at(-1).close,f.bars.at(-1).close);
  assert.ok(a.kd.every(x=>Number.isFinite(x.k)&&Number.isFinite(x.d)));assert.ok(a.dif.every(Number.isFinite));assert.ok(a.dea.every(Number.isFinite));assert.ok(a.hist.every(Number.isFinite));
  for(const p of [5,10,20,60])assert.equal(a['m'+p][n],b.length>=p?b.slice(-p).reduce((s,b)=>s+b.close,0)/p:null);
  assert.equal(a.support,Math.min(...b.slice(-20).map(b=>b.low)));assert.equal(a.resistance,Math.max(...b.slice(-20).map(b=>b.high)));assert.ok(a.summary.includes('支撐'));assert.equal(b.reduce((s,b)=>s+b.volume,0),f.bars.reduce((s,b)=>s+b.volume,0));
  if(b.length>=21)assert.equal(a.vr,b.at(-1).volume/(b.slice(-21,-1).reduce((s,b)=>s+b.volume,0)/20));else assert.equal(a.vr,null);
  if(pm==='raw')counts.push(b.length);
 }assert.ok(counts[0]>counts[1]&&counts[1]>counts[2]);
});
test('failed/loading adjusted source keeps every native technical consumer and labels the effective mode honestly',()=>{
 const f=baseCases[0],h={symbol:f.id,latestDataDate:f.bars.at(-1).date,raw:f.bars,adjusted:null,adjustmentStatus:'REQUEST_FAILED',errorReason:'UPSTREAM_HTTP_503',sourceRevision:'raw-fallback'};
 for(const history of [null,h])for(const tf of ['day','week','month']){const v=technicalView(f,history,tf,'adjusted');assert.ok(v.bars.length);assert.equal(v.effectiveMode,'raw');assert.equal(v.fallbackUsed,true);assert.equal(v.analysis.priceMode,'raw');assert.ok(v.analysis.kd.length);assert.ok(v.analysis.dif.length);assert.ok(v.analysis.summary);assert.ok(v.errorReason);}
});
test('foreign, stale-date and empty adjusted histories cannot replace the current native series',()=>{
 const f=baseCases[0];for(const h of [{symbol:'9999'}, {symbol:f.id,latestDataDate:'1999-01-01'}, {symbol:f.id,latestDataDate:f.bars.at(-1).date,adjustmentStatus:'VALIDATED',adjusted:[]}]){const v=technicalView(f,h,'day','adjusted');assert.equal(v.effectiveMode,'raw');assert.equal(v.bars.at(-1).date,f.bars.at(-1).date)}
});
test('source revisions invalidate a mode/timeframe-specific chart cache, including same-date native corrections',()=>{
 const f=baseCases[0],h={symbol:f.id,latestDataDate:f.bars.at(-1).date,raw:f.bars,adjusted:adjustDailyBars(f.bars,actions(f)),adjustmentStatus:'VALIDATED',sourceRevision:'one'};
 const old=technicalView(f,h,'day','adjusted'),changed={...h,adjusted:h.adjusted.map((b,i)=>i?b:{...b,open:b.open*.99,high:b.high*.99,low:b.low*.99,close:b.close*.99}),sourceRevision:'two'};
 const next=technicalView(f,changed,'day','adjusted');assert.notEqual(old.sourceRevision,next.sourceRevision);assert.notEqual(old.analysis.m5[4],next.analysis.m5[4]);assert.notDeepEqual(technicalView(f,h,'week','adjusted').bars,old.bars);assert.notDeepEqual(technicalView(f,h,'day','raw').bars,old.bars);
});
test('independent indicator anchors: MA20, nine-period KD seed, EMA/MACD and zero-volume safety',()=>{
 const bars=Array.from({length:80},(_,i)=>({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),open:100+i,high:110+i,low:90+i,close:100+i,volume:1000})),a=analyze(bars,'TEST');
 assert.equal(a.m20[19],109.5);assert.equal(a.m60[59],129.5);assert.equal(a.kd[0].k,50);assert.equal(a.kd[0].d,50);
 const ema=(n,i)=>100+i-(n-1)/2*(1-(1-2/(n+1))**i);assert.ok(Math.abs(a.dif[79]-(ema(12,79)-ema(26,79)))<1e-10);assert.equal(a.support,150);assert.equal(a.resistance,189);assert.equal(a.vr,1);assert.equal(a.up,true);assert.equal(a.aligned,true);
 const zero=analyze(bars.map(b=>({...b,volume:0})),'TEST');assert.equal(zero.vr,null);assert.ok(zero.summary.includes('量比需要'));assert.equal(analyze(bars.slice(0,10)).up,null);assert.equal(analyze(bars.slice(0,10)).aligned,null);
});
async function historyCase(f,options={}){
 globalThis.productEnv={};globalThis.productWrites=0;globalThis.productDB=new Map([['stock:'+f.id,{data:f,updatedAt:Date.now()}]]);
 const calls=[];const old=globalThis.fetch,logger=console.error;console.error=()=>{};
 globalThis.fetch=async input=>{const u=new URL(input),dataset=u.searchParams.get('dataset');calls.push(input.toString());
  if(dataset){if(options.failAll)return Response.json({error:'source down'},{status:503});
   const raw=f.bars.filter(b=>!options.lagRaw||b.date<f.bars.at(-1).date).map(b=>({stock_id:f.id,date:b.date,open:b.open,max:b.high,min:b.low,close:b.close,Trading_Volume:b.volume,Trading_money:b.turnoverValue})).map((b,i)=>i||!options.correction?b:{...b,open:b.open*1.001,max:b.max*1.001,min:b.min*1.001,close:b.close*1.001});
   if(dataset==='TaiwanStockPrice')return Response.json({status:200,data:options.empty?[]:raw});
   if(dataset==='TaiwanStockPriceAdj'){if(options.success){const a=adjustDailyBars(f.bars,actions(f));return Response.json({status:200,data:a.map(b=>({stock_id:f.id,date:b.date,open:b.open,max:b.high,min:b.low,close:b.close})).map((b,i)=>i||!options.correction?b:{...b,open:b.open*1.001,max:b.max*1.001,min:b.min*1.001,close:b.close*1.001})})}return Response.json({status:200,data:[]})}
   return Response.json({error:'not available'},{status:503});
  }
  if(options.official&&u.hostname==='www.twse.com.tw'){const i=defs.findIndex(d=>u.pathname.endsWith(d[0]));if(i>=0)return Response.json(actionReports[['dividends','capital','split','par'][i]])}
  return Response.json({error:'source down'},{status:503});
 };
 const route=await bundle('app/api/stock/route.ts');return {route,calls,restore(){globalThis.fetch=old;console.error=logger}};
}
test('API adjusted success reports mode, source, date, revision and separate cache keys',async()=>{
 const f=baseCases[0],x=await historyCase(f,{success:true});try{const j=await(await x.route.GET(new Request('http://local/api/stock?history=1&id='+f.id+'&priceMode=adjusted&timeframe=week'))).json();assert.equal(j.priceMode,'adjusted');assert.equal(j.timeframe,'week');assert.equal(j.fallbackUsed,false);assert.equal(j.dataDate,f.bars.at(-1).date);assert.ok(j.sourceRevision);assert.notEqual(j.cacheKeys.raw,j.cacheKeys.adjusted);assert.equal(j.errorReason,null)}finally{x.restore()}
});
test('API empty/failed upstream is explicit native fallback; failed cache expires quickly and a corrected source heals',async()=>{
 const f=baseCases[0],options={failAll:true},x=await historyCase(f,options);
 try{const req=new Request('http://local/api/stock?history=1&id='+f.id+'&priceMode=adjusted'),first=await(await x.route.GET(req)).json();assert.equal(first.adjusted,null);assert.equal(first.priceMode,'raw');assert.equal(first.fallbackUsed,true);assert.ok(first.errorReason);assert.ok(technicalView(f,first,'day','adjusted').analysis.m20.at(-1)!==null);
  for(const [k,v] of globalThis.productDB)if(k.startsWith('history-v5'))v.updatedAt=Date.now()-16_000;
  options.failAll=false;options.success=true;const healed=await(await x.route.GET(req)).json();assert.equal(healed.priceMode,'adjusted');assert.notEqual(first.sourceRevision,healed.sourceRevision);
 }finally{x.restore()}
});
test('official complete action family works even when FinMind native/adjusted histories lag the latest official day',async()=>{
 const f=baseCases[0],x=await historyCase(f,{lagRaw:true,official:true});try{const j=await(await x.route.GET(new Request('http://local/api/stock?history=1&id='+f.id))).json();assert.equal(j.adjustmentStatus,'VALIDATED');assert.equal(j.sourceFallbackUsed,true);assert.match(j.source,/TWSE official/);assert.equal(j.adjusted.at(-1).close,f.bars.at(-1).close);assert.ok(j.adjustmentActions.length);assert.notEqual(j.raw[0].close,j.adjusted[0].close);assert.equal(x.calls.filter(s=>s.includes('twse.com.tw')).length,4)}finally{x.restore()}
});
test('empty primary arrays do not count as success; existing verified native snapshot can still use official actions',async()=>{
 const f=baseCases[0],x=await historyCase(f,{empty:true,official:true});try{const j=await(await x.route.GET(new Request('http://local/api/stock?history=1&id='+f.id))).json();assert.equal(j.adjustmentStatus,'VALIDATED');assert.ok(j.sourceDiagnostics.some(s=>s.includes('EMPTY_RAW_UPSTREAM')));assert.match(j.source,/TWSE official/);assert.equal(j.raw.length,f.bars.length)}finally{x.restore()}
});
test('malformed official report and out-of-range reference dates are rejected, never silent empty success',()=>{
 assert.throws(()=>parseOfficialStockActions({stat:'OK',data:[]},defs[0],'2330','2025-01-01','2026-10-05'));assert.throws(()=>parseOfficialStockActions({stat:'OK',fields:defs[0].slice(1),data:[['114/06/12','2330','100','90']]},defs[0],'2330','2026-01-01','2026-10-05'));
});

test('real official 4763 face-value change and reverse-ratio references preserve OHLC invariants and raw volume',()=>{
 const report=JSON.parse(readFileSync('tests/fixtures/technical/par-value-4763.json')),a=parseOfficialStockActions(report,defs[3],'4763','2025-06-01','2025-06-30');assert.equal(a[0].factor,.1);assert.equal(a[0].beforePrice,885);assert.equal(a[0].afterPrice,88.5);
 const bars=[{date:'2025-06-19',open:880,high:900,low:870,close:885,volume:2000},{date:'2025-06-30',open:89,high:91,low:88,close:90,volume:1000}];const b=adjustDailyBars(bars,a);assert.equal(b[0].close,88.5);assert.equal(b[1].close,90);assert.equal(b[0].volume,2000);
 assert.throws(()=>parseOfficialStockActions({...report,data:[['114/06/31','4763','885','88.50']]},defs[3],'4763','2025-06-01','2025-07-31'),/INVALID_ACTION_DATE/);
});
test('misaligned adjusted dates or altered latest official OHLC cannot masquerade as a validated technical view',()=>{
 const f=baseCases[0],a=adjustDailyBars(f.bars,actions(f)),h={symbol:f.id,latestDataDate:f.bars.at(-1).date,raw:f.bars,adjusted:a,adjustmentStatus:'VALIDATED'};
 for(const series of [a.map((b,i)=>i?b:{...b,date:'1999-01-01'}),a.map((b,i)=>i<a.length-1?b:{...b,open:b.open*.999})])assert.equal(technicalView(f,{...h,adjusted:series},'day','adjusted').effectiveMode,'raw');
});
test('positive adjusted cache expires; same-date official price corrections create a fresh source revision',async()=>{
 const f=baseCases[0],options={success:true},x=await historyCase(f,options);try{
 const req=new Request('http://local/api/stock?history=1&id='+f.id),one=await(await x.route.GET(req)).json();assert.equal(one.adjustmentStatus,'VALIDATED');const calls=x.calls.length;
 const cached=await(await x.route.GET(req)).json();assert.equal(x.calls.length,calls);assert.equal(cached.sourceRevision,one.sourceRevision);
 for(const [k,v] of globalThis.productDB)if(k.startsWith('history-v5'))v.updatedAt=Date.now()-301000;
 options.correction=true;const two=await(await x.route.GET(req)).json();assert.equal(two.adjustmentStatus,'VALIDATED');assert.notEqual(two.sourceRevision,one.sourceRevision);assert.notEqual(two.raw[0].close,one.raw[0].close);assert.equal(two.raw.at(-1).close,one.raw.at(-1).close);
 }finally{x.restore()}
});

test('a fresh timestamp cannot make a stale-date or mixed raw/adjusted D1 history cache valid',async()=>{
 const f=baseCases[0],x=await historyCase(f,{success:true});try{const req=new Request('http://local/api/stock?history=1&id='+f.id);await x.route.GET(req);const prior=x.calls.length;
 const entry=[...globalThis.productDB].find(([k])=>k.startsWith('history-v5'))[1];entry.data.latestDataDate='1999-01-01';entry.updatedAt=Date.now();
 const j=await(await x.route.GET(req)).json();assert.equal(j.latestDataDate,f.bars.at(-1).date);assert.equal(j.adjustmentStatus,'VALIDATED');assert.ok(x.calls.length>prior);
 }finally{x.restore()}
});

test('ordinary Yahoo raw K reverses only explicit splits before technical analysis, independently of adjusted-close availability',async()=>{
 const {yahooNativeRows}=await loadTS('lib/timeframes.ts'),f=JSON.parse(readFileSync('tests/fixtures/adjusted-k/0050.json')),event=f.events[0].date;
 const result={timestamp:f.bars.map(b=>Date.parse(b.date+'T01:00:00Z')/1000),events:{splits:{event:{date:Date.parse(event+'T01:00:00Z')/1000,numerator:4,denominator:1}}},indicators:{quote:[Object.fromEntries(['open','high','low','close'].map(k=>[k,f.bars.map(b=>b[k]*(b.date<event?.25:1))]))]}};
 const {providerRaw}=yahooNativeRows(result,'0050');for(let i=0;i<f.bars.length;i++){assert.equal(providerRaw[i].open,f.bars[i].open);assert.equal(providerRaw[i].close,f.bars[i].close)}assert.equal(result.indicators.adjclose,undefined);
 assert.throws(()=>yahooNativeRows({...result,timestamp:[]},'0050'),/YAHOO_RAW_UNAVAILABLE/);
});
for(const id of ['2330','2409','0050','2317'])test(id+' live TWSE native capture: exact daily/weekly/monthly MA and volume, with capture gaps disclosed',()=>{
 const f=JSON.parse(readFileSync('tests/fixtures/technical/'+id+'.json'));assert.ok(f.bars.length>=60);
 for(const tf of ['day','week','month']){const v=technicalView(f,null,tf,'raw'),a=v.analysis,n=v.bars.length-1;assert.equal(a.priceDate,f.bars.at(-1).date);assert.equal(v.bars.at(-1).close,f.bars.at(-1).close);assert.equal(a.m20[n],v.bars.length>=20?v.bars.slice(-20).reduce((s,b)=>s+b.close,0)/20:null);assert.equal(v.bars.reduce((s,b)=>s+b.volume,0),f.bars.reduce((s,b)=>s+b.volume,0));assert.ok(a.summary);assert.ok(a.kd.every(v=>Number.isFinite(v.k)&&Number.isFinite(v.d)));assert.ok(a.dif.every(Number.isFinite));}
 if(id==='2330'){const v=technicalView(f,null,'month','raw');assert.ok(v.bars.length>=20);assert.ok(v.analysis.m20.at(-1)!==null);assert.equal(f.failedMonths.length,0)}else assert.ok(f.failedMonths.length>0,'incomplete live collection is recorded, not filled with fabricated prices');
});
for(const emptyPrimary of [true,false])test(emptyPrimary?'cold stock POST uses genuine unsplit Yahoo native OHLC when FinMind returns empty':'a valid short native history survives Yahoo failure and supplies available indicators',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2025-06-30T12:00:00Z')});t.mock.method(console,'error',()=>{});
 const f=JSON.parse(readFileSync('tests/fixtures/adjusted-k/'+(emptyPrimary?'0050':'2330')+'.json')),id=f.symbol,last=f.bars.at(-1),event=f.events[0]?.date;
 globalThis.productDB=new Map([['market-session:official-v1:2025-06-30',{data:{twDaily:{rows:[{...last,symbol:id,tradeDate:last.date,source:'captured TWSE STOCK_DAY'}]}},updatedAt:Date.now()}]]);globalThis.productEnv={};globalThis.productWrites=0;
 t.mock.method(globalThis,'fetch',async input=>{
 const u=new URL(input);if(u.searchParams.get('dataset')==='TaiwanStockPrice')return Response.json({status:200,data:emptyPrimary?[]:f.bars.map(b=>({stock_id:id,date:b.date,open:b.open,max:b.high,min:b.low,close:b.close,Trading_Volume:b.volume}))});
 if(emptyPrimary&&u.hostname==='query1.finance.yahoo.com'){const q=Object.fromEntries(['open','high','low','close'].map(k=>[k,f.bars.map(b=>b[k]*(b.date<event?.25:1))]));q.volume=f.bars.map(b=>b.volume);return Response.json({chart:{result:[{meta:{symbol:id+'.TW'},timestamp:f.bars.map(b=>Date.parse(b.date+'T01:00:00Z')/1000),events:{splits:{one:{date:Date.parse(event+'T01:00:00Z')/1000,numerator:4,denominator:1}}},indicators:{quote:[q]}}]}})}return Response.json({error:'source unavailable'},{status:503});
 });
 const route=await bundle('app/api/stock/route.ts'),r=await route.POST(new Request('http://local/api/stock?id='+id,{method:'POST'})),j=await r.json();assert.equal(r.status,200,j.error);assert.equal(j.rawPriceBasis,'native');assert.equal(j.priceMode,'raw');assert.equal(j.bars.length,f.bars.length);assert.equal(j.bars[0].close,f.bars[0].close);assert.equal(j.bars.at(-1).close,last.close);assert.equal(j.bars[0].volume,f.bars[0].volume);assert.ok(j.analysis.kd.length);assert.ok(j.analysis.dif.length);assert.ok(j.analysis.summary);assert.equal(j.analysis.indicatorAvailability.ma60,false);assert.equal(j.analysis.m60.at(-1),null);assert.equal(j.fallbackUsed,emptyPrimary);
});
test('history API cold D1 self-initializes official-native bars for an existing Trial parent-provided stock',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2025-06-30T12:00:00Z')});t.mock.method(console,'error',()=>{});
 const f=JSON.parse(readFileSync('tests/fixtures/adjusted-k/2330.json')),last=f.bars.at(-1),adj=adjustDailyBars(f.bars,actions(f));globalThis.productWrites=0;globalThis.productEnv={};globalThis.productDB=new Map([['market-session:official-v1:2025-06-30',{data:{twDaily:{rows:[{...last,symbol:'2330',tradeDate:last.date,source:'captured TWSE STOCK_DAY'}]}},updatedAt:Date.now()}]]);
 let rawCalls=0;t.mock.method(globalThis,'fetch',async input=>{const d=new URL(input).searchParams.get('dataset');if(d==='TaiwanStockPrice')rawCalls++;return Response.json({status:200,data:d==='TaiwanStockPrice'?f.bars.map(b=>({stock_id:'2330',date:b.date,open:b.open,max:b.high,min:b.low,close:b.close,Trading_Volume:b.volume})):d==='TaiwanStockPriceAdj'?adj.map(b=>({stock_id:'2330',date:b.date,open:b.open,max:b.high,min:b.low,close:b.close})):[]})});
 const route=await bundle('app/api/stock/route.ts'),url='http://local/api/stock?history=1&id=2330',results=await Promise.all([route.GET(new Request(url)),route.GET(new Request(url))]);for(const r of results){assert.equal(r.status,200);const h=await r.json();assert.equal(h.adjustmentStatus,'VALIDATED');assert.equal(h.adjusted.at(-1).close,last.close);assert.equal(technicalView({...f,id:'2330'},h,'day','adjusted').effectiveMode,'adjusted')}
 assert.ok(globalThis.productDB.get('stock:2330').data.bars.length);assert.equal(rawCalls,2,'one initialization + one extended-history fetch, shared by concurrent readers');
});
