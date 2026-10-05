import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {loadTS} from './load-ts.mjs';
const {taipeiTradingCandidates,latestValidTradingDay,marketSnapshotFresh,completeMarketDay}=await loadTS('lib/latest-trading-day.ts');
const {parseTwseMiIndex,parseTpexDaily}=await loadTS('lib/market-daily.ts');
const {mergeMarketHistory}=await loadTS('lib/market-flow-view.ts');

test('Asia/Taipei midnight, pre-close and weekends select only closed candidate sessions',()=>{
  assert.equal(taipeiTradingCandidates(2,Date.parse('2026-10-01T16:01:00Z'))[0],'2026-10-01');
  assert.equal(taipeiTradingCandidates(2,Date.parse('2026-10-02T03:00:00Z'))[0],'2026-10-01');
  assert.equal(taipeiTradingCandidates(2,Date.parse('2026-10-02T08:00:00Z'))[0],'2026-10-02');
  assert.equal(taipeiTradingCandidates(7,Date.parse('2026-10-04T12:00:00Z'))[0],'2026-10-02');
  assert.ok(taipeiTradingCandidates().every(d=>![0,6].includes(new Date(d).getUTCDay())));
});
test('official absence, holidays and long closures fall back beyond twelve days',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-10-02T12:00:00Z')});
  const hit=await latestValidTradingDay(async d=>({date:d,complete:d==='20260910'}),(r,d)=>r.complete&&r.date===d.replaceAll('-',''));
  assert.equal(hit.date,'2026-09-10');
});
test('snapshots expire by official checkedAt; legacy and future checks are not fresh',()=>{
  const now=Date.now(),data={checkedAt:new Date(now-299999).toISOString(),dateValidation:'official-complete-v1'};
  assert.equal(marketSnapshotFresh(data,now),true);
  assert.equal(marketSnapshotFresh(data,now+2),false);
  assert.equal(marketSnapshotFresh({...data,dateValidation:undefined},now),false);
  assert.equal(marketSnapshotFresh({...data,checkedAt:new Date(now+1).toISOString()},now),false);
});
test('TWSE rejects missing/mismatched official dates despite price rows',()=>{
  const payload={stat:'OK',date:'20260930',tables:[{fields:['證券代號','收盤價','成交金額','成交股數','漲跌價差'],data:[['2330','100','1000','10','1']]}]};
  assert.equal(parseTwseMiIndex(payload,'20261002').length,0);
  assert.equal(parseTwseMiIndex({...payload,date:undefined},'20261002').length,0);
  assert.equal(parseTwseMiIndex(payload,'20260930')[0].tradeDate,'2026-09-30');
});
test('TPEx historical quotes require complete pagination and preserve official ROC date',()=>{
  const raw={stat:'ok',date:'115/10/02',tables:[{fields:['代號','收盤','漲跌','成交股數','成交金額'],totalCount:1,data:[['3000','100','1','10','1000']]}]};
  assert.equal(parseTpexDaily(raw)[0].tradeDate,'2026-10-02');
  raw.tables[0].totalCount=2;assert.deepEqual(parseTpexDaily(raw),[]);
});
// Bundle real routes and parsers, replacing persistence only. Never contact production.
let bundleSequence=0;
async function route(path){
  const result=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{
    name:'test-persistence',setup(b){
      // Persistence is mocked here; distributed lease behavior is tested with real D1 separately.
      b.onResolve({filter:/market-refresh-lock$/},()=>({path:'lock',namespace:'lock-fixture'}));
      b.onLoad({filter:/.*/,namespace:'lock-fixture'},()=>({contents:`export async function acquireMarketRefreshLock(){const state=globalThis.marketTest||globalThis.bootstrapDB;if(state.testLease)return null;state.testLease=true;return {async renew(){return true},async release(){state.testLease=false}}}`}));
      b.onResolve({filter:/server-snapshot$/},()=>({path:'snapshot',namespace:'test'}));
      b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`
        export async function readSnapshot(key){return globalThis.marketTest.snapshots.get(key)||null}
        export async function writeSnapshot(key,data,dataDate){globalThis.marketTest.writes.push({key,data});globalThis.marketTest.snapshots.set(key,{data,dataDate,updatedAt:Date.now()})}
        export async function snapshotKeys(){return []}
      `}));
    }
  }]});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text+'\n// isolated fixture '+(++bundleSequence)).toString('base64'));
}
const fields=['證券代號','證券名稱','外陸資買賣超股數(不含外資自營商)','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'];
const prices=['證券代號','證券名稱','收盤價','成交股數','成交金額','漲跌價差'];
const ids=market=>Array.from({length:105},(_,i)=>String((market==='TWSE'?2000:3000)+i));
const twse=d=>({stat:'OK',date:d,fields,data:ids('TWSE').map(id=>[id,id,'100','200','300','600'])});
const quotes=d=>({stat:'OK',date:d,tables:[{fields:prices,data:ids('TWSE').map(id=>[id,id,'100','1000','100000','1'])}]});
const tpQuotes=d=>ids('TPEx').map(id=>({Date:d,Code:id,Close:'100',Change:'1',TradingShares:'1000',TransactionAmount:'100000'}));
const tpInst=d=>ids('TPEx').map(id=>({Date:d,Code:id,'ForeignInvestors-Difference':'100','InvestmentTrust-Difference':'200','Dealers-Difference':'300',TotalDifference:'600'}));
function setup(t,{complete='20261002',priceDate=complete,instDate=complete,fail=false,wrongTwse=false,historicalQuotes=false}={}){
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-10-02T12:00:00Z')});
  t.mock.method(console,'error',()=>{});
  const state=globalThis.marketTest={snapshots:new Map(),writes:[],calls:[]};
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const u=new URL(input);state.calls.push({url:u.toString(),cache:options?.cache});
    if(fail)throw Error('source offline');
    let data;
    if(u.pathname.endsWith('t187ap03_L'))data=ids('TWSE').map(id=>({'公司代號':id}));
    else if(u.pathname.endsWith('mopsfin_t187ap03_O'))data=ids('TPEx').map(id=>({'公司代號':id}));
    else if(u.pathname.endsWith('tpex_mainboard_daily_close_quotes'))data=tpQuotes(priceDate);
    else if(u.pathname.endsWith('tpex_3insti_daily_trading'))data=tpInst(instDate);
    else if(u.pathname.endsWith('dailyQuotes')&&historicalQuotes&&u.searchParams.get('date').replaceAll('/','')===complete)data={stat:'ok',date:complete,tables:[{fields:['代號','收盤','漲跌','成交股數','成交金額'],totalCount:105,data:ids('TPEx').map(id=>[id,'100','1','1000','100000'])}]};
    else if(u.pathname.endsWith('dailyQuotes')&&!historicalQuotes)data=tpQuotes(priceDate);
    else if(u.pathname.endsWith('dailyTrade'))data=tpInst(instDate);
    else if(u.pathname.endsWith('MI_INDEX'))data=u.searchParams.get('date')===complete?quotes(wrongTwse?'20260930':complete):{stat:'no data'};
    else if(u.pathname.endsWith('T86'))data=u.searchParams.get('date')===complete?twse(complete):{stat:'no data'};
    else throw Error('historical source unavailable');
    return Response.json(data);
  });
  return state;
}
test('API selects common complete official day; force bypasses DB and memory',async t=>{
  const state=setup(t),{GET}=await route('app/api/market-flow/route.ts');
  let r=await GET(new Request('http://local/api/market-flow?refresh=1'));
  assert.equal(r.status,200);const j=await r.json();
  assert.equal(j.date,'2026-10-02');assert.equal(j.institutionalDate,j.date);assert.equal(j.tpexDate,j.date);
  assert.equal(j.twseCount,105);assert.equal(j.tpexCount,105);assert.ok(j.rows.every(row=>row.tradeDate===j.date));
  const first=state.calls.length;
  r=await GET(new Request('http://local/api/market-flow'));assert.equal(r.status,200);assert.equal(state.calls.length,first);
  r=await GET(new Request('http://local/api/market-flow?refresh=1'));assert.equal(r.status,200);assert.ok(state.calls.length>first);
  assert.equal(r.headers.get('cache-control'),'no-store');assert.ok(state.calls.every(c=>c.cache==='no-store'));
});
test('incomplete publication returns prior official day, never system today',async t=>{
  setup(t,{complete:'20260930'});const {GET}=await route('app/api/market-flow/route.ts');
  const r=await GET(new Request('http://local/api/market-flow?refresh=1'));
  assert.equal(r.status,200);assert.equal((await r.json()).date,'2026-09-30');
});
test('expired DB snapshot triggers official fetch on ordinary request',async t=>{
  const state=setup(t),{GET}=await route('app/api/market-flow/route.ts');
  await GET(new Request('http://local/api/market-flow?refresh=1'));
  t.mock.timers.tick(300001);
  const n=state.calls.length,r=await GET(new Request('http://local/api/market-flow'));
  assert.equal(r.status,200);assert.equal((await r.json()).date,'2026-10-02');assert.ok(state.calls.length>n);
});
for(const scenario of [{name:'TWSE actual date differs',wrongTwse:true},{name:'TPEx price/institutional dates differ',instDate:'20260930'},{name:'all sources fail',fail:true}]){
  test(`${scenario.name}: no fake date or snapshot overwrite`,async t=>{
    const state=setup(t,scenario),saved={date:'2026-09-30',checkedAt:'2026-09-30T11:07:34Z'};
    state.snapshots.set('last-valid',{data:saved});
    const {GET}=await route('app/api/market-flow/route.ts'),r=await GET(new Request('http://local/api/market-flow?refresh=1'));
    if(scenario.fail){assert.equal(r.status,503);assert.ok(state.writes.every(w=>w.key==='market:company-metadata:v1'||w.key.startsWith('market-session-attempt:v1:')||w.key.startsWith('market-datasets:')));assert.ok(!state.writes.some(w=>w.key.startsWith('market-session:official-v1:')||w.key.startsWith('market-quotes:latest:')));}
    else {assert.equal(r.status,200);const j=await r.json();assert.ok(j.warnings.length);assert.ok(j.rows.every(row=>row.tradeDate===j.date));assert.equal(scenario.wrongTwse?j.twseCount:j.tpexCount,0);}
    assert.equal(state.snapshots.get('last-valid').data,saved);
  });
}
test('direct heatmap force obtains official data and preserves source checkedAt',async t=>{
  const state=setup(t),{GET}=await route('app/api/market-heatmap/route.ts');
  const r=await GET(new Request('http://local/api/market-heatmap?refresh=1'));
  assert.equal(r.status,200);const j=await r.json();assert.equal(j.dataDate,'2026-10-02');assert.equal(j.count,210);
  assert.ok(state.calls.some(c=>c.url.includes('MI_INDEX')));
  assert.equal(j.checkedAt,state.writes.find(w=>w.key.startsWith('market-flow:')).data.checkedAt);
});
test('TPEx price publication ahead of institutional publication fetches prior dated quotes',async t=>{
  setup(t,{complete:'20260930',priceDate:'20261002',historicalQuotes:true});const {GET}=await route('app/api/market-flow/route.ts');
  const r=await GET(new Request('http://local/api/market-flow?refresh=1'));
  assert.equal(r.status,200);const j=await r.json();assert.equal(j.date,'2026-09-30');assert.ok(j.rows.every(row=>row.tradeDate===j.date));
});
test('incomplete, duplicate and invalid quote datasets cannot commit',()=>{
  const date='2026-10-02',r=Array.from({length:105},(_,i)=>({id:String(i),date,close:100,volume:10,turnoverValue:1000,change:1}));
  const data={twDaily:{payload:{stat:'OK',date:'20261002'},rows:r},t86:{stat:'OK',date:'20261002'},twInstitutional:r,tpexDaily:r,tpexInstitutional:r};
  assert.equal(completeMarketDay(data,date),true);
  assert.equal(completeMarketDay({...data,tpexDaily:r.slice(0,100)},date),false);
  assert.equal(completeMarketDay({...data,tpexDaily:[...r.slice(0,-1),r[0]]},date),false);
  assert.equal(completeMarketDay({...data,tpexDaily:r.map(row=>({...row,close:null}))},date),false);
});
test('history/localStorage merges retain actual summary identity and reject another day',()=>{
  const summary={date:'2026-10-02',marketDate:'2026-10-02',checkedAt:'2026-10-02T12:00:00Z',rows:[{id:'2330'}],historyComplete:false};
  const history={date:'2026-10-02',checkedAt:'2026-09-30T11:07:34Z',rows:[{id:'3000'}],historyComplete:true,sectorFrames:[1,2]};
  const j=mergeMarketHistory(summary,history);assert.equal(j.checkedAt,summary.checkedAt);assert.equal(j.rows,summary.rows);assert.equal(j.historyComplete,true);
  assert.equal(mergeMarketHistory(summary,{...history,date:'2026-09-30'}),summary);
});
test('forced frontend summary discards even same-day old history',()=>{
  const source=readFileSync('components/stock/market-hub.tsx','utf8');
  const start=source.indexOf('  function saveSummary('),end=source.indexOf('  async function load(',start);
  const fn=source.slice(start,end).replace('j: any','j');
  const old={date:'2026-10-02',historyComplete:true,replay:['old']},fresh={date:'2026-10-02',historyComplete:false,replay:['fresh']};
  let result;const flowRef={current:old};
  const save=new Function('flowRef','setFlow','lastCheck','localStorage','mergeMarketHistory',fn+';return saveSummary;')(flowRef,j=>{result=j},{current:0},{setItem(){}},mergeMarketHistory);
  save(fresh,true);assert.equal(result,fresh);assert.deepEqual(result.replay,['fresh']);
});
