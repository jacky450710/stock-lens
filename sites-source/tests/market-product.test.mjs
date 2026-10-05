import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {bundle,setup,request,history,prices,institutional} from './market-product-fixtures.mjs';

test('cold D1: same official ledger drives 2330 + 6488, all four periods and real ranking',async t=>{
 setup(t);const {GET}=await bundle('app/api/market-flow/route.ts');const j=await history(GET);
 assert.equal(j.historyDays,30);assert.deepEqual(j.marketCoverage,{twse:true,tpex:true});
 const reader=await bundle('lib/institutional-reader.ts');
 for(const id of ['2330','6488']){
  const ready=await reader.readInstitutionalStock(id);assert.equal(ready.days.length,30);assert.equal(ready.tradeDate,j.date);assert.equal(ready.institutionalTradingDates.length,30);
  const enriched=await reader.attachReadyInstitutional({id,bars:[{date:'2026-10-01',close:100,volume:1e6},{date:j.date,close:110,volume:1e6}],chips:[]});
  assert.equal(enriched.flowAnalysis.status,'complete');assert.equal(enriched.flowAnalysis.headline,'價漲 × 法人買超，方向一致');
  for(const period of enriched.flowAnalysis.institutionalPeriods){assert.equal(period.complete,true);const d=ready.days.slice(-period.period);assert.equal(period.total,d.reduce((sum,d)=>sum+d.total,0))}
  const last=ready.days.at(-1);assert.equal(enriched.flowAnalysis.net,last.total);assert.ok(ready.records.length);assert.ok(ready.anomaly.institutionalAnomalyScore!==null);
 }
 const rank=[...globalThis.productDB].find(([k])=>k.startsWith('institutional-anomaly:summary:'))?.[1].data;
 assert.ok(rank.coverage.twse>0);assert.ok(rank.coverage.tpex>0);assert.ok(rank.records.some(r=>r.symbol==='6488'&&r.anomalyScore!==null));
});
test('TWSE success + TPEx failure preserves named heatmap, bubble source and institutional read',async t=>{
 setup(t,{tpex:false});const {GET}=await bundle('app/api/market-flow/route.ts');const r=await GET(request('/api/market-flow?mode=history')),j=await r.json();
 assert.equal(r.status,200);assert.equal(j.tpexCount,0);assert.ok(j.rows.length);assert.ok(j.sectorFrames.some(f=>f.sectors.length));assert.ok(j.warnings.length);
 const heatmap=await bundle('app/api/market-heatmap/route.ts');const h=await (await heatmap.GET(request('/api/market-heatmap?refresh=1&derived=1'))).json();assert.equal(h.stocks.find(s=>s.symbol==='2330').name,'台積電');
 const reader=await bundle('lib/institutional-reader.ts');assert.equal((await reader.readInstitutionalStock('2330')).tradeDate,j.date);assert.equal((await reader.readInstitutionalStock('6488')).days.length,0);
});
test('TPEx company endpoint 403 does not suppress accessible official market endpoints',async t=>{
 setup(t);const base=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(input,options)=>new URL(input).pathname.endsWith('mopsfin_t187ap03_O')?new Response('blocked',{status:403}):base(input,options));
 const {GET}=await bundle('app/api/market-flow/route.ts'),j=await (await GET(request('/api/market-flow?mode=history'))).json();
 assert.deepEqual(j.marketCoverage,{twse:true,tpex:true});assert.equal(j.tpexCount,105);
});
test('saved real TPEx official report reproduces 6488 net amounts without fabricated rows',async t=>{
 setup(t);const {parseTpex}=await bundle('lib/institutional.ts');
 const raw=JSON.parse(await readFile('reports/tpex-proof-20260917.json','utf8')),r=parseTpex(raw).find(r=>r.id==='6488');
 assert.deepEqual([r.date,r.name,r.foreign,r.trust,r.dealer,r.total],['2026-09-17','環球晶',-1795326,-111400,-173661,-2080387]);
});
test('cached stock POST receives shared current institutional days and all periods for both markets',async t=>{
 setup(t);const market=await bundle('app/api/market-flow/route.ts');const data=await history(market.GET);
 const {POST}=await bundle('app/api/stock/route.ts');
 for(const id of ['2330','6488']){
  globalThis.productDB.set('stock:'+id,{data:{id,bars:[{date:'2026-10-01',close:100,volume:1e6},{date:data.date,close:110,volume:1e6}],chips:[],priceDataDate:data.date},updatedAt:Date.now()});
  const r=await POST(new Request('http://local/api/stock?id='+id,{method:'POST'})),j=await r.json();
  assert.equal(r.status,200);assert.equal(j.priceDataDate,j.institutionalDataDate);assert.equal(j.flowAnalysis.status,'complete');assert.ok(j.flowAnalysis.institutionalPeriods.every(p=>p.complete));
 }
});
test('TPEx historical report parser validates pagination, arithmetic and exact actual date',async t=>{
 setup(t);const daily=await bundle('lib/market-daily.ts'),inst=await bundle('lib/institutional.ts');
 const p=prices('20261002',['6488'],true),i=institutional('20261002',['6488'],true);
 assert.equal(daily.parseTpexDaily(p)[0].tradeDate,'2026-10-02');assert.equal(inst.parseTpex(i)[0].total,612);
 i.tables[0].totalCount=2;assert.throws(()=>inst.parseTpex(i),/PAGINATION/);p.tables[0].totalCount=2;assert.equal(daily.parseTpexDaily(p).length,0);
});
test('Cloudflare secret binding is usable even with no process.env proxy key',async t=>{
 const {calls}=setup(t,{tpex:false});globalThis.productEnv={MARKET_SOURCE_PROXY_URL:'https://official-relay.example/source',MARKET_SOURCE_PROXY_ANON_KEY:'test-fixture'};
 const {GET}=await bundle('app/api/market-flow/route.ts'),j=await (await GET(request('/api/market-flow?refresh=1'))).json();
 assert.deepEqual(j.marketCoverage,{twse:true,tpex:true});assert.ok(calls.some(c=>c.u.hostname==='official-relay.example'));
});
test('wrong TPEx date never enters index, bubble rows or ranking',async t=>{
 setup(t,{mismatch:true});const {GET}=await bundle('app/api/market-flow/route.ts'),j=await (await GET(request('/api/market-flow?mode=history'))).json();
 assert.equal(j.marketCoverage.tpex,false);assert.ok(j.rows.every(r=>r.market==='上市'));assert.ok(!globalThis.productDB.has('institutional-history:calendar:TPEx'));
 assert.ok(j.replay.every(day=>day.rows.every(r=>r.priceDataDate===day.date)));
});
test('unconfirmed historical outage remains a calendar hole; no invented 5/10/20/30 totals',async t=>{
 setup(t,{hole:'20260930'});const {GET}=await bundle('app/api/market-flow/route.ts');await history(GET);
 const reader=await bundle('lib/institutional-reader.ts'),enriched=await reader.attachReadyInstitutional({id:'2330',bars:[{date:'2026-10-02',close:100,volume:1e6}],chips:[]});
 assert.equal(enriched.flowAnalysis.complete,true);for(const period of enriched.flowAnalysis.institutionalPeriods)assert.equal(period.complete,false);
 assert.equal(globalThis.productDB.get('institutional-history:calendar:TWSE').data.readyDates,2);
});
test('official holiday is skipped while confirmed trading dates authorize 30-day totals',async t=>{
 setup(t,{closed:'20260930'});const {GET}=await bundle('app/api/market-flow/route.ts');await history(GET);
 const reader=await bundle('lib/institutional-reader.ts'),ready=await reader.readInstitutionalStock('2330');
 assert.equal(ready.institutionalTradingDates.length,30);assert.ok(!ready.institutionalTradingDates.includes('2026-09-30'));
});
test('existing snapshot: cached first paint is zero upstream; force only reloads latest and deduplicates callers',async t=>{
 const {calls}=setup(t,{latency:10});const {GET}=await bundle('app/api/market-flow/route.ts');await history(GET);
 const before=calls.length,writes=globalThis.productWrites;
 const a=await GET(request('/api/market-flow?cached=1'));assert.equal(a.status,200);assert.equal(calls.length,before);
 const h=await GET(request('/api/market-flow?mode=history'));assert.equal(h.status,200);assert.equal(globalThis.productWrites,writes);assert.equal(calls.length,before);
 const [r1,r2]=await Promise.all([GET(request('/api/market-flow?refresh=1')),GET(request('/api/market-flow?refresh=1'))]);
 assert.equal(r1.status,200);assert.equal(r2.status,200);assert.equal(calls.length-before,4);assert.ok(calls.slice(before).every(c=>c.u.searchParams.get('date').replaceAll('/','')==='20261002'));
 const reader=await bundle('lib/institutional-reader.ts');assert.equal((await reader.readInstitutionalStock('2330')).days.length,30);
});
test('stale snapshot is immediately available with truthful date and revalidation marker',async t=>{
 setup(t);const {GET}=await bundle('app/api/market-flow/route.ts');const j=await (await GET(request('/api/market-flow'))).json();
 t.mock.timers.tick(300001);const before=globalThis.productWrites;
 const r=await GET(request('/api/market-flow?cached=1')),cached=await r.json();assert.equal(cached.date,j.date);assert.equal(cached.checkedAt,j.checkedAt);assert.equal(cached.needsRevalidation,true);assert.equal(globalThis.productWrites,before);
});
test('history dates fetch safely in parallel, never one full-market query per stock',async t=>{
 const tracker=setup(t,{latency:10});const {GET}=await bundle('app/api/market-flow/route.ts');await GET(request('/api/market-flow'));const before=tracker.calls.length;
 await GET(request('/api/market-flow?mode=history'));assert.equal(tracker.calls.length-before,16);assert.ok(tracker.maxActive()>=8);assert.ok(!tracker.calls.some(c=>c.u.hostname.includes('finmind')));
});
await build({entryPoints:['components/stock/market-heatmap.tsx','components/stock/fund-flow-map.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',outdir:'tests/.product-ui',jsx:'automatic'});
const {MarketHeatmap}=await import('./.product-ui/market-heatmap.js');
const {FundFlowMap}=await import('./.product-ui/fund-flow-map.js');
test('rendered heatmap prioritizes company name and bubbles render with only one verified session',()=>{
 const stock={symbol:'2330',name:'台積電',turnoverValue:5e10,changePercent:1,primarySector:'半導體',theme:'晶圓代工',classificationConfidence:'High'};
 const heat=renderToStaticMarkup(createElement(MarketHeatmap,{snapshot:{stocks:[stock],dataDate:'2026-10-02',checkedAt:'2026-10-02T12:00:00Z'},onPick:()=>{}}));
 assert.ok(heat.includes('<strong>台積電</strong>'));assert.ok(heat.indexOf('<strong>台積電</strong>')<heat.indexOf('<b>2330</b>'));
 const row={id:'2330',name:'台積電',industry:'其他／待分類',classificationConfidence:'Low',foreign:100,trust:200,dealer:300,total:600,close:100,volume:1e6,turnover:1e8};
 const bubbles=renderToStaticMarkup(createElement(FundFlowMap,{days:[],rows:[row],date:'2026-10-02',source:'TWSE（TPEx 未取得）',fetchedAt:'2026-10-02T12:00:00Z',onPick:()=>{}}));
 assert.ok(bubbles.includes('class="fund-bubble'));assert.ok(bubbles.includes('top:50%'));assert.ok(!bubbles.includes('NaN'));assert.ok(bubbles.includes('TPEx 未取得'));
});
