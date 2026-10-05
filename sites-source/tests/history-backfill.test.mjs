import test from 'node:test';
import assert from 'node:assert/strict';
import {bundle,setup,request} from './market-product-fixtures.mjs';
const keys=()=>[...globalThis.productDB.keys()].filter(k=>k.startsWith('market-session:official-v1:')&&globalThis.productDB.get(k).data.coverage&&Object.values(globalThis.productDB.get(k).data.coverage).some(Boolean));
async function finish(t,job){let state;for(let i=0;i<12;i++){state=await job.runHistoricalBackfill();if(state.status==='COMPLETE'||state.status==='PARTIAL')return state;t.mock.timers.tick(60_001)}throw Error('incomplete '+JSON.stringify(state))}
test('empty D1 backfills 30 real validated sessions and 2330/6488 without waiting 30 new days',async t=>{
 setup(t);const job=await bundle('lib/market-history-backfill.ts');const before=await job.marketHistoryStatus();assert.deepEqual(before.counts,{twse:0,tpex:0});const result=await finish(t,job);assert.equal(result.status,'COMPLETE');
 const after=await job.marketHistoryStatus();assert.deepEqual(after.counts,{twse:30,tpex:30});assert.ok(keys().length>=30);
 const reader=await bundle('lib/institutional-reader.ts');for(const id of ['2330','6488']){const s=await reader.readInstitutionalStock(id);assert.equal(s.days.length,30);assert.equal(s.institutionalTradingDates.length,30)}
});
test('TPEx failure cannot starve TWSE 30-day progress or occupy every historical batch',async t=>{
 const {calls}=setup(t,{tpex:false});const job=await bundle('lib/market-history-backfill.ts');await finish(t,job);const status=await job.marketHistoryStatus();assert.deepEqual(status.counts,{twse:30,tpex:0});assert.equal(status.status,'PARTIAL');
 const historicalTP=calls.filter(c=>c.u.hostname.includes('tpex')&&c.u.searchParams.get('date')&&c.u.searchParams.get('date').replaceAll('/','')!=='20261002');assert.equal(historicalTP.length,0);
});
test('completed backfill rerun and interrupted resume never rewrite successful date snapshots',async t=>{
 const {calls}=setup(t);const job=await bundle('lib/market-history-backfill.ts');await job.runHistoricalBackfill({maxBatches:1});const existing=new Map(keys().map(k=>[k,globalThis.productDB.get(k)]));t.mock.timers.tick(60_001);
 const resumed=await bundle('lib/market-history-backfill.ts');await finish(t,resumed);for(const[k,value]of existing)assert.equal(globalThis.productDB.get(k),value);
 const beforeCalls=calls.length,beforeKeys=keys().length;t.mock.timers.tick(1_800_001);assert.equal((await resumed.runHistoricalBackfill()).skipped,true);assert.equal(calls.length,beforeCalls);assert.equal(keys().length,beforeKeys);
});
test('many callers coalesce background backfill through persisted job lease',async t=>{
 setup(t,{latency:10});const a=await bundle('lib/market-history-backfill.ts'),b=await bundle('lib/market-history-backfill.ts');const results=await Promise.all([a.runHistoricalBackfill({maxBatches:1}),b.runHistoricalBackfill({maxBatches:1})]);assert.equal(results.filter(r=>r.reason==='LOCKED').length,1);assert.equal(keys().length,3);
});
test('official holidays have separate proofs and never count as daily trading sessions',async t=>{
 setup(t,{closed:'20260930'});const job=await bundle('lib/market-history-backfill.ts');await finish(t,job);assert.ok(keys().length>=30);assert.equal(globalThis.productDB.has('market-session:official-v1:2026-09-30'),false);assert.equal(globalThis.productDB.get('market-session-closure:v1:2026-09-30').data.closures.twse,true);
});
test('unconfirmed historical outage stays missing; cannot fabricate enabled five-day period',async t=>{
 setup(t,{hole:'20260930'});const job=await bundle('lib/market-history-backfill.ts');for(let i=0;i<5;i++){await job.runHistoricalBackfill();t.mock.timers.tick(60_001)}const status=await job.marketHistoryStatus();assert.equal(status.counts.twse,2);assert.equal(globalThis.productDB.has('market-session:official-v1:2026-09-30'),false);assert.ok(globalThis.productDB.has('market-session-attempt:v1:twse:2026-09-30'));
});
test('5/10/20/30 availability is driven by exchange calendars; partial TPEx never masquerades as 20 days',async()=>{
 const {periodAvailability}=await bundle('lib/fund-flow-period.ts');const dates=Array.from({length:30},(_,i)=>'2026-09-'+String(i+1).padStart(2,'0'));
 for(const n of [1,5,10,20,30])for(const p of [5,10,20,30]){const a=periodAvailability({twse:dates.slice(-n),tpex:[]},'2026-09-30',p);assert.equal(a.enabled,n>=p)}
 const partial=periodAvailability({twse:dates,tpex:dates.slice(-1)},'2026-09-30',20);assert.deepEqual(partial.markets,['twse']);assert.equal(partial.counts.tpex,1);
});
const flowDays=()=>Array.from({length:30},(_,i)=>({date:'2026-09-'+String(i+1).padStart(2,'0'),rows:[['2330','晶圓代工',.2+i*.01],['6488','矽晶圓',.7-i*.01],['2308','電源',-.2-i*.01],['3008','光學',-.7+i*.01]].map(([id,segment,value])=>({id,name:id,industry:segment,segment,classificationConfidence:'High',market:id==='6488'?'上櫃':'上市',close:100,turnover:1e8,volume:1e6,foreign:value*1e6,trust:0,dealer:0,total:value*1e6}))}));
test('real formulas yield four quadrants, different Y, and data-driven period changes',async()=>{
 const {buildSectorSnapshots}=await bundle('lib/sector-snapshot.ts'),{aggregateFundPeriod,frameTradingDates}=await bundle('lib/fund-flow-period.ts'),{bubbleAxisScale,bubbleCoordinates}=await bundle('lib/bubble-layout.ts');
 const frames=buildSectorSnapshots(flowDays()),dates=frameTradingDates(frames);assert.equal(new Set(frames.map(f=>f.date)).size,30);
 const quadrants=new Set(),positions=[];
 for(const period of [1,5,10,20]){const rows=aggregateFundPeriod(frames,'2026-09-30',period,'total',dates);assert.equal(rows.length,4);assert.ok(rows.every(r=>Number.isFinite(r.acceleration)));const scale=bubbleAxisScale(rows.map(r=>r.acceleration));positions.push(rows.map(r=>bubbleCoordinates(r.strength,r.acceleration,bubbleAxisScale(rows.map(r=>r.strength)),scale,true,false)));for(const r of rows)quadrants.add((r.strength>=0?'in':'out')+(r.acceleration>=0?'+':'-'));assert.ok(new Set(rows.map(r=>r.acceleration)).size>1)}
 assert.equal(quadrants.size,4);assert.notDeepEqual(positions[0],positions[3]);
});
test('missing comparison is unknown, never fabricated zero or NaN; insufficient TPEx excluded from multi-day sums',async()=>{
 const {buildSectorSnapshots}=await bundle('lib/sector-snapshot.ts'),{aggregateFundPeriod,frameTradingDates}=await bundle('lib/fund-flow-period.ts');const one=buildSectorSnapshots(flowDays().slice(-1));const rows=aggregateFundPeriod(one,'2026-09-30',1,'total',frameTradingDates(one));assert.ok(rows.every(r=>r.acceleration===null));assert.ok(rows.every(r=>Number.isFinite(r.strength)));
 const frames=buildSectorSnapshots(flowDays()),dates=frameTradingDates(frames);dates.tpex=dates.tpex.slice(-1);const p=aggregateFundPeriod(frames,'2026-09-30',20,'total',dates);assert.ok(!p.some(r=>r.name==='矽晶圓'));
});
test('source configuration exposes required names and headers, never credential values',async t=>{
 setup(t);globalThis.productEnv={MARKET_SOURCE_PROXY_ANON_KEY:'test-value-not-for-display',MARKET_SOURCE_PROXY_URL:'https://relay.example/functions/v1/stock-source'};const {marketSourceConfiguration,bindMarketSourceEnvironment}=await bundle('lib/market-source-proxy.ts');bindMarketSourceEnvironment(globalThis.productEnv);const c=marketSourceConfiguration();assert.equal(c.credentialConfigured,true);assert.ok(c.requiredBindings.includes('MARKET_SOURCE_PROXY_ANON_KEY'));assert.ok(!JSON.stringify(c).includes('test-value-not-for-display'));
});
test('completed legacy history upgrades market-separated frames without redownloading successful sessions',async t=>{
 const {calls}=setup(t);const job=await bundle('lib/market-history-backfill.ts');await finish(t,job);
 const history=[...globalThis.productDB.values()].find(s=>s.data.historyTargetReached&&s.data.sectorFrames?.length);
 for(const frame of history.data.sectorFrames)delete frame.byMarket;
 const dated=()=>calls.filter(c=>c.u.searchParams.has('date')).length;const before=dated();t.mock.timers.tick(1_800_001);const result=await job.runHistoricalBackfill();assert.equal(result.status,'COMPLETE');assert.equal(dated(),before);
 const rebuilt=[...globalThis.productDB.values()].find(s=>s.data.historyTargetReached&&s.data.sectorFrames?.length);assert.ok(rebuilt.data.sectorFrames.every(f=>f.byMarket));
});
test('an older market calendar cannot be mixed into another exchange newer trading date',async()=>{
 const {periodAvailability}=await bundle('lib/fund-flow-period.ts');
 const dates=['2026-09-25','2026-09-28','2026-09-29','2026-09-30','2026-10-01','2026-10-02'];
 assert.deepEqual(periodAvailability({twse:dates.slice(0,5),tpex:dates},'2026-10-02',5).markets,['tpex']);
});
test('a queued older history job cannot replace a newer summary after acquiring the shared write lease',async t=>{
 setup(t);const {refreshMarketSnapshot}=await bundle('app/api/market-flow/route.ts');
 const latest=await (await refreshMarketSnapshot(request('/api/market-flow?refresh=1'))).json();assert.equal(latest.date,'2026-10-02');
 const older=await (await refreshMarketSnapshot(request('/api/market-flow?mode=history'),{targetDate:'2026-10-01',reuseComplete:true})).json();assert.equal(older.date,latest.date);
});
