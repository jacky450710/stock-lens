import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const db=runtime();db.exec('CREATE TABLE IF NOT EXISTS market_snapshot_jobs(id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)');
const vars=globalThis.__v2env;vars.DATA_JOB_OWNER_PRIVATE='1';
const policy=await loadRuntime('lib/data-update-policy.ts');
const snapshots=await loadRuntime('lib/server-snapshot.ts');
const engine=await loadRuntime('lib/premium-data-update.ts');
const access=await loadRuntime('lib/data-update-access.ts');
const replication=await loadRuntime('lib/premium-data-replication.ts');
const official=await loadRuntime('lib/official-daily.ts');
const flowRoute=await loadRuntime('app/api/market-flow/route.ts');
const fields=['證券代號','證券名稱','成交股數','成交金額','開盤價','最高價','最低價','收盤價','漲跌(+/-)','漲跌價差'];
const requests=[];const originalFetch=globalThis.fetch;
globalThis.fetch=async u=>{const url=new URL(String(u));requests.push(url.href);if(url.hostname.includes('tpex'))throw Error('TPEx timeout fixture');if(url.pathname.includes('holidaySchedule'))return Response.json({stat:'ok',queryYear:2026,data:[['2026-10-09','國慶日','補假'],['2026-01-02','國曆新年開始交易日','開始交易']]});const date=url.searchParams.get('date');
 if(['20261009','20261010','20261011'].includes(date))return Response.json({stat:'很抱歉，沒有符合條件的資料!',date,data:[]});
 if(!date)throw Error('unexpected provider in focused test');
 return Response.json({stat:'OK',date,tables:[{fields,data:[['1303','南亞','1000','100000','99','105','98',date==='20261013'?'103':'100','+','0']]}]});
};
test('recovery uses verified trading sessions, not weekday assumptions',()=>{
 const verified=new Set(['2026-10-08','2026-10-12','2026-10-13']);
 assert.deepEqual(policy.recoveryDates('2026-10-08','2026-10-13',verified,new Set(['2026-10-08'])),['2026-10-12','2026-10-13']);
});
test('lease prevents duplicate update while another Worker owns the dataset',async()=>{
 db.prepare('INSERT INTO market_snapshot_jobs VALUES(?,?,?)').run('premium-update-v24:price:TWSE',Date.now()+90000,JSON.stringify({dataset:'price:TWSE',leaseToken:'other'}));
 const before=requests.length;assert.equal((await engine.runUpdateStep('price:TWSE','2026-10-08')).status,'already-running');assert.equal(requests.length,before);
 db.prepare('DELETE FROM market_snapshot_jobs').run();
});
test('one official date completes and checkpoints cursor instead of downloading whole market history',async()=>{
 const s=await engine.runUpdateStep('price:TWSE','2026-10-08');assert.equal(s.cursor,'2026-10-09');assert.equal(s.effectiveTradeDate,'2026-10-08');
 const day=await snapshots.readSnapshot('official-price-day:TWSE:2026-10-08',true);assert.equal(day.data.rows[0].symbol,'1303');assert.equal(day.data.rows[0].previousTradeDate,'2026-10-07');
});
test('confirmed official closed day does not publish fake zero or advance effective trading date',async()=>{
 const s=await engine.runUpdateStep('price:TWSE');assert.equal(s.cursor,'2026-10-10');assert.equal(s.effectiveTradeDate,'2026-10-08');
 assert.equal(await snapshots.readSnapshot('official-price-day:TWSE:2026-10-09',true),null);
});
test('TPEx failure checkpoints only TPEx; TWSE can continue independently',async()=>{
 const tp=await engine.runUpdateStep('price:TPEx','2026-10-08');assert.equal(tp.status,'retry');assert.match(tp.lastError,/TPEx timeout/);assert.equal(tp.cursor,'2026-10-08');assert.ok(tp.nextRetryAt>Date.now());
 const tw=await engine.runUpdateStep('price:TWSE');assert.equal(tw.cursor,'2026-10-11');
});
test('failed day waits exponential backoff and successful history is not fetched twice',async()=>{
 const before=requests.length;assert.equal((await engine.runUpdateStep('price:TPEx')).status,'retry-scheduled');assert.equal(requests.length,before);
 await official.officialDay('上市','2026-10-08');assert.equal(requests.length,before);
 assert.ok(policy.retryDelay(3)>policy.retryDelay(1));
});
test('10/8 interruption resumes to real 10/12 and 10/13 sessions',async()=>{
 await engine.runUpdateStep('price:TWSE');await engine.runUpdateStep('price:TWSE');const final=await engine.runUpdateStep('price:TWSE');
 assert.equal(final.effectiveTradeDate,'2026-10-13');assert.equal(final.status,'complete');
 const current=(await snapshots.readSnapshot('official-price-day:TWSE:2026-10-13',true)).data.rows[0];assert.equal(current.close,103);assert.equal(current.change,3);assert.equal(current.previousTradeDate,'2026-10-12');
});
test('invalid new generation cannot replace trusted price snapshot',async()=>{
 const key='official-price-day:TWSE:2026-10-13',old=await snapshots.readSnapshot(key,true);
 await assert.rejects(()=>snapshots.writeSnapshot(key,{...old.data,rows:[{...old.data.rows[0],high:1}]},old.dataDate));
 assert.equal((await snapshots.readSnapshot(key,true)).data.rows[0].close,103);
});
test('previous reference remains flat so daily snapshots cannot grow recursive chains',async()=>{
 const previous={symbol:'1303',market:'上市',tradeDate:'2026-10-12',date:'2026-10-12',open:99,high:105,low:98,close:100,volume:1000,source:'TWSE',previousOfficialRecord:{previousOfficialRecord:{payload:'must not recur'}}};
 const rows=await official.completeOfficialPrices([{...previous,tradeDate:'2026-10-13',close:103}], '上市',async()=>[previous]);
 assert.equal(rows[0].previousClose,100);assert.equal(rows[0].change,3);assert.equal(rows[0].previousOfficialRecord.close,100);
 assert.equal(rows[0].previousOfficialRecord.previousOfficialRecord,undefined);
});
test('public status omits errors, database details and lease tokens',async()=>{
 const s=await engine.updateStatus();const text=JSON.stringify(s);assert.doesNotMatch(text,/TPEx timeout|leaseToken|password|lastError/);assert.equal(s.latestEffectiveTradeDate,'2026-10-13');
});
test('derived flow publishes from trusted dated D1 inputs without provider calls',async()=>{
 const date='2026-10-13';await snapshots.writeSnapshot('institutional-history:market:TWSE:'+date,{market:'TWSE',tradeDate:date,status:'READY',source:'TWSE T86',rows:[{id:'1303',name:'南亞',market:'上市',date,foreign:10,trust:2,dealer:-1,total:11,source:'TWSE T86'}]},date);
 const before=requests.length;const response=await flowRoute.refreshMarketFlowFromSnapshots('summary');assert.equal(response.status,200);const data=await response.json();assert.equal(data.marketDate,date);assert.equal(data.rows[0].institutionalDate,date);assert.equal(data.rows[0].close,103);assert.equal(requests.length,before);
});
test('anonymous admin retry denied and service writer requires owner-private configuration',async()=>{
 vars.DATA_JOB_OWNER_PRIVATE='0';assert.equal((await access.dataUpdateResponse(new Request('https://premium.test/internal/data-update'))).status,403);
 vars.DATA_JOB_OWNER_PRIVATE='1';assert.equal((await access.dataUpdateResponse(new Request('https://premium.test/internal/data-update',{headers:{origin:'https://premium.test'}}))).status,401);
});
test('replication allowlist excludes every membership and credential dataset',()=>{
 for(const key of ['members','sessions','stock:1303','email_accounts','admin_actions','trial_usage'])assert.equal(replication.replicableSnapshot(key),false);
 assert.equal(replication.replicableSnapshot('official-price-day:TPEx:2026-10-13'),true);
});
test('unsigned export denied; corrupt response cannot be published',async()=>{
 vars.PREMIUM_DATA_SYNC_KEY='test-only-secret';
 assert.equal((await replication.premiumExportResponse(new Request('https://premium.test/internal/premium-data-export'))).status,403);
 vars.PREMIUM_DATA_UPSTREAM='https://premium-source.test.chatgpt.site';vars.PREMIUM_DATA_DISPATCH_TOKEN='test-only-token';
 globalThis.fetch=async()=>new Response('{}',{headers:{'X-Stock-Lens-Sync-Signature':'invalid'}});
 await assert.rejects(()=>replication.syncPremiumDataset(null),/SYNC_RESPONSE_SIGNATURE_INVALID/);
});
test('normal market readers contain no synchronous provider refresh or 34-day fanout',()=>{
 const source=readFileSync('app/api/market-flow/route.ts','utf8'),reader=source.slice(source.indexOf('export async function GET'));
 assert.doesNotMatch(reader,/fetchTwseDaily|fetchT86|refreshMarketFlowFromSnapshots/);assert.doesNotMatch(source,/length: 34/);
 const worker=readFileSync('worker/index.ts','utf8');assert.match(worker,/status:202/);assert.doesNotMatch(worker,/ctx.waitUntil\(.*runConsistencyAudit/);
});
test('tab data reuses request keys; stock summary does not wait for heavy detail',()=>{
 const ui=readFileSync('components/stock/stock-home.tsx','utf8');assert.match(ui,/stockSummary\(id,force\).*setBusy\(false\)/);assert.doesNotMatch(ui,/await fetch\('\/api\/stock.*detailRefresh/);
});
test('same dataset requests coalesce and a new effective date invalidates the client key',async()=>{
 const client=await loadRuntime('lib/stock-client-cache.ts');let calls=0;
 globalThis.fetch=async()=>{calls++;await new Promise(r=>setTimeout(r,5));return Response.json({value:42})};
 const key=client.stockRequestKey('1303','secondary','2026-10-12');
 await Promise.all(Array.from({length:12},()=>client.stockQuery(key,'https://fixture.test',{},1000)));
 assert.equal(calls,1);await client.stockQuery(key,'https://fixture.test',{},1000);assert.equal(calls,1);
 await client.stockQuery(client.stockRequestKey('1303','secondary','2026-10-13'),'https://fixture.test',{},1000);assert.equal(calls,2);
});
test('signed source export writes and reads back only the target D1 idempotently',async()=>{
 const sourceDB=vars.DB,sourceMembers=JSON.stringify(db.prepare('SELECT * FROM members').all());
 const target=runtime(),targetDB=globalThis.__v2env.DB;globalThis.__v2env=vars;
 target.exec('CREATE TABLE IF NOT EXISTS market_snapshot_jobs(id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)');
 const fixture='official-price-day:TWSE:2026-10-13';let exported=[];
 globalThis.fetch=async(url,init)=>{
  vars.DB=sourceDB;
  try{const r=await replication.premiumExportResponse(new Request(url,{headers:init.headers}));assert.equal(r.status,200);exported.push((await r.clone().json()).key);return r;}finally{vars.DB=targetDB;}
 };
 vars.DB=targetDB;let cursor=null,since=0,until=Date.now();
 try{for(let i=0;i<12;i++){const result=await replication.syncPremiumDataset(cursor,since,until);cursor=result.nextCursor;if(!cursor)break;}
  const row=target.prepare('SELECT data_date FROM data_snapshots WHERE key=?').get(fixture);assert.equal(row.data_date,'2026-10-13');
  const before=target.prepare('SELECT updated_at FROM data_snapshots WHERE key=?').get(fixture).updated_at;
  await replication.syncPremiumDataset(null,0,until);
  assert.equal(target.prepare('SELECT updated_at FROM data_snapshots WHERE key=?').get(fixture).updated_at,before);
  assert.equal(target.prepare('SELECT COUNT(*) n FROM members').get().n,0);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM members').all()),sourceMembers);
  assert.ok(exported.includes(fixture));
 }finally{vars.DB=sourceDB;globalThis.__v2env=vars;}
});
test.after(()=>{globalThis.fetch=originalFetch;});
