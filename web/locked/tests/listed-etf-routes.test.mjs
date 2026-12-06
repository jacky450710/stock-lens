import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';

const date='2026-11-25',prior='2026-11-24';
const dates=Array.from({length:120},(_,i)=>new Date(Date.parse(prior)-i*86400000))
 .filter(d=>d.getUTCDay()!==0&&d.getUTCDay()!==6).map(d=>d.toISOString().slice(0,10)).reverse();
const history=dates.map(date=>({symbol:'0050',market:'上市',date,open:95.7,high:95.7,low:95.7,close:95.7,volume:52730840,source:'Yahoo Finance Chart'}));
const vendorQuote={id:'0050',market:'上市',tradeDate:prior,time:prior+'T14:30:00+08:00',price:95.7,open:95.7,high:95.7,low:95.7,volume:52730840,previous:null,source:'Yahoo Finance Chart',provider:'yahoo-personal',quoteType:'vendor-daily',canonical:true};
const month={stat:'OK',date:'20261125',title:'115年11月 0050 元大台灣50 各日成交資訊',
 fields:['日期','成交股數','成交金額','開盤價','最高價','最低價','收盤價','漲跌價差'],
 data:[['115/11/24','55,100,953','5,273,154,396','95.70','95.70','95.70','95.70','8.70'],
 ['115/11/25','464,126,099','41,445,394,719','91.70','91.85','86.20','90.30','-5.40']]};
const intraday={chart:{error:null,result:[{
 meta:{symbol:'0050.TW',currency:'TWD',exchangeTimezoneName:'Asia/Taipei',dataGranularity:'5m'},
 timestamp:Array.from({length:54},(_,i)=>Date.parse(date+'T09:00:00+08:00')/1000+i*300),
 indicators:{quote:[Object.fromEntries(Object.entries({open:90,high:91,low:89,close:90.3,volume:10}).map(([k,v])=>[k,Array(54).fill(v)]))]},
}]}};
let entry;
async function product(){
 return entry ||= build({entryPoints:[resolve('lib/locked-r2-reader.ts')],bundle:true,platform:'node',format:'esm',write:false,preserveSymlinks:true,
  tsconfigRaw:{compilerOptions:{baseUrl:'.',paths:{'@/*':['./*']}}},
  plugins:[{name:'listed-etf-transport',setup(b){
   b.onResolve({filter:/^(cloudflare:workers|\.\/(nas-market-snapshot|personal-otc-market|r2-intraday-reader))$/},a=>({path:a.path,namespace:'fixture'}));
   b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:({
    'cloudflare:workers':'export const env={}; export const waitUntil=()=>{};',
    './nas-market-snapshot':'export const readNasStockPublication=async()=>null; export const readNasMarketSnapshot=async()=>null; export const readNasPremarket=()=>null,readNasTodayMarket=()=>null,readNasDailyTechnicals=()=>null;',
    './personal-otc-market':
     'export const pagesYahooDailyHistory=async()=>('+JSON.stringify({bars:history,quote:vendorQuote})+'); '+
     'export const personalOtcQuote=()=>null,personalMisUniverse=()=>null,personalMisQuotes=()=>null,personalYahooListedHistory=()=>null,personalYahooHistory=()=>null,personalYahooFundamentals=()=>null,discoverPersonalOtcIdentity=()=>null;',
    './r2-intraday-reader':'export const r2PublishedIntraday=async()=>null; export const r2MinuteScreen=()=>null;',
   })[a.path]}));
  }}]}).then(v=>import('data:text/javascript;base64,'+Buffer.from(v.outputFiles[0].text).toString('base64')))
  .then(v=>v.readDirectR2);
}
const base='https://local.stock-lens.test';
async function get(path,status=200){
 const url=new URL(path,base),options=Object.fromEntries(url.searchParams);
 const symbol=options.id;delete options.id;
 const resource=({'/api/intraday':'intraday','/api/quote':'quote','/api/stock-summary':'summary'})[url.pathname]
  ||(options.history==='1'?'history':options.secondary==='1'?'secondary':'stock');
 let value,actualStatus=200;
 try{value=(await (await product())(resource,symbol,options)).data;}
 catch(error){actualStatus=error.status;value={errorCode:error.code};}
 assert.equal(actualStatus,status,JSON.stringify(value).slice(0,250));return value;
}

