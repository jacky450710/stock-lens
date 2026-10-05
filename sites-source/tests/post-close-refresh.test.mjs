import test from 'node:test';
import assert from 'node:assert/strict';
import {bundle,setup,request,prices,institutional,history} from './market-product-fixtures.mjs';
const now='2026-10-05T05:35:00Z';
const coverage={twse:true,tpex:true};
const todayCalls=calls=>calls.filter(c=>(c.u.searchParams.get('date')||'').replaceAll('/','').replaceAll('-','')==='20261005');
test('Asia/Taipei: before close excluded; first scheduled check is 13:35',async()=>{
 const p=await bundle('lib/post-close-policy.ts');
 for(const instant of ['2026-10-05T04:59:00Z','2026-10-05T05:29:59Z']){assert.equal(p.closeStatus(coverage,new Date(instant)).status,'BEFORE_CLOSE');assert.equal(p.shouldCheckClose(new Date(instant),null),false)}
 assert.equal(p.shouldCheckClose(new Date('2026-10-05T05:34:59Z'),null),false);assert.equal(p.shouldCheckClose(new Date(now),null),true);assert.equal(p.taipeiClock(new Date(now)).date,'2026-10-05');
});
test('weekends never query upstream or claim a completed trading session',async t=>{
 const {calls}=setup(t,{now:'2026-10-04T06:00:00Z'});const job=await bundle('lib/post-close-refresh.ts');const j=await job.runPostCloseRefresh();assert.equal(j.skipped,true);assert.equal(j.status.status,'NON_TRADING_DAY');assert.equal(calls.length,0);
});
test('empty D1 cached reads do not bootstrap upstream per visitor',async t=>{
 const {calls}=setup(t,{now});const {GET}=await bundle('app/api/market-flow/route.ts');const responses=await Promise.all(Array.from({length:8},()=>GET(request('/api/market-flow?cached=1'))));assert.ok(responses.every(r=>r.status===202));assert.equal(calls.length,0);
});
test('pre-close scheduled job does nothing even if official mock reports today',async t=>{
 const {calls}=setup(t,{now:'2026-10-05T05:29:00Z'});const job=await bundle('lib/post-close-refresh.ts');const j=await job.runPostCloseRefresh();assert.equal(j.skipped,true);assert.equal(calls.length,0);assert.equal(globalThis.productWrites,0);
});
test('post-close prior official date keeps old summary untouched and reports WAITING',async t=>{
 setup(t);const market=await bundle('app/api/market-flow/route.ts');const old=await(await market.GET(request('/api/market-flow?refresh=1'))).json();
 t.mock.timers.setTime(Date.parse(now));const original=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(input,options)=>{const u=new URL(input),r=await original(input,options);if((u.searchParams.get('date')||'').replaceAll('/','')==='20261005'){const j=await r.json();j.date='20261002';return Response.json(j)}return r});
 const job=await bundle('lib/post-close-refresh.ts'),r=await job.runPostCloseRefresh();assert.equal(r.status.status,'WAITING');assert.equal(r.status.coverage.twse,false);
 const cached=await(await market.GET(request('/api/market-flow?cached=1'))).json();assert.equal(cached.date,old.date);assert.equal(cached.fetchedAt,old.fetchedAt);assert.equal(globalThis.productDB.has('market-session:official-v1:2026-10-05'),false);
});
test('TWSE today + delayed TPEx publishes partial; retry never refetches confirmed TWSE today',async t=>{
 const {calls}=setup(t,{now,tpex:false});const job=await bundle('lib/post-close-refresh.ts');const first=await job.runPostCloseRefresh();assert.equal(first.status.status,'PARTIAL');assert.deepEqual(first.status.coverage,{twse:true,tpex:false});
 const market=await bundle('app/api/market-flow/route.ts');const cached=await(await market.GET(request('/api/market-flow?cached=1'))).json();assert.equal(cached.date,'2026-10-05');assert.ok(cached.rows.every(r=>r.market==='上市'));
 const start=calls.length;t.mock.timers.tick(600_000);await job.runPostCloseRefresh();assert.ok(todayCalls(calls.slice(start)).every(c=>c.u.hostname.includes('tpex')));
});
test('TPEx today + delayed TWSE publishes real TPEx data and heatmap independently',async t=>{
 setup(t,{now});const original=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(input,options)=>{const u=new URL(input);if(!u.hostname.includes('tpex')&&['/rwd/zh/afterTrading/MI_INDEX','/rwd/zh/fund/T86'].includes(u.pathname))return Response.json(u.pathname.endsWith('T86')?institutional('20261002'):prices('20261002'));return original(input,options)});
 const job=await bundle('lib/post-close-refresh.ts'),result=await job.runPostCloseRefresh();assert.deepEqual(result.status.coverage,{twse:false,tpex:true});
 const heat=[...globalThis.productDB].find(([k])=>k.startsWith('market-heatmap:'))[1].data;assert.equal(heat.dataDate,'2026-10-05');assert.ok(heat.stocks.some(r=>r.symbol==='6488'));assert.ok(!heat.stocks.some(r=>r.symbol==='2330'));
});
test('both today complete; only history is maintained, then all official fetches stop',async t=>{
 const {calls}=setup(t,{now});const job=await bundle('lib/post-close-refresh.ts');const result=await job.runPostCloseRefresh();assert.equal(result.status.status,'COMPLETE');
 const before=calls.length;t.mock.timers.tick(600_000);await job.runPostCloseRefresh();assert.equal(todayCalls(calls.slice(before)).length,0);
 const market=await bundle('app/api/market-flow/route.ts');await history(market.GET);t.mock.timers.tick(600_000);const ready=await job.runPostCloseRefresh();assert.equal(ready.status.historyReady,true);
 const stopped=calls.length;t.mock.timers.tick(600_000);assert.equal((await job.runPostCloseRefresh()).skipped,true);assert.equal(calls.length,stopped);
});
test('retry interval suppresses duplicate scheduler ticks with zero official request',async t=>{
 const {calls}=setup(t,{now,tpex:false});const job=await bundle('lib/post-close-refresh.ts');await job.runPostCloseRefresh();const start=calls.length;assert.equal((await job.runPostCloseRefresh()).skipped,true);assert.equal(calls.length,start);
});
test('manual refresh from separate isolates deduplicates through the shared lease',async t=>{
 const {calls}=setup(t,{now,latency:20});const a=await bundle('app/api/market-flow/route.ts'),b=await bundle('app/api/market-flow/route.ts');const first=a.GET(request('/api/market-flow?refresh=1'));await new Promise(r=>setTimeout(r,2));const second=await b.GET(request('/api/market-flow?refresh=1'));assert.equal((await second.json()).refreshInProgress,true);assert.equal(second.status,202);assert.equal((await first).status,200);assert.equal(todayCalls(calls).length,4);assert.equal(globalThis.productLease,null);
});
test('quote/institution date mismatch never certifies that market today',async t=>{
 setup(t,{now});const original=globalThis.fetch;t.mock.method(globalThis,'fetch',async(input,options)=>{const u=new URL(input);if(u.hostname.includes('tpex')&&u.pathname.endsWith('dailyTrade')){const r=await original(input,options),j=await r.json();j.date='20261002';return Response.json(j)}return original(input,options)});
 const job=await bundle('lib/post-close-refresh.ts'),result=await job.runPostCloseRefresh();assert.deepEqual(result.status.coverage,{twse:true,tpex:false});assert.equal(result.status.status,'PARTIAL');
});
test('late retry gating and completed-day stop are explicit policy',async()=>{
 const p=await bundle('lib/post-close-policy.ts');const complete={date:'2026-10-05',status:'COMPLETE',coverage,historyReady:true};assert.equal(p.shouldCheckClose(new Date('2026-10-05T08:35:00Z'),complete),false);const pending={...complete,status:'WAITING',historyReady:false,nextCheckAt:'2026-10-05T09:00:00Z'};assert.equal(p.shouldCheckClose(new Date('2026-10-05T08:35:00Z'),pending),false);
});
test('delayed TPEx arrives while TWSE unavailable: previously verified TWSE today stays intact',async t=>{
 setup(t,{now,tpex:false});const job=await bundle('lib/post-close-refresh.ts');await job.runPostCloseRefresh();
 const original=globalThis.fetch;t.mock.method(globalThis,'fetch',async(input,options)=>{const u=new URL(input),d=(u.searchParams.get('date')||'').replaceAll('/','');if(u.hostname.includes('tpex')&&u.pathname.endsWith('dailyQuotes'))return Response.json(prices(d,['6488',...Array.from({length:104},(_,i)=>String(6500+i))],true));if(u.hostname.includes('tpex')&&u.pathname.endsWith('dailyTrade'))return Response.json(institutional(d,['6488',...Array.from({length:104},(_,i)=>String(6500+i))],true));if(u.pathname.endsWith('MI_INDEX')||u.pathname.endsWith('T86'))return new Response('temporarily unavailable',{status:503});return original(input,options)});
 t.mock.timers.tick(600_000);const done=await job.runPostCloseRefresh();assert.equal(done.status.status,'COMPLETE');assert.deepEqual(done.status.coverage,{twse:true,tpex:true});
});
test('manual refresh transient failure retains only same-date verified market and declares retention',async t=>{
 setup(t,{now});const {GET}=await bundle('app/api/market-flow/route.ts');await GET(request('/api/market-flow?refresh=1'));
 const original=globalThis.fetch;t.mock.method(globalThis,'fetch',async(input,options)=>{const u=new URL(input);if(u.pathname.endsWith('MI_INDEX')||u.pathname.endsWith('T86'))return new Response('offline',{status:503});return original(input,options)});
 const j=await(await GET(request('/api/market-flow?refresh=1'))).json();assert.deepEqual(j.marketCoverage,coverage);assert.deepEqual(j.retainedMarkets,['TWSE']);assert.ok(j.rows.some(r=>r.id==='2330'));assert.ok(j.warnings.some(w=>w.includes('同一交易日')));
});
test('small status metadata reflects manual snapshot generation without a visitor-triggered source read',async t=>{
 const {calls}=setup(t,{now});const {GET}=await bundle('app/api/market-flow/route.ts');const j=await(await GET(request('/api/market-flow?refresh=1'))).json();const before=calls.length;
 const status=await bundle('app/api/market-status/route.ts');const s=await(await status.GET(request('/api/market-status'))).json();assert.equal(s.status,'COMPLETE');assert.equal(s.snapshotUpdatedAt,j.fetchedAt);assert.equal(calls.length,before);
});
test('completed partial-market history does not block rebuilding when the second exchange arrives',async t=>{
 setup(t,{now,tpex:false});const job=await bundle('lib/post-close-refresh.ts');await job.runPostCloseRefresh();const market=await bundle('app/api/market-flow/route.ts');await history(market.GET);
 t.mock.timers.tick(600_000);const original=globalThis.fetch;
 t.mock.method(globalThis,'fetch',async(input,options)=>{const u=new URL(input),d=(u.searchParams.get('date')||'').replaceAll('/','');if(u.hostname.includes('tpex')&&u.pathname.endsWith('dailyQuotes'))return Response.json(prices(d,['6488',...Array.from({length:104},(_,i)=>String(6500+i))],true));if(u.hostname.includes('tpex')&&u.pathname.endsWith('dailyTrade'))return Response.json(institutional(d,['6488',...Array.from({length:104},(_,i)=>String(6500+i))],true));return original(input,options)});
 const ready=await job.runPostCloseRefresh();assert.equal(ready.status.status,'COMPLETE');
 const refreshed=[...globalThis.productDB].find(([k])=>k.startsWith('market-flow:history:'))[1].data;assert.deepEqual(refreshed.marketCoverage,coverage);assert.ok(refreshed.rows.some(r=>r.id==='6488'));
});
