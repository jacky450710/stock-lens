import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {build} from 'esbuild';

const require = createRequire(import.meta.url);
const bundle = await build({
 stdin: {contents: `
  import {createElement} from 'react';
  import {renderToStaticMarkup} from 'react-dom/server';
  import ResonanceChart from './components/stock/resonance-chart';
  import {DecisionOverview} from './components/stock/decision-overview';
  import {buildCdpResonance,hourlyIndicators} from './lib/cdp-resonance';
  export function renderResonance(count) {
   const bars=Array.from({length:count},(_,i)=>{
    const time=new Date(Date.UTC(2026,10,9,1+i)).toISOString();
    return {date:time,startTime:time,endTime:new Date(Date.parse(time)+3600000).toISOString(),
     tradeDate:time.slice(0,10),symbol:'3037',open:600+i,high:603+i,low:598+i,close:602+i,volume:1000};
   });
   const {ma}=hourlyIndicators(bars);
   const model={...buildCdpResonance(null,null),bars,ma,
    availableMa:Object.keys(ma).filter(key=>Number.isFinite(ma[key].at(-1)))};
   return renderToStaticMarkup(createElement(ResonanceChart,{model,zone:null,currentPrice:bars.at(-1).close,onPick(){}}));
  }
  export function renderDecisionScenarios() {
   const bars=[{date:'2026-12-18',open:630,high:676.5,low:589.5,close:633,volume:100000}];
   return renderToStaticMarkup(createElement(DecisionOverview,{data:{id:'3037',market:'上市',bars},variant:'detail'}));
  }
  import {FinancialReportPanel} from './components/stock/financial-report-panel';
  import {StockProfitForecast} from './components/stock/stock-profit-forecast';
  import {fiscalPeriod} from './lib/financial-report';
  import {latestCompletedDate} from './lib/data-integrity';
  export function renderForecastAndReport() {
   const date=latestCompletedDate(),period=fiscalPeriod(Number(date.slice(0,4))-1,4);
   const rates={gross:32,operating:20,net:16};
   const report={symbol:'3037',name:'欣興',market:'TWSE',period,basis:'quarter',
    source:'https://mops.twse.com.tw',rates,comparisonPeriod:null,cumulativeEps:5.75,quarterEps:1.5,
    epsHistory:Array.from({length:4},(_,i)=>({period:period-i,quarter:1.5,cumulative:null})),
    rateHistory:Array.from({length:4},(_,i)=>({period:period-i,rates,changes:null}))};
   const forecast={symbol:'3037',market:'上市',active:false,requestScope:'fixture',pb:1.85,report,shares:1e9,
    daily:{provider:'nas-r2',canonical:true,quoteType:'official-daily',date,close:678.5},
    revenue:[{month:date.slice(0,7),revenue:10e9,yoy:-9.5,cumRevenue:10e9,cumYoy:12.5}],
    bars:[],flows:[],quotes:[],cashFlow:null};
   return {
    forecast:renderToStaticMarkup(createElement(StockProfitForecast,forecast)),
    report:renderToStaticMarkup(createElement(FinancialReportPanel,{report,loading:false})),
   };
  }
  import {StockMarginEstimateCard} from './components/stock/stock-margin-estimate';
  import {StockEtfEvidence} from './components/stock/stock-research-panels';
  export {stockMarginProjection} from './lib/nas-institutional-reader';
  export {publishedMarginEstimate} from './lib/nas-institutional-reader';
  export {yahooAdjustedHistory,alignYahooFactors} from './lib/yahoo-adjusted-history';
  export {stockDisplayView} from './lib/stock-chart-state';
  export const renderMargin=props=>renderToStaticMarkup(createElement(StockMarginEstimateCard,props));
  export const renderEtf=props=>renderToStaticMarkup(createElement(StockEtfEvidence,props));
  import {GooayeHistory} from './components/stock/gooaye-badge';
  import {mentionsForSymbol} from './lib/gooaye-mentions';
  export {loadGooayeMentions} from './lib/gooaye-mentions';
  export function renderGooaye(publication,symbol,date) {
   const data=mentionsForSymbol(publication,symbol,date);
   return renderToStaticMarkup(createElement(GooayeHistory,{data}));
  }
  import RootLayout from './app/layout';
  import {premiumThemeBootstrap} from './preview/premium-theme-policy';
  export {retireBrowserCaches} from './lib/browser-preferences';
  export {readMarketSession,writeMarketSession} from './lib/market-session';
  export {session,signIn,signOut} from './lib/supabase-client';
  export function themeScript(){
   return {html:renderToStaticMarkup(createElement(RootLayout)),script:premiumThemeBootstrap};
  }
  import {ChartStyle} from './components/ui/chart';
  export function chartStyle(id,config){
   return renderToStaticMarkup(createElement(ChartStyle,{id,config}));
  }
  import {PremarketBrief,PremarketOutlook} from './components/stock/premarket-brief';
  import {buildPremarketReport} from './lib/premarket-report';
  import {SmartResultRow} from './components/stock/smart-stock-screener';
  export {parseTaifexPublication,withDayComparison,selectTaifexNight} from './lib/premarket-live';
  export function premarket(report,chips,foreign){
   return {
    preview:renderToStaticMarkup(createElement(PremarketBrief,{report})),
    outlook:renderToStaticMarkup(createElement(PremarketOutlook,{view:buildPremarketReport(report),chips,foreign})),
   };
  }
  export function resultRow(stock,conditions){
   return renderToStaticMarkup(createElement(SmartResultRow,{stock,conditions}));
  }
  import {TodaySentiment} from './components/stock/today-dashboard';
  import {marketBreadth} from './lib/today-dashboard-model';
  export {dashboardSyncState} from './components/stock/today-dashboard';
  export {searchCatalog} from './components/stock/stock-search';
  export {matches,resolve} from './lib/catalog';
  export function sentiment(changes,fear) {
   const breadth=marketBreadth(changes.map(pct=>({close:100,shares:100,pct})));
   return renderToStaticMarkup(createElement(TodaySentiment,{breadth,fear}));
  }
  import {TodayMarketNumbers} from './components/stock/today-dashboard';
  import {IndexMarket,homeOfficialForeign,listedIndexQuote} from './components/stock/index-market';
  export {dashboardMemo} from './lib/screen-market-source';
  export function render(snapshot,chips,tape,official=null) {
   const listed=listedIndexQuote(snapshot,official,chips,tape);
   return {
    headline:renderToStaticMarkup(createElement(TodayMarketNumbers,{
     index:listed,foreign:homeOfficialForeign(chips),quoteDate:snapshot.quoteDate,loadingIndex:!chips,
    })),
    detail:renderToStaticMarkup(createElement(IndexMarket,{snapshot,listed,chips,refresh:0})),
   };
  }
 `, resolveDir: process.cwd(), loader: 'js'},
 bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
 external: ['recharts','react','react/*','react-dom','react-dom/*'], loader: {'.css':'empty'},
 plugins: [{name:'fixture-runtime',setup(plugin) {
  plugin.onResolve({filter:/^cloudflare:workers$/}, () => ({path:'cloudflare:workers',namespace:'fixture'}));
  plugin.onLoad({filter:/.*/,namespace:'fixture'}, () => ({contents:'export const env={}; export function waitUntil(){throw Error("Unexpected background work");}'}));
 }}],
});
const mod = {exports:{}};
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const {render,dashboardMemo} = mod.exports;

