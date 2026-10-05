import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {bundle,setup,request,history,prices,institutional} from './market-product-fixtures.mjs';

test('1/5/10/20 API windows, raw inputs and the same stock X/Y actually change without upstream fetch',async t=>{
 const {calls}=setup(t);const {GET}=await bundle('app/api/market-flow/route.ts');await history(GET);
 // Reproduce production: new summary generation, ready calendar, no frames.
 const summary=await (await GET(request('/api/market-flow?refresh=1'))).json();assert.equal(summary.historyTargetReached,true);assert.equal(summary.sectorFrames.length,0);
 const before=calls.length,views=[];for(const period of [1,5,10,20]){const r=await GET(request(`/api/market-flow?cached=1&period=${period}&investor=total`));assert.equal(r.status,200);const j=await r.json();assert.equal(j.period,period);assert.equal(j.windows.twse.current.length,period);assert.equal(j.windows.twse.previous.length,Math.min(period,10));views.push(j)}
 for(let i=0;i<3;i++){
  const a=views[i].points.find(p=>p.id==='2330'),b=views[i+1].points.find(p=>p.id==='2330');assert.ok(a&&b);assert.notDeepEqual([a.strength,a.acceleration],[b.strength,b.acceleration]);assert.notDeepEqual([a.x,a.y],[b.x,b.y]);
  assert.notDeepEqual(views[i].sectors.map(s=>[s.x,s.y]),views[i+1].sectors.map(s=>[s.x,s.y]));
 }
 assert.equal(calls.length,before);assert.ok(views.every(j=>j.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))));
});
test('post-close quotes publish today while institutional remains pending; previous full flow is never date-mixed',async t=>{
 setup(t,{tpex:false,now:'2026-10-05T05:45:00Z'});const original=globalThis.fetch;let pending=false;
 t.mock.method(globalThis,'fetch',async(input,opts)=>{const u=new URL(input);if(pending&&u.pathname.endsWith('T86')&&u.searchParams.get('date')==='20261005')return Response.json({stat:'很抱歉，沒有符合條件的資料!'});return original(input,opts)});
 const {GET}=await bundle('app/api/market-flow/route.ts');const saved=await (await GET(request('/api/market-flow?refresh=1'))).json();assert.equal(saved.date,'2026-10-05');
 // Use a genuinely previous validated ledger/summary, not a relabeled daily row.
 const {refreshMarketSnapshot}=await bundle('app/api/market-flow/route.ts');
 globalThis.productDB.clear();pending=true;
 const prior=await (await refreshMarketSnapshot(request('/api/market-flow?refresh=1'),{targetDate:'2026-10-02'})).json();assert.equal(prior.date,'2026-10-02');
 const j=await (await GET(request('/api/market-flow?refresh=1'))).json();assert.equal(j.refreshStatus,'QUOTES_READY');assert.equal(j.quoteDate,'2026-10-05');assert.equal(j.date,'2026-10-02');assert.equal(j.datasetStatus.twse.quotes.status,'COMPLETE');assert.equal(j.datasetStatus.twse.institutional.status,'WAITING_PUBLICATION');assert.ok(j.rows.every(r=>r.tradeDate==='2026-10-02'));
 const heatmap=await bundle('app/api/market-heatmap/route.ts');const h=await (await heatmap.GET(request('/api/market-heatmap?cached=1'))).json();assert.equal(h.dataDate,'2026-10-05');assert.equal(h.institutionalDate,null);assert.deepEqual(h.marketCoverage,{twse:true,tpex:false});assert.equal(globalThis.productLease,null);
});
test('empty D1 can publish current official quotes with no complete institutional day',async t=>{
 setup(t,{tpex:false,now:'2026-10-05T05:45:00Z'});const base=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(input,opts)=>new URL(input).pathname.endsWith('T86')?Response.json({stat:'很抱歉，沒有符合條件的資料!'}):base(input,opts));
 const {refreshMarketSnapshot,GET}=await bundle('app/api/market-flow/route.ts');const r=await refreshMarketSnapshot(request('/api/market-flow?refresh=1'),{targetDate:'2026-10-05'});const j=await r.json();assert.equal(r.status,200);assert.equal(j.status,'QUOTES_READY');assert.equal(j.quoteDate,'2026-10-05');assert.equal(j.rows.length,0);assert.equal(j.date,undefined);
 const q=await (await GET(request('/api/market-flow?cached=1&quotes=1'))).json();assert.equal(q.date,'2026-10-05');assert.ok(q.rows.length>100);assert.ok(!globalThis.productDB.has('market-session:official-v1:2026-10-05'));assert.equal(globalThis.productLease,null);
});
test('today complete TWSE is immediately readable even with TPEx failure; lease releases',async t=>{
 setup(t,{tpex:false,now:'2026-10-05T05:45:00Z'});const {GET}=await bundle('app/api/market-flow/route.ts');const j=await (await GET(request('/api/market-flow?refresh=1'))).json();assert.equal(j.date,'2026-10-05');assert.deepEqual(j.marketCoverage,{twse:true,tpex:false});assert.equal(j.datasetStatus.twse.institutional.status,'COMPLETE');
 const cached=await (await GET(request('/api/market-flow?cached=1'))).json();assert.equal(cached.date,j.date);assert.equal(cached.officialRevision,j.officialRevision);assert.equal(globalThis.productLease,null);
});
test('no pre-close today quote publication and no mismatch may masquerade as today',async t=>{
 setup(t,{now:'2026-10-05T05:29:00Z'});const {publishOfficialQuotes,readLatestOfficialQuotes}=await bundle('lib/market-quote-snapshot.ts');const {parseTwseMiIndex}=await bundle('lib/market-daily.ts');assert.equal(await publishOfficialQuotes('twse','2026-10-05',parseTwseMiIndex(prices('20261005'),'20261005')),false);assert.equal(await readLatestOfficialQuotes(),null);
 t.mock.timers.tick(120_000);assert.equal(await publishOfficialQuotes('twse','2026-10-05',parseTwseMiIndex(prices('20261002'),'20261002')),false);assert.equal(await readLatestOfficialQuotes(),null);
});
test('quote revision invalidates a same-day heatmap cache and never overwrites today with older prices',async t=>{
 setup(t,{tpex:false,now:'2026-10-05T05:45:00Z'});const {GET}=await bundle('app/api/market-flow/route.ts');await GET(request('/api/market-flow?refresh=1'));const heatmap=await bundle('app/api/market-heatmap/route.ts');const first=await (await heatmap.GET(request('/api/market-heatmap?cached=1'))).json();
 const {publishOfficialQuotes}=await bundle('lib/market-quote-snapshot.ts'),{parseTwseMiIndex}=await bundle('lib/market-daily.ts');t.mock.timers.tick(1000);const raw=prices('20261005');raw.tables[0].data[0][2]='120';await publishOfficialQuotes('twse','2026-10-05',parseTwseMiIndex(raw,'20261005'));const next=await (await heatmap.GET(request('/api/market-heatmap?cached=1'))).json();assert.notEqual(first.quoteRevision,next.quoteRevision);assert.equal(next.stocks.find(s=>s.symbol==='2330').close,120);
 await publishOfficialQuotes('twse','2026-10-02',parseTwseMiIndex(prices('20261002'),'20261002'));assert.equal((await (await heatmap.GET(request('/api/market-heatmap?cached=1'))).json()).dataDate,'2026-10-05');
});
test('both markets independently publish quote status; mismatched institutional date never completes a market',async t=>{
 setup(t,{mismatch:true,now:'2026-10-05T05:45:00Z'});const {GET}=await bundle('app/api/market-flow/route.ts');const j=await (await GET(request('/api/market-flow?refresh=1'))).json();assert.equal(j.date,'2026-10-05');assert.equal(j.marketCoverage.twse,true);assert.equal(j.marketCoverage.tpex,false);assert.notEqual(j.datasetStatus.tpex.institutional.status,'COMPLETE');assert.equal(j.datasetStatus.twse.complete,true);assert.equal(globalThis.productLease,null);
});
test('period wiring uses API params and manual refresh cannot launch a competing historical job',async()=>{
 const hub=await readFile('components/stock/market-hub.tsx','utf8'),map=await readFile('components/stock/fund-flow-map.tsx','utf8'),worker=await readFile('worker/index.ts','utf8');assert.ok(hub.includes('&period=${period}&investor=${investor}&date=${date}'));assert.ok(hub.includes('periodFetcher={fetchPeriod}'));assert.ok(map.includes('periodFetcher(period,kind,timelineDate)'));assert.ok(map.includes('[periodFetcher,period,kind,timelineDate,frames,rows]'));assert.ok(worker.includes("url.searchParams.get('refresh')!=='1'"));
});
test('a failed upstream refresh releases its lease and a later request can succeed',async t=>{
 setup(t,{now:'2026-10-05T05:45:00Z'});const base=globalThis.fetch;let fail=true;
 t.mock.method(globalThis,'fetch',async(input,opts)=>{if(fail)throw Error('temporary network failure');return base(input,opts)});
 const {refreshMarketSnapshot}=await bundle('app/api/market-flow/route.ts');assert.equal((await refreshMarketSnapshot(request('/api/market-flow?refresh=1'),{targetDate:'2026-10-05'})).status,503);assert.equal(globalThis.productLease,null);
 fail=false;const next=await refreshMarketSnapshot(request('/api/market-flow?refresh=1'),{targetDate:'2026-10-05'});assert.equal(next.status,200);assert.equal((await next.json()).date,'2026-10-05');assert.equal(globalThis.productLease,null);
});