test('Locked direct-reader 0050 detail, summary, quote and day chart work with no NAS and TWSE using legacy report',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date(date+'T16:00:00+08:00')});
 const captured=[];
 t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(input);captured.push(url.pathname);
  if(url.pathname==='/rwd/zh/afterTrading/STOCK_DAY')return new Response('<html>unavailable</html>',{headers:{'Content-Type':'text/html'}});
  if(url.pathname==='/exchangeReport/STOCK_DAY')return Response.json(month);
  throw Error('unexpected fetch '+url);
 });
 const value=await get('/api/stock?id=0050');
 assert.equal(value.id,'0050');assert.equal(value.quote.price,90.30);assert.equal(value.quote.tradeDate,date);assert.equal(value.quote.volume,464126099);
 assert.equal(value.quote.previousTradeDate,prior);assert.equal(value.bars.length,history.length);assert.equal(value.bars.at(-1).date,prior);
 assert.equal(value.bars.at(-1).volume,52730840);assert.equal(value.analysis.indicatorInputDate,prior);assert.equal(value.analysisChargeable,false);
 assert.deepEqual(captured.slice(0,2),['/rwd/zh/afterTrading/STOCK_DAY','/exchangeReport/STOCK_DAY']);
 for(const [path,field] of [['/api/stock-summary?id=0050','quote'],['/api/quote?id=0050',null],['/api/stock?id=0050&secondary=1','quote']]){
  const v=await get(path);
  assert.equal((field?v[field]:v).tradeDate,date);
 }
 const bars=await get('/api/stock?id=0050&history=1');
 assert.equal(bars.latestDataDate,prior);assert.equal(bars.raw.at(-1).symbol,'0050');
});

test('ETF chart with published=1 uses existing validated intraday fallback; ordinary stocks retain the strict NAS gate',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date(date+'T16:00:00+08:00')});
 let calls=0;
 t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(input);assert.equal(url.pathname,'/v8/finance/chart/0050.TW');calls++;
  return Response.json(intraday);
 });
 for(const [frame,length] of [[15,18],[60,5]]){
  const value=await get('/api/intraday?id=0050&published=1&timeframe='+frame);
  assert.equal(value.intervalMinutes,frame);assert.equal(value.bars.length,length);assert.equal(value.dataDate,date);
  assert.equal(value.source,'yahoo-5m-aggregate');assert.equal(value.bars.at(-1).completeness,'complete');
 }
 assert.equal(calls,1);
 const stock=await get('/api/intraday?id=2330&published=1&timeframe=15',503);
 assert.equal(stock.errorCode,'R2_INTRADAY_NOT_PUBLISHED');
 assert.equal(calls,1);
});

test('when Yahoo day bars lag, 0050 chart stays current on a bounded all-TWSE history',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date(date+'T16:00:00+08:00')});
 const fromEnv=process.env.STOCK_LENS_0050_FIXTURES;
 const fs=await import('node:fs/promises'),keys=['20260801','20260901','20261001','20261125'];
 const months=new Map(await Promise.all(keys.map(async key=>{
  if(fromEnv)return [key,JSON.parse(await fs.readFile(fromEnv+'/rwd'+key,'utf8'))];
  const y=key.slice(0,4),m=key.slice(4,6);
  const ds=dates.filter(d=>d.startsWith(y+'-'+m)).map(d=>[String(+y-1911)+d.slice(4).replaceAll('-','/'),'100','9,570','95.70','95.70','95.70','95.70','0']);
  if(key==='20261125')ds.push(month.data[1]);
  return [key,{...month,date:key,title:(+y-1911)+'年'+Number(m)+'月 0050 元大台灣50 各日成交資訊',data:ds}];
 })));
 t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(input),value=months.get(url.searchParams.get('date'));
  assert.equal(url.pathname,'/rwd/zh/afterTrading/STOCK_DAY');assert.equal(url.searchParams.get('stockNo'),'0050');assert.ok(value);
  return Response.json(value);
 });
 const value=await get('/api/stock?id=0050');
 assert.equal(value.quote.price,90.30);
 assert.equal(value.bars.at(-1).date,date);
 assert.equal(value.bars.at(-1).volume,464126099);
 assert.ok(value.bars.length>=60);
 if(fromEnv)assert.equal(value.bars.length,78);
 assert.ok(value.bars.every(b=>b.source==='TWSE 官方月成交行情'));
 assert.equal(value.analysis.indicatorInputDate,date);
 assert.equal(value.adjustedBars,null);
 assert.equal(value.recentOfficialRange.count,value.bars.length);
 const h=await get('/api/stock?id=0050&history=1');
 assert.equal(h.latestDataDate,date);assert.deepEqual(h.recentOfficialRange,value.recentOfficialRange);
 assert.equal(h.adjustmentCompleteness,'partial');assert.equal(h.adjusted,null);
});