const date = '2026-11-30';
const snapshot = {date,quoteDate:date,quotes:[],sectors:[],calendar:[],masterCount:0,shardCount:0};
const chips = {targetTradeDate:date,values:{foreign:34255000000},indices:{TWSE:{date,close:41119.55,change:1811.47}}};

test('both cards show the R2 TAIEX even when the separate market snapshot has no index', () => {
 const {headline,detail}=render(snapshot,chips);
 assert.match(headline, /td-headline">41,119\.55<\/strong><small>大盤 · 11\/30<\/small>/);
 assert.match(headline, /\+1,811\.47 \(\+4\.61%\)/);
 assert.doesNotMatch(headline, /指數資料待更新/);
 assert.match(detail, /41,119\.55/);
 assert.match(detail, /\+1,811\.47/);
});

test('the foreign headline waits for official data and never substitutes the estimated total', () => {
 const pending=render(snapshot).headline;
 assert.match(pending, /指數讀取中/);
 assert.match(pending, /外資（上市官方） <b class="">—/);
 const ready=render(snapshot,chips).headline;
 assert.match(ready, /\+342\.55億/);
 assert.doesNotMatch(pending+ready, /全市場外資估算|328\.13億/);
 assert.match(render(snapshot,{...chips,indices:{},values:{}}).headline, /指數資料待更新/);
 assert.match(render(snapshot,{...chips,values:{foreign:0}}).headline, /0\.00億/);
});

test('a newer intraday quote leads both cards and a missing quote retains the dated R2 close', () => {
 const nextDate='2026-12-01',tape={asOf:nextDate,previous:41119.55,time:'10:15',bars:[
  {date:nextDate+'T10:15:00+08:00',open:41120,high:42010,low:41090,close:42000,volume:0},
 ]};
 const next={...snapshot,date:nextDate,quoteDate:nextDate};
 assert.match(render(next,chips,tape).headline, /42,000\.00<\/strong><small>大盤 · 12\/01/);
 assert.match(render(next,chips,tape).detail, /42,000\.00/);
 assert.match(render(next,chips).headline, /41,119\.55<\/strong><small>大盤 · 11\/30/);
});

test('an explicit dashboard refresh bypasses a warm cache', async () => {
 let requests=0;
 const load=async()=>++requests,usable=value=>value>0;
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable),1);
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable),1);
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable,true),2);
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable),2);
});

