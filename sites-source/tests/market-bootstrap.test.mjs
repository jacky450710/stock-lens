import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
let bundleSequence=0;
async function route(path){
 const r=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'D1',setup(b){
 // Persistence is mocked here; distributed lease behavior is tested with real D1 separately.
      b.onResolve({filter:/market-refresh-lock$/},()=>({path:'lock',namespace:'lock-fixture'}));
      b.onLoad({filter:/.*/,namespace:'lock-fixture'},()=>({contents:`export async function acquireMarketRefreshLock(){const state=globalThis.marketTest||globalThis.bootstrapDB;if(state.testLease)return null;state.testLease=true;return {async renew(){return true},async release(){state.testLease=false}}}`}));
      b.onResolve({filter:/server-snapshot$/},()=>({path:'db',namespace:'test'}));
 b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function readSnapshot(k){return globalThis.bootstrapDB.get(k)||null} export async function writeSnapshot(k,data,dataDate){globalThis.bootstrapDB.set(k,{data,dataDate,updatedAt:Date.now()})} export async function snapshotKeys(p){return [...globalThis.bootstrapDB.keys()].filter(k=>k.startsWith(p))}`}));
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'env'}));b.onLoad({filter:/.*/,namespace:'env'},()=>({contents:'export const env={};'}));
 }}]});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text+'\n// isolated fixture '+(++bundleSequence)).toString('base64'));
}
const ids=Array.from({length:105},(_,i)=>String(2300+i));
const inst=d=>({stat:'OK',date:d,fields:['證券代號','證券名稱','外陸資買賣超股數(不含外資自營商)','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'],data:ids.map(id=>[id,id,String(100+Number(d.slice(-2))),String(200+2*Number(d.slice(-2))),String(300+3*Number(d.slice(-2))),String(600+6*Number(d.slice(-2)))])});
const daily=d=>({stat:'OK',date:d,tables:[{fields:['證券代號','證券名稱','收盤價','成交股數','成交金額','漲跌價差'],data:ids.map(id=>[id,id,String(100+Number(d.slice(-2))),'1000000','100000000','1'])}]});
const tpPrice=d=>({stat:'ok',date:d,tables:[{fields:['代號','收盤','漲跌','成交股數','成交金額'],totalCount:105,data:ids.map(id=>[String(Number(id)+1000),'100','1','1000000','100000000'])}]});
const tpInst=d=>ids.map(id=>({Date:d,Code:String(Number(id)+1000),'ForeignInvestors-Difference':'100','InvestmentTrust-Difference':'200','Dealers-Difference':'300',TotalDifference:'600'}));
function setup(t,{proxy=false,mismatch=false,offline=false}={}){
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-10-02T12:00:00Z')});t.mock.method(console,'error',()=>{});globalThis.bootstrapDB=new Map();
 const old=process.env.MARKET_SOURCE_PROXY_ANON_KEY;if(proxy)process.env.MARKET_SOURCE_PROXY_ANON_KEY='fixture-value';else delete process.env.MARKET_SOURCE_PROXY_ANON_KEY;
 t.after(()=>{if(old===undefined)delete process.env.MARKET_SOURCE_PROXY_ANON_KEY;else process.env.MARKET_SOURCE_PROXY_ANON_KEY=old});
 const calls=[];t.mock.method(globalThis,'fetch',async(input,options)=>{
 const u=new URL(input),d=(u.searchParams.get('date')||'20261002').replaceAll('/','').replaceAll('-','');calls.push({u,options});if(offline)throw Error('offline');
 if(u.hostname.endsWith('supabase.co')){const kind=u.searchParams.get('kind');return Response.json(kind==='tpex-prices'?tpPrice(d):kind==='tpex-institutional'?tpInst(d):[]);}
 if(u.hostname.includes('tpex'))return mismatch?Response.json(u.pathname.endsWith('dailyQuotes')?tpPrice('20260930'):u.pathname.endsWith('dailyTrade')?tpInst('20260930'):[]):new Response('blocked',{status:403});
 if(u.pathname.endsWith('MI_INDEX'))return Response.json(daily(d));if(u.pathname.endsWith('T86'))return Response.json(inst(d));return Response.json({error:'metadata failed'},{status:503});
 });return calls;
}
test('empty D1 and TPEx 403 initialize truthful TWSE snapshot and heatmap',async t=>{
 setup(t);const {GET}=await route('app/api/market-heatmap/route.ts'),r=await GET(new Request('http://local/api/market-heatmap?refresh=1'));assert.equal(r.status,200);const j=await r.json();
 assert.equal(j.dataDate,'2026-10-02');assert.equal(j.count,105);assert.deepEqual(j.marketCoverage,{twse:true,tpex:false});assert.ok(j.warnings.length);
 assert.ok(j.sourceDiagnostics.some(s=>s.includes('tpex.org.tw')&&s.includes('HTTP_403')));assert.ok([...globalThis.bootstrapDB.keys()].some(k=>k.startsWith('market-flow:summary')));
});
test('TPEx mismatched date is excluded, never merged with TWSE',async t=>{
 setup(t,{mismatch:true});const {GET}=await route('app/api/market-flow/route.ts'),r=await GET(new Request('http://local/api/market-flow?refresh=1')),j=await r.json();
 assert.equal(r.status,200);assert.equal(j.tpexCount,0);assert.equal(j.tpexDate,null);assert.ok(j.rows.every(r=>r.tradeDate===j.date));
});
test('official proxy fallback restores both markets with TPEx referer',async t=>{
 const calls=setup(t,{proxy:true});const {GET}=await route('app/api/market-flow/route.ts'),r=await GET(new Request('http://local/api/market-flow?refresh=1')),j=await r.json();
 assert.equal(r.status,200);assert.deepEqual(j.marketCoverage,{twse:true,tpex:true});assert.equal(j.tpexCount,105);assert.equal(j.date,j.tpexDate);
 assert.ok(calls.filter(c=>c.u.hostname.includes('tpex')).every(c=>c.options.headers.Referer==='https://www.tpex.org.tw/'));assert.ok(calls.some(c=>c.u.searchParams.get('kind')==='tpex-prices'));
});
test('cold history resumes bounded batches and creates star map plus ranking using dated prices',async t=>{
 setup(t);const {GET}=await route('app/api/market-flow/route.ts');let j;
 for(let i=0;i<8;i++){const r=await GET(new Request('http://local/api/market-flow?mode=history'));assert.equal(r.status,200);j=await r.json();if(j.historyDays>=21)break;}
 assert.equal(j.historyDays,21);assert.equal(j.historyComplete,true);
 const star=globalThis.bootstrapDB.get('star-map:complete:v1')?.data;assert.ok(star?.rows.length);assert.equal(star.date,j.date);
 const rank=[...globalThis.bootstrapDB].find(([k])=>k.startsWith('institutional-anomaly:summary:'))?.[1].data;assert.ok(rank.records.length);assert.equal(rank.coverage.sessions,21);assert.ok(rank.coverage.eligible>0);
 const sessions=[...globalThis.bootstrapDB].filter(([k])=>k.startsWith('market-session:'));assert.equal(sessions.length,21);assert.ok(sessions.every(([,s])=>s.data.twDaily.rows.every(r=>r.tradeDate===s.data.date)));
 assert.notEqual(sessions[0][1].data.twDaily.rows[0].close,sessions[1][1].data.twDaily.rows[0].close);
});
test('all source failure does not overwrite any previous valid snapshot',async t=>{
 setup(t,{offline:true});globalThis.bootstrapDB.set('previous',{data:{date:'2026-09-30'}});const {GET}=await route('app/api/market-flow/route.ts');
 assert.equal((await GET(new Request('http://local/api/market-flow?refresh=1'))).status,503);assert.ok(![...globalThis.bootstrapDB.keys()].some(k=>k.startsWith('market-flow:')||k.startsWith('market-session:')));
});
test('star-map API renders available data before ten-day history is ready',async t=>{
 setup(t);const {GET}=await route('app/api/star-map/route.ts');
 const first=await GET(new Request('http://local/api/star-map'));assert.equal(first.status,200);
 const j=await first.json();assert.equal(j.date,'2026-10-02');assert.ok(j.rows.length);assert.equal(j.accelerationReady,false);
});
test('ranking API bootstraps empty D1 without per-stock FinMind requests',async t=>{
 const calls=setup(t);const {GET}=await route('app/api/institutional-anomaly/route.ts');let j;
 for(let i=0;i<8;i++){const r=await GET(new Request('http://local/api/institutional-anomaly'));assert.equal(r.status,200);j=await r.json();if(j.coverage.sessions>=21)break;}
 assert.equal(j.coverage.sessions,21);assert.ok(j.coverage.eligible>0);assert.ok(j.records.length);
 assert.ok(!calls.some(c=>c.u.hostname.includes('finmind')));
});
