import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';

async function load(path, plugins=[]){
 const buildResult=await build({entryPoints:[resolve(path)],bundle:true,platform:'node',format:'esm',write:false,tsconfigRaw:{compilerOptions:{baseUrl:'.',paths:{'@/*':['./*']}}},plugins});
 return import('data:text/javascript;base64,'+Buffer.from(buildResult.outputFiles[0].text).toString('base64'));
}
const fixture={
 stat:'OK',title:'115年11月 0050 元大台灣50 各日成交資訊',
 fields:['日期','成交股數','成交金額','開盤價','最高價','最低價','收盤價','漲跌價差'],
 data:[['115/11/24','55,100,953','5,273,154,396','95.70','95.70','95.70','95.70','8.70'],
       ['115/11/25','464,126,099','41,445,394,719','91.70','91.85','86.20','90.30','-5.40']],
};
test('ETF fallback validates symbol, date, shares and dated reference',async()=>{
 const {listedEtfClosingQuote}=await load('lib/official-price-history.ts');
 const quote=await listedEtfClosingQuote('0050','元大台灣50','2026-11-25',async()=>fixture);
 assert.equal(quote.id,'0050');
 assert.equal(quote.price,90.30);
 assert.equal(quote.volume,464126099);
 assert.equal(quote.previousTradeDate,'2026-11-24');
 assert.equal(quote.stale,false);
 assert.equal(await listedEtfClosingQuote('0056','元大高股息','2026-11-25',async()=>fixture),null);
 assert.equal(await listedEtfClosingQuote('2330','台積電','2026-11-25',async()=>fixture),null);
 assert.equal((await listedEtfClosingQuote('0050','元大台灣50','2026-11-25',async()=>({...fixture,data:fixture.data.slice(0,1)}))).stale,true);
 assert.equal(await listedEtfClosingQuote('0050','元大台灣50','2026-11-25',async()=>({...fixture,data:[...fixture.data,fixture.data[1]]})),null);
});
test('minute screening does not classify a prior-session stock as current',async()=>{
 const frame={close:100,ma5:99,ma10:98,slope5:0,slope10:0};
 const doc={documentType:'minutes-index',targetTradeDate:'2026-11-25',generatedAt:'2026-11-25T19:00:00+08:00',
  generationId:'fixture',shards:[],count:2,hamburgerSummaryVersion:1,hamburgerSummary:[
   {symbol:'2330',market:'TWSE',tradeDate:'2026-11-24',complete:true,close:100,hamburgerMatched:true,'15m':frame,'60m':frame},
   {symbol:'6488',market:'TPEx',tradeDate:'2026-11-25',complete:true,close:100,hamburgerMatched:true,'15m':frame,'60m':frame}]};
 const mocks={name:'minute-publication-fixture',setup(build){
  build.onResolve({filter:/^(\.\/nas-institutional-reader|\.\/site-mode)$/},args=>({path:args.path,namespace:'sl-fixture'}));
  build.onLoad({filter:/.*/,namespace:'sl-fixture'},args=>({contents:args.path.endsWith('site-mode')?
   'export const marketReaderEnvironment=()=>({});':
   `export const createNasObjectReader=()=>async()=>new TextEncoder().encode(${JSON.stringify(JSON.stringify(doc))}); export const nasR2Configured=()=>true; export const nasHash=async()=>''; export const selectNasRows=()=>null;`}));
 }};
 const {r2MinuteScreen}=await load('lib/r2-intraday-reader.ts',[mocks]),result=await r2MinuteScreen();
 assert.equal(result.records[0].burger,undefined);
 assert.equal(result.records[0].burgerReason,'MINUTE_PUBLISHED_DATE_STALE');
 assert.equal(result.records[1].burgerState,'match');
});
test('verified dated T86 correction wins over the same session shared display only',async()=>{
 const {sharedStockInstitutional}=await load('lib/shared-stock-institutional.ts');
 const date='2026-11-25',stored={date,foreign:-26971651,trust:4724962,dealer:-438896,total:-22685585};
 const official={...stored,id:'2330',market:'上市',source:'TWSE T86',unit:'shares',trust:4791400,total:-22619147};
 const snapshot={calendar:[date],generationId:'fixture',quotes:[{symbol:'2330',market:'TWSE',name:'台積電'}]};
 const stocks=[{symbol:'2330',market:'TWSE',name:'台積電',days:[stored]}];
 const base={id:'2330',market:'上市',bars:[],officialInstitutionalReconciledDate:date,institutionalHistory:[official]};
 assert.equal(sharedStockInstitutional(base,'2330',snapshot,stocks).institutionalHistory[0].trust,4791400);
 assert.equal(sharedStockInstitutional({...base,institutionalHistory:[{...official,id:'2317'}]},'2330',snapshot,stocks).institutionalHistory[0].trust,4724962);
 assert.equal(sharedStockInstitutional({...base,officialInstitutionalReconciledDate:'2026-11-24'},'2330',snapshot,stocks).institutionalHistory[0].trust,4724962);
});
test('dated official T86 correction keeps the NAS foreign-inclusive basis',async()=>{
 const runtime={name:'readonly-test-runtime',setup(build){
  build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'workers',namespace:'sl-runtime'}));
  build.onLoad({filter:/.*/,namespace:'sl-runtime'},()=>({contents:'export const env={}; export const waitUntil=()=>{throw Error("unexpected background work");};'}));
  build.onResolve({filter:/^next\/server$/},()=>({path:'next',namespace:'sl-next'}));
  build.onLoad({filter:/.*/,namespace:'sl-next'},()=>({contents:'export const NextResponse=Response; export const NextRequest=Request;'}));
 }};
 const {normalizeTwseInstitutionalCorrection}=await load('lib/official-institutional-page.ts',[runtime]);
 const date='2026-11-25',url='https://www.twse.com.tw/rwd/zh/fund/T86?date=20261125&selectType=ALLBUT0999&response=json';
 const fields=['證券代號','證券名稱','外陸資買賣超股數(不含外資自營商)','外資自營商買進股數','外資自營商賣出股數','外資自營商買賣超股數','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'];
 const row=['2330','台積電','-26,971,651','200','100','100','4,791,400','-438,896','-22,619,047'];
 const report={stat:'OK',date:'20261125',fields,data:[row]};
 const merged=normalizeTwseInstitutionalCorrection(report,'2330',date,url);
 assert.equal(merged.trust,4791400);
 assert.equal(merged.foreign,-26971551);
 assert.equal(merged.total,-22619047);
 assert.equal(merged.institutionalBasis,'TWSE-foreign-includes-foreign-dealer');
 assert.equal(normalizeTwseInstitutionalCorrection({...report,data:[[...row.slice(0,-1),'100']]},'2330',date,url),null);
 assert.throws(()=>normalizeTwseInstitutionalCorrection(report,'2330','2026-11-24',url),/DATE_OR_SCHEMA/);
});