test('a late unforced response cannot replace a refreshing request result', async () => {
 const usable=value=>value>0;
 const older=Promise.withResolvers();
 const pending=dashboardMemo('market-chips-race',120,()=>older.promise,usable);
 assert.equal(await dashboardMemo('market-chips-race',120,async()=>2,usable,true),2);
 older.resolve(1);
 await pending;
 assert.equal(await dashboardMemo('market-chips-race',120,async()=>3,usable),2);
});

test('today describes the prevailing side, excludes missing changes and keeps the fear meter tone',()=>{
 const {sentiment}=mod.exports;
 const down=sentiment([-2,-1,-1,1,0,null,undefined,NaN],80);
 assert.match(down,/6\.0 成<\/b>下跌/);
 assert.match(down,/data-tone="fearful".*恐慌/);
 const up=sentiment([1,1,1,-1],25);
 assert.match(up,/7\.5 成<\/b>上漲/);
 assert.match(up,/data-tone="optimistic".*樂觀/);
 assert.match(sentiment([-1,1],50),/data-tone="neutral".*漲跌家數相同/);
 assert.match(sentiment([0],null),/全數平盤/);
 assert.doesNotMatch(sentiment([],null),/成<\/b>|上漲 0/);
});
test('pending index cannot advertise completed sync, optional background reads do not block a ready snapshot',()=>{
 const {dashboardSyncState}=mod.exports;
 assert.deepEqual(dashboardSyncState(true,false,true),{synced:false,syncing:true});
 assert.deepEqual(dashboardSyncState(true,true,false),{synced:true,syncing:false});
 assert.deepEqual(dashboardSyncState(false,false,false),{synced:false,syncing:false});
});
test('stock suggestions are immediately available and merge official names without duplicate symbols',()=>{
 const {searchCatalog,matches,resolve}=mod.exports;
 const initial=searchCatalog([]);
 assert.equal(matches(initial,'台積電')[0].id,'2330');
 assert.equal(resolve(initial,'００５０').id,'0050');
 const merged=searchCatalog([{id:'2330',name:'台積電',fullName:'台灣積體電路製造股份有限公司',market:'上市'}],
  [{symbol:'2330',name:'台積電',market:'TWSE'},{symbol:'9999',market:'TPEx',name:'測試&amp;公司'}]);
 assert.equal(matches(merged,'2330').filter(s=>s.id==='2330').length,1);
 assert.equal(resolve(merged,'臺灣積體電路製造股份有限公司').id,'2330');
 assert.equal(matches(merged,'測試&公司')[0].market,'上櫃');
});

test('compact screen results retain the quote, limit and only matched condition names',()=>{
 const stock={name:'範例股',symbol:'2330',market:'TWSE',price:1100,pct:10,
  truth:{threeRatesUp:true,relativeStrength:true,burger:false},
  date:'2026-12-11',metrics:{availablePriceDays:59,revenueMonth:'2026-11',valuationDate:'2026-12-11'}};
 const row=mod.exports.resultRow(stock,['threeRatesUp','relativeStrength','burger']);
 assert.match(row,/範例股.*2330.*漲停.*上市.*三級火箭.*脫離引力.*1,100.*\+10\.00%/s);
 assert.doesNotMatch(row,/日線歷史|2026-|雙層漢堡/);
 const missing=mod.exports.resultRow({...stock,market:'TPEx',price:null,pct:NaN},[]);
 assert.match(missing,/上櫃/);
 assert.doesNotMatch(missing,/NaN|matrix-buy|matrix-sell|漲停/);
});

test('six premarket tiles keep the actual overnight date, one cutoff and distinct outlook signals',()=>{
 const report={generatedAt:'2026-12-12T23:05:11Z',tradeDate:'2026-12-14',
  night:{date:'2026-12-14',quoteDate:'2026-12-12',quoteTime:'04:59:55',quoteMode:'closed',
   contractMonth:'209912',close:39829,change:110,changePercent:0.28,awaitingUpdate:false,source:'TAIFEX'},
  markets:[['^DJI','道瓊',0,0],['^GSPC','S&P 500',-19.9,-1.61],['^IXIC','那斯達克',71.33,2.39],
   ['^SOX','費城半導體',52.35,4.24],['TSM','台積電 ADR',2.1,2.07],['NVDA','輝達',-2,-1.56]]
   .map(([symbol,name,change,changePercent])=>({symbol,name,date:'2026-12-11',close:1234.56,change,changePercent}))};
 const {preview,outlook}=mod.exports.premarket(report);
 assert.equal(preview.match(/class="pm-kpi"/g)?.length,6);
 assert.match(preview,/12\/11.*1,234\.56.*pm-kpi-move pm-flat.*pm-kpi-change">0\.00<\/span><span class="pm-percent">0\.00%/s);
 assert.match(preview,/pm-kpi-move pm-down.*pm-kpi-change">-19\.90<\/span><span class="pm-percent">-1\.61%/s);
 assert.match(preview,/pm-kpi-move pm-up.*pm-kpi-change">\+71\.33<\/span><span class="pm-percent">\+2\.39%/s);
 assert.match(preview,/台指期夜盤.*12\/12.*39,829.*pm-kpi-move pm-up.*\+110點.*\+0\.28%/s);
 assert.equal(preview.match(/07:05:11/g)?.length,1);
 assert.doesNotMatch(preview,/04:59:55|交易日 2026|最新盤後待更新|NaN|undefined/);
 assert.match(outlook,/今日訊號：震盪觀察.*費半.*\+4\.24%.*台積電 ADR.*\+2\.07%.*39,829.*\+110 點.*\+0\.28%/s);
 const tables=[...outlook.matchAll(/<table class="([^"]+)"[^>]*>(.*?)<\/table>/gs)];
 assert.deepEqual(tables.map(([,name,content])=>[name,content.match(/<th>/g).length,content.match(/<th scope="row"/g).length]),
  [['pm-markets',4,4],['pm-markets',4,5],['pm-ohlc',6,1],['pm-indicators',3,5]]);
 assert.match(outlook,/\^SOX.*輝達.*-1\.56%.*來源：Yahoo Finance・收盤 12\/11/s);
 assert.equal(outlook.match(/<li><strong>.*?（12\/1[12]）/g)?.length,3);
 assert.doesNotMatch(outlook,/外資台指淨未平倉|undefined|NaN/);
});

test('TAIFEX Monday session uses Friday day prices and settlement of the same contract only',()=>{
 const {parseTaifexPublication,withDayComparison,selectTaifexNight}=mod.exports;
 const now=new Date('2026-12-12T00:00:00Z');
 const day={Contract:'TX',ContractMonth:'202612',Date:'20261211',TradingSession:'一般',
  Last:'41,356',SettlementPrice:'41,029',High:'41680',Low:'40034'};
 const {night,days}=parseTaifexPublication([
  {...day,ContractMonth:'202701',Last:45000},{...day,Date:'20261214',Last:44000},day,
  {...day,Date:'20261214',TradingSession:'盤後',Open:'39890',Last:39829,Change:-1200,High:40100,Low:38761}
 ],now,[]);
 const merged=selectTaifexNight({...night,open:null,quoteDate:'2026-12-12'},night,null,now,[]);
 const n=withDayComparison(merged,days,[]);
 assert.deepEqual([n.open,n.dayDate,n.daySettlement,n.dayClose,n.dayHigh,n.dayLow],[39890,'2026-12-11',41029,41356,41680,40034]);
 assert.equal(withDayComparison(merged,days.slice(0,2),[]).dayClose,null);
 assert.equal(withDayComparison(merged,[],[],n).daySettlement,41029);
 const report={night:{...n,contractMonth:'209912'}};
 const chips={targetTradeDate:'2026-12-11',values:{trust:1234000000,total:-560000000,foreignTx:-5000}};
 const {outlook}=mod.exports.premarket(report,chips,{date:'2026-12-11',amount:2345000000});
 assert.match(outlook,/今日訊號：偏空開低.*前盤結算 41,029.*41,356 → 夜盤 39,829.*-1,527 \/ -3\.69%.*38,761–40,100.*40,034–41,680/s);
 assert.match(outlook,/外資現貨.*\+23\.45 億.*投信現貨.*\+12\.34 億.*三大法人合計.*-5\.60 億.*-5,000 口/s);
 const rising={...report.night,daySettlement:null,changePercent:1,change:100,reference:39729};
 assert.match(mod.exports.premarket({night:rising}).outlook,/今日訊號：偏多開高.*前盤結算 —.*官方參考價 39,729/s);
 assert.match(mod.exports.premarket({night:{...rising,awaitingUpdate:true}}).outlook,/今日訊號：夜盤待更新/);
});

test('missing premarket quotes keep the grid and never become neutral returns',()=>{
 const {preview,outlook}=mod.exports.premarket({markets:[]});
 assert.equal(preview.match(/class="pm-kpi"/g)?.length,6);
 assert.match(preview,/待更新/);
 assert.match(outlook,/台指期夜盤報價尚未取得/);
 assert.doesNotMatch(preview+outlook,/NaN|undefined|0\.00%/);
});

test('chart style keeps theme colors as text and rejects markup or invalid CSS tokens',()=>{
 const {chartStyle}=mod.exports;
 const valid={series:{theme:{light:'#112233',dark:'var(--mm-text)'}}};
 const css=chartStyle('chart-1',valid);
 assert.match(css,/--color-series: #112233/);
 assert.match(css,/--color-series: var\(--mm-text\)/);
 assert.equal(chartStyle('chart >',valid),'');
 assert.equal(chartStyle('chart-1',{'invalid;':{color:'red'},bad:{color:'</style>'}}),'');
});

test('the static pre-paint script survives JSX serialization intact',()=>{
 const {html,script}=mod.exports.themeScript();
 assert.ok(html.includes('<script>'+script+'</script>'));
});

test('only preferences persist and retired records are removed without reading old secrets',async t=>{
 const {retireBrowserCaches,signIn,signOut,session,writeMarketSession,readMarketSession}=mod.exports;
 const original=Object.getOwnPropertyDescriptor(globalThis,'window');
 const records=new Map([['stock-lens-supabase-session','old-secret'],['stock-lens-watch','["2330"]'],
  ['stock-lens:view:smart-results','old-result'],['stock-lens-public-cache:test','old-response']]);
 const reads=[],writes=[];
 const store={
  get length(){return records.size;},key:i=>[...records.keys()][i],
  getItem:k=>{reads.push(k);return records.get(k)??null;},removeItem:k=>records.delete(k),
  setItem:(k,v)=>{writes.push(k);records.set(k,v);},
 };
 globalThis.window={localStorage:store,sessionStorage:store,dispatchEvent:()=>{}};
 t.mock.method(globalThis,'fetch',async()=>Response.json({access_token:'fixture',refresh_token:'private',user:{id:'example'}}));
 try{
  retireBrowserCaches();
  assert.deepEqual([...records.keys()],['stock-lens-watch']);
  assert.deepEqual(reads,[]);
  await signIn('user@synthetic.invalid','fixture-password');
  assert.equal(session().access_token,'fixture');
  writeMarketSession('smart-results',[{value:'private'}]);
  writeMarketSession('ranking-query','private');
  writeMarketSession('strategy-market','TWSE');
  writeMarketSession('smart-conditions',['invalid-field']);
  assert.equal(readMarketSession('ranking-query',''),'private');
  await signOut();
  assert.equal(session(),null);
  assert.deepEqual(writes,['stock-lens:view:strategy-market']);
  assert.equal(records.get(writes[0]),'"TWSE"');
 }finally{
  if(original)Object.defineProperty(globalThis,'window',original);
  else delete globalThis.window;
 }
});

test('Gooaye filters before counting, orders by date and renders only substantiated mentions',async()=>{
 const {renderGooaye}=mod.exports;
 const latestEpisode={date:'2026-12-05',episode:'EP720'};
 const entry={...latestEpisode,reason:'<b>reason</b>',quote:'quote',name:'微星',stance:'看多'};
 const example={...entry,stance:'舉例',name:'台光電'};
 const neutral={...entry,name:'台積電',stance:'中立'};
 const publication={latestEpisode,mentions:{
  '2377':[entry],
  '2330':[{...neutral,date:'2026-09-06',episode:'EP690'},example,neutral,
          {...neutral,date:'2026-09-05',episode:'EP689'},{...neutral,date:'2026-12-06'},null],
  '2383':[example],
  '2317':[{...entry,name:'鴻海',stance:'看空'}],
 }};
 const render=symbol=>renderGooaye(publication,symbol,latestEpisode.date);
 const msi=render('2377');
 assert.match(msi,/gooaye-stance bullish.*股癌 EP720 看多.*12\/05/);
 assert.doesNotMatch(msi,/共提及|<b>reason/);
 assert.match(msi,/&lt;b&gt;reason&lt;\/b&gt;/);
 assert.match(msi,/「quote」/);
 const tsmc=render('2330');
 assert.match(tsmc,/gooaye-stance neutral.*共提及 2 次/);
 assert.ok(tsmc.indexOf('<strong>EP720')<tsmc.indexOf('<strong>EP690'));
 assert.doesNotMatch(tsmc,/舉例|EP689|2026-12-06/);
 assert.match(tsmc,/最新一集 EP720（2026-12-05）。/);
 assert.equal(render('2383'),'');
 assert.equal(render('9933'),'');
 assert.match(render('2317'),/gooaye-stance bearish/);
 for(const malformed of [null,{},[],{...publication,latestEpisode:null},{latestEpisode,mentions:{2377:[null,{}]}}]){
  assert.equal(renderGooaye(malformed,'2377',latestEpisode.date),'');
 }
 const {readFile}=await import('node:fs/promises');
 const css=await readFile('components/stock/gooaye-badge.css','utf8');
 assert.match(css,/\.bullish .*--mm-coral/);
 assert.match(css,/\.bearish .*--mm-mint/);
 assert.match(css,/\.neutral .*--mm-secondary/);
});

test('Gooaye read tolerates missing, timed out and invalid JSON, then shares one successful read',async t=>{
 const {loadGooayeMentions}=mod.exports;
 const requests=t.mock.method(globalThis,'fetch',async()=>new Response('bad json',{headers:{'Content-Type':'application/json'}}));
 assert.equal(await loadGooayeMentions('2377'),null);
 requests.mock.mockImplementation(async()=>Response.json({},{status:404}));
 assert.equal(await loadGooayeMentions('2377'),null);
 requests.mock.mockImplementation(async()=>{throw new DOMException('timeout','TimeoutError');});
 assert.equal(await loadGooayeMentions('2377'),null);
 requests.mock.mockImplementation(async()=>Response.json({latestEpisode:{episode:'EP720',date:'2026-12-05'},mentions:{}}));
 await Promise.all([loadGooayeMentions('2377'),loadGooayeMentions('2330')]);
 await loadGooayeMentions('9933');
 assert.equal(requests.mock.callCount(),4);
});

test('3037 adjusted view preserves exchange volume, falls back explicitly on unavailable or stale factors', async()=>{
 const {alignYahooFactors,yahooAdjustedHistory,stockDisplayView}=mod.exports;
 const id='3037',market='上市';
 const raw=['2025-10-01','2025-10-02','2025-10-03'].map(date=>({
  date,symbol:id,market,open:99,high:102,low:98,close:100,volume:123456,source:'NAS R2 / TWSE',
 }));
 const source={id,market,bars:raw};
 const bars=raw.map(bar=>({...bar,volume:123000,source:'Yahoo Finance Chart'}));
 const provider={timestamp:bars.map(b=>Date.parse(b.date)/1000),indicators:{adjclose:[{adjclose:[95,100,100]}]}};
 const vendor={bars,...await yahooAdjustedHistory(provider,bars,id,market)};
 const adjusted=alignYahooFactors(raw,vendor,id,market);
 const view=stockDisplayView(source,{raw,adjusted},'day','adjusted');
 assert.equal(view.priceBasis.mode,'adjusted');
 assert.equal(view.bars[0].close,95);
 assert.equal(view.bars[0].volume,123456);
 assert.equal(raw[0].close,100);
 assert.equal(alignYahooFactors(raw,vendor,'2330',market),null);
 assert.equal(alignYahooFactors(raw,vendor,id,'上櫃'),null);
 assert.equal(alignYahooFactors(raw.map(b=>({...b,close:101})),vendor,id,market),null);
 for(const candidate of [null,adjusted.slice(0,-1),[{...adjusted.at(-1),adjustmentFactor:0}]]){
  const fallback=stockDisplayView(source,{raw,adjusted:candidate},'day','adjusted');
  assert.equal(fallback.priceBasis.mode,'raw');
  assert.equal(fallback.bars.length,3);
  assert.equal(fallback.bars[0].close,100);
 }
});

test('3037 margin accepts a short verified history, distinguishes missing, mismatched and zero balance',()=>{
 const {publishedMarginEstimate,renderMargin}=mod.exports;
 const calendar=['2025-10-01','2025-10-02'],tradeDate=calendar.at(-1);
 const estimate={tradeDate,estMaintenance:166.7,estMarginCost:100,marginBalance:10,loanRatio:0.6,history:[[tradeDate,100,166.7]]};
 const data=publishedMarginEstimate(estimate,'TWSE',calendar);
 assert.deepEqual(data,estimate);
 const html=renderMargin({data,market:'上市'});
 assert.match(html,/166\.7%/);
 assert.match(html,/100\.00 元/);
 assert.equal(publishedMarginEstimate({...estimate,estMarginCost:99},'TWSE',calendar),undefined);
 assert.equal(publishedMarginEstimate(estimate,'TPEx',calendar),undefined);
 assert.match(renderMargin({availability:'missing'}),/融資餘額與進出歷史/);
 assert.match(renderMargin({availability:'invalid'}),/一致性檢查/);
 const zero={...estimate,estMarginCost:null,estMaintenance:null,marginBalance:0,history:[[tradeDate,null,null]]};
 assert.match(renderMargin({data:publishedMarginEstimate(zero,'TWSE',calendar)}),/融資餘額為零/);
});

test('3037 ETF panel distinguishes no pair, single disclosure and verified movement',()=>{
 const {renderEtf}=mod.exports;
 const empty=renderEtf({holdings:null,coverage:{validatedPairs:0}});
 assert.match(empty,/尚缺兩期完整持股資料/);
 assert.doesNotMatch(empty,/<section|etf-stock-change|完整持股比較資料不足/);
 assert.match(renderEtf({holdings:[{etfCode:'0050',date:'2025-10-01',shares:3000}]}),/單期持股/);
 const fund={etfCode:'0050',kind:'passive',sharesDelta:5000,comparable:true,previousDate:'2025-10-01',currentDate:'2025-10-02'};
 const data={present:true,value:{symbol:'3037',validation:{valid:true},funds:[fund]}};
 assert.match(renderEtf({data}),/加碼方向/);
});

test('3037 margin is independent of incomplete institutional periods and cannot cross stock, market or generation',()=>{
 const {stockMarginProjection}=mod.exports;
 const tradeDate='2025-10-03',common={generationId:'latest',unit:'shares',targetTradeDate:tradeDate};
 const index={...common,documentType:'institutional-index',expectedDatesByMarket:{TWSE:[tradeDate]}};
 const marginEstimate={tradeDate,loanRatio:.6,marginBalance:5,estMarginCost:100,estMaintenance:166.7,history:[[tradeDate,100,166.7]]};
 const stock={symbol:'3037',market:'TWSE',periods:[],marginEstimate};
 const shard={...common,market:'TWSE',prefix:'30',count:1,stocks:[stock]};
 const get=patch=>stockMarginProjection(index,{...shard,...patch},'3037','TWSE');
 assert.deepEqual(get({}).marginEstimate,marginEstimate);
 for(const patch of [{market:'TPEx'},{generationId:'old'},{targetTradeDate:'2025-10-02'},{prefix:'23'},{stocks:[{...stock,symbol:'3036'}]}])
  assert.equal(get(patch),null);
 assert.equal(get({stocks:[{...stock,marginEstimate:null}]}).marginAvailability,'missing');
 assert.equal(get({stocks:[{...stock,marginEstimate:{...marginEstimate,history:[]}}]}).marginAvailability,'invalid');
 assert.match(mod.exports.renderEtf({coverage:{comparisonStatus:'no-universe'}}),/尚無可用的 ETF 持股清單/);
});


test('60-minute decision chart uses complete moving averages and displays up to 80 existing bars',()=>{
 const short=mod.exports.renderResonance(50);
 assert.match(short,/MA60 需至少 60 根已完成 K 棒，目前 50 根/);
 assert.match(short,/50 根 \/ 50 根/);
 assert.doesNotMatch(short,/>MA60<\/button>|data-ma="m60"/);

 const first=mod.exports.renderResonance(60);
 assert.match(first,/>MA60<\/button>/);
 assert.match(first,/<circle[^>]*data-ma="m60"/);
 assert.doesNotMatch(first,/MA60 需至少/);

 const long=mod.exports.renderResonance(90);
 assert.match(long,/80 根 \/ 90 根/);
 assert.match(long,/<path[^>]*data-ma="m60"[^>]*d="[^"]*L/);
});

test('decision scenarios retain derived price levels and render each trigger separately from observations',()=>{
 const html=mod.exports.renderDecisionScenarios();
 for(const label of ['多方劇本','震盪劇本','轉弱劇本'])assert.match(html,new RegExp(label));
 assert.equal((html.match(/<dt>觸發條件<\/dt><dd class="scenario-condition">/g)||[]).length,3);
 assert.equal((html.match(/<dt>觀察重點<\/dt><dd class="scenario-observation">/g)||[]).length,3);
 assert.match(html,/class="scenario-condition">收盤站穩 [^<]*676\.5/);
});


test('forecast steps 0–4 use the report KPI card class, including selectable scenarios',()=>{
 const {forecast,report}=mod.exports.renderForecastAndReport();
 const expected=[
  ['營收與 PE 快篩',3],['今年底盤與明年 EPS',7],['Forward PE',3],['PEG 回推',3],['籌碼避雷',5],
 ];
 assert.equal((report.match(/class="fund-kpi"/g)||[]).length,4);
 const steps=[...forecast.matchAll(/<section class="growth-step" data-step="(\d)">(.*?)<\/section>/gs)];
 assert.equal(steps.length,5);
 for(const [index,[title,count]] of expected.entries()){
  const [,step,html]=steps[index];
  assert.equal(Number(step),index);
  assert.ok(html.startsWith('<h3 class="growth-step-title"><span>'+index+'</span>'+title+'</h3>'));
  assert.equal((html.match(/class="fund-kpi"/g)||[]).length,count);
 }
 assert.match(forecast,/<button class="fund-kpi" type="button" aria-pressed="true"><span class="fund-kpi-label">基準/);
 assert.match(forecast,/<strong><span class="green">-9\.50%<\/span><\/strong>/);
 assert.match(forecast,/<strong><span class="red">\+12\.50%<\/span><\/strong>/);
});
