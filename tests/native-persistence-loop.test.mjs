import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';
import {persistenceHarness,frozenLockedClient} from './native-persistence-harness.mjs';
import {loadRuntime} from './v2-runtime.mjs';
const h=await persistenceHarness(),{sqlite,vars,m,step,complete}=h;
const originalFetch=fetch,originalClock=Date.now;let clock=originalClock(),calls=0;
const fixture=(type,date)=>JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/'+(type==='price'?'twse-official-':'twse-t86-official-')+date.replaceAll('-','')+'.json.gz')));
const holidays=JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz')));
Date.now=()=>clock;vars.__testTick=()=>{clock+=1000;};
globalThis.fetch=async input=>{const u=new URL(input);assert.equal(u.origin,'https://www.twse.com.tw');calls++;if(u.pathname.includes('holidaySchedule'))return Response.json(holidays);const date=u.searchParams.get('date').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');return Response.json(fixture(u.pathname.endsWith('/T86')?'institutional':'price',date));};
function pointer(key){return sqlite.prepare('SELECT payload FROM data_snapshots WHERE key=?').get(key)?.payload;}
function resetJob(dataset){sqlite.prepare('DELETE FROM market_snapshot_jobs WHERE id=?').run('premium-update-v24:'+dataset);}
function advance(){clock+=61000;vars.SOURCE_UPDATER_RECOVERY_PROOF=h.proof();}
test('real official price and T86 independently persist, publish manifests and read back through scoped production paths',async()=>{
 const price=await complete('price:TWSE','2026-10-21');advance();const inst=await complete('institutional:TWSE','2026-10-21');
 const versions=await m.nativePublicationVersions();assert.equal(versions.length,2);
 assert.equal(versions.find(v=>v.dataset==='price:TWSE').tradeDate,'2026-10-21');
 const day=await m.nativeDay('TWSE','2026-10-21');assert.equal(day.data.rows.length,1245);
 for(const v of versions){assert.match(v.contentHash,/^[a-f0-9]{64}$/);assert.match(v.revision,/^[a-f0-9]{64}$/);assert(v.recordCount>1000);assert.equal(v.source.startsWith('TWSE'),true);}
 assert(sqlite.prepare('SELECT COUNT(*) n FROM institutional_daily_history WHERE trade_date=?').get('2026-10-21').n>1000);
 assert(price.maxSql<=50);assert(inst.maxSql<=50);
 console.log(JSON.stringify({evidence:'ISOLATED_REAL_OFFICIAL_FIXTURES_NOT_FORMAL_D1',priceSteps:price.steps,institutionalSteps:inst.steps,versions}));
});
test('same-day rerun keeps exact pointers/revisions and performs no official re-fetch',async()=>{
 const before=await m.nativePublicationVersions(),saved=pointer('official-price-day:TWSE:2026-10-21'),n=calls;
 await complete('price:TWSE','2026-10-21');assert.equal(calls,n);assert.equal(pointer('official-price-day:TWSE:2026-10-21'),saved);assert.deepEqual(await m.nativePublicationVersions(),before);
});
test('a failed chunk never advances publication; verified checkpoint resumes without another market fetch',async()=>{
 advance();let r=await step('price:TWSE','2026-10-22');assert.equal(r.status,200);r=await step('price:TWSE','2026-10-22');assert.equal(r.data.result.stage,'write');
 const n=calls,prepare=vars.DB.prepare;let failed=false;
 vars.DB.prepare=sql=>{const s=prepare(sql);if(sql.startsWith('INSERT INTO data_snapshot_chunks')){const bind=s.bind;s.bind=(...args)=>{bind(...args);if(String(args[0]).startsWith('official-price-day:TWSE:2026-10-22:')&&!failed){const run=s.syncRun;s.syncRun=()=>{failed=true;throw Error('network timeout injected before chunk commit')};}return s;};}return s;};
 try{r=await step('price:TWSE','2026-10-22');assert.equal(r.data.result.status,'retry');}finally{vars.DB.prepare=prepare;}
 assert(failed);assert.equal(await m.nativeMarketDate('TWSE'),'2026-10-21');assert.equal(pointer('official-price-day:TWSE:2026-10-22'),undefined);
 const state=JSON.parse(sqlite.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').get('premium-update-v24:price:TWSE').payload);assert.equal(state.work.stage,'write');
 advance();await complete('price:TWSE','2026-10-22');assert.equal(calls,n);assert.equal(await m.nativeMarketDate('TWSE'),'2026-10-22');assert.equal((await m.nativeDay('TWSE','2026-10-22')).data.rows.length,1242);
});
test('institutional failure does not roll back the published price or clear the old institutional version',async()=>{
 advance();const saved=await m.nativePublicationVersions(),old=globalThis.fetch;globalThis.fetch=async input=>{assert.equal(new URL(input).origin,'https://www.twse.com.tw');throw Object.assign(Error('upstream deadline'),{name:'TimeoutError'});};
 try{const r=await step('institutional:TWSE','2026-10-22');assert.equal(r.status,200);assert.equal(r.data.result.status,'retry');assert.deepEqual(await m.nativePublicationVersions(),saved);}finally{globalThis.fetch=old;}
 advance();await complete('institutional:TWSE','2026-10-22');assert.equal((await m.nativePublicationVersions()).find(v=>v.dataset==='institutional:TWSE').tradeDate,'2026-10-22');
});
test('older dated history and changed same-day content cannot replace a newer public head',async()=>{
 const oldHead=await m.nativePublicationVersions(),writer=await loadRuntime('lib/premium-batch-writer.ts');
 const rows=(await m.nativeDay('TWSE','2026-10-22')).data.rows,changed=rows.map((r,i)=>{const {raw,previousOfficialRecord,...clean}=r;return i?clean:{...clean,volume:r.volume+1};});
 let work=await writer.beginRowWrite('official-price-day:TWSE:2026-10-22',{market:'上市',tradeDate:'2026-10-22',source:'TWSE',rows:changed},'2026-10-22','isolated-revision-rejection');
 while(work.stage!=='publish')work=await writer.stepRowWrite(work);
 await assert.rejects(writer.stepRowWrite(work),/REVISION_REVIEW_REQUIRED/);
 const saved=await m.nativeDay('TWSE','2026-10-21');await m.activateNativePublication('official-price-day:TWSE:2026-10-21',saved);
 assert.deepEqual(await m.nativePublicationVersions(),oldHead);assert.deepEqual((await m.nativeDay('TWSE','2026-10-22')).data.rows,rows);
});
test('weekend has no price publication; unpublished weekday and wrong official date fail closed',async()=>{
 const old=fetch,saved=await m.nativePublicationVersions();advance();
 const closed=await step('price:TWSE','2026-10-18');assert.equal(closed.status,200);assert.equal(pointer('official-price-day:TWSE:2026-10-25'),undefined);
 resetJob('price:TWSE');globalThis.fetch=async input=>{if(new URL(input).pathname.includes('holidaySchedule'))return Response.json(holidays);return Response.json({stat:'很抱歉，沒有符合條件的資料!',data:[]});};
 try{const r=await step('price:TWSE','2026-10-23');assert.equal(r.data.result.status,'retry');assert.deepEqual(await m.nativePublicationVersions(),saved);}finally{globalThis.fetch=old;}
 const daily=await loadRuntime('lib/official-daily.ts');globalThis.fetch=async()=>Response.json(fixture('price','2026-10-21'));
 try{await assert.rejects(daily.officialDay('上市','2026-10-22',{persist:false,forceOfficial:true}),/PUBLICATION_DATE_MISMATCH/);}finally{globalThis.fetch=old;}
});
test('Reader verifies full content hashes and never exposes corrupted rows as a validated version',async()=>{
 const key='official-price-day:TWSE:2026-10-22',p=pointer(key),generation=p.split(':').slice(1,-1).join(':'),part=sqlite.prepare('SELECT payload FROM data_snapshot_chunks WHERE key=? AND chunk_index=?').get(generation,1).payload;
 const bad=part.replace(/"volume":(\d+)/,(_,n)=>'"volume":'+(Number(n)+1));assert.notEqual(bad,part);
 sqlite.prepare('UPDATE data_snapshot_chunks SET payload=? WHERE key=? AND chunk_index=?').run(bad,generation,1);
 try{await assert.rejects(m.nativeDay('TWSE','2026-10-22'),/CHECKSUM_MISMATCH/);}finally{sqlite.prepare('UPDATE data_snapshot_chunks SET payload=? WHERE key=? AND chunk_index=?').run(part,generation,1);}
 assert.equal((await m.nativeDay('TWSE','2026-10-22')).data.rows.length,1242);
});
test('unchanged v32 Locked HMAC client reads the same complete price revision and cannot mutate Source/member data',async()=>{
 const client=await frozenLockedClient({LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:m.MARKET_READER_ORIGIN+m.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:vars.MARKET_READER_V2_SECRET,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-transport-test-only'});
 const old=fetch,before=sqlite.prepare('SELECT total_changes() n').get().n;
 globalThis.fetch=async(input,init)=>{const url=new URL(input);if(url.origin===m.MARKET_READER_ORIGIN)return m.marketReaderResponse(new Request(url,init));assert.equal(url.origin,'https://www.twse.com.tw');throw Error('network unavailable in Reader fallback test');};
 try{const expected=await m.nativeQuoteAfter('2330','1900-01-01'),packet=await client.readLockedMarket('quote','2330');assert.equal(packet.data.tradeDate,expected.tradeDate);assert.equal(packet.data.price,expected.price);assert.equal(packet.data.publication.revision,expected.publication.revision);assert.equal(packet.data.publication.contentHash,expected.publication.contentHash);const expectedInst=await m.nativeInstitutionalStock('2330'),instPacket=await client.readLockedMarket('institutional','2330');assert.equal(instPacket.data.publication.revision,expectedInst.publication.revision);assert.equal(instPacket.data.data.foreignNet,expectedInst.row.foreign/1000);assert.equal(sqlite.prepare('SELECT total_changes() n').get().n,before);const rejected=await m.marketReaderResponse(new Request(m.MARKET_READER_ORIGIN+m.MARKET_READER_PATH+'?resource=quote&symbol=2330'));assert.equal(rejected.status,403);}finally{globalThis.fetch=old;}
});
test('response loss after complete dated commit repairs its public head on checkpoint replay',async()=>{
 const fresh=await persistenceHarness();fresh.vars.__testTick=()=>{clock+=1000;};
 try{
  await fresh.complete('price:TWSE','2026-10-21');
  const prepare=fresh.vars.DB.prepare;let failed=false;
  fresh.vars.DB.prepare=sql=>{const s=prepare(sql);if(sql.startsWith('INSERT INTO data_snapshots')){const bind=s.bind;s.bind=(...args)=>{bind(...args);if(args[0]==='native-publication:price:TWSE'&&args[2]==='2026-10-22'&&!failed){s.syncRun=()=>{failed=true;throw Error('network timeout after dated pointer commit')};}return s;};}return s;};
  let retry=false;for(let i=0;i<120;i++){const r=await fresh.step('price:TWSE','2026-10-22');if(r.data.result?.status==='retry'){retry=true;break;}}
  fresh.vars.DB.prepare=prepare;assert(retry);assert(failed);
  assert.equal(await fresh.m.nativeMarketDate('TWSE'),'2026-10-21');
  const committed=await fresh.m.nativeDay('TWSE','2026-10-22');assert.equal(committed.data.rows.length,1242);
  clock+=61000;fresh.vars.SOURCE_UPDATER_RECOVERY_PROOF=fresh.proof();
  await fresh.complete('price:TWSE','2026-10-22');assert.equal(await fresh.m.nativeMarketDate('TWSE'),'2026-10-22');
 }finally{fresh.sqlite.close();globalThis.__v2env=vars;}
});
test('an invalid institutional head cannot block the independently published price',async()=>{
 const key='native-publication:institutional:TWSE',saved=pointer(key);
 sqlite.prepare('UPDATE data_snapshots SET payload=? WHERE key=?').run(JSON.stringify({...JSON.parse(saved),revision:'f'.repeat(64)}),key);
 try{await assert.rejects(m.nativePublicationVersions('institutional:TWSE'),/HEAD_INVALID/);assert.equal((await m.nativeQuoteAfter('2330','1900-01-01')).tradeDate,'2026-10-22');}
 finally{sqlite.prepare('UPDATE data_snapshots SET payload=? WHERE key=?').run(saved,key);}
});
test('slow calendar discovery checkpoints before a second bounded official fetch',async()=>{
 const fresh=await persistenceHarness(),oldFetch=fetch,oldPerformance=globalThis.performance;let offset=0,calendarCalls=0,priceCalls=0;
 fresh.vars.__testTick=()=>{clock+=1000;};globalThis.performance={now:()=>oldPerformance.now()+offset};
 globalThis.fetch=async input=>{const u=new URL(input);assert.equal(u.origin,'https://www.twse.com.tw');if(u.pathname.includes('holidaySchedule')){calendarCalls++;offset=3000;return Response.json(holidays);}priceCalls++;return Response.json(fixture('price','2026-10-21'));};
 try{const r=await fresh.step('price:TWSE','2026-10-21');assert.equal(r.data.result.lastResult.status,'calendar-checkpoint');assert.equal(calendarCalls,1);assert.equal(priceCalls,0);assert.equal((await fresh.m.nativePublicationVersions()).length,0);await fresh.complete('price:TWSE','2026-10-21');assert.equal(calendarCalls,1);assert.equal(priceCalls,1);assert.equal(await fresh.m.nativeMarketDate('TWSE'),'2026-10-21');}
 finally{globalThis.fetch=oldFetch;globalThis.performance=oldPerformance;fresh.sqlite.close();globalThis.__v2env=vars;}
});
test('contradictory counts, unsafe units and duplicated official rows cannot change a trusted publication',async()=>{
 const day=(await m.nativeDay('TWSE','2026-10-22')).data,before=await m.nativePublicationVersions(),key='official-price-day:TWSE:2026-10-22';
 await assert.rejects(m.describeNativePublication(key,{...day,recordCount:day.rows.length+1},day.tradeDate),/COUNT_INVALID/);
 await assert.rejects(m.describeNativePublication(key,{...day,rows:day.rows.map((r,i)=>i?r:{...r,volume:0.25})},day.tradeDate),/UNITS_INVALID/);
 await assert.rejects(m.describeNativePublication(key,{...day,rows:[day.rows[0],day.rows[0],...day.rows.slice(2)]},day.tradeDate),/ROW_IDENTITY_INVALID/);
 assert.deepEqual(await m.nativePublicationVersions(),before);
});
test('server-pinned owner pilot publishes exactly one real official date through both original pipelines',async()=>{
 const fresh=await persistenceHarness(),oldFetch=fetch;fresh.vars.SOURCE_UPDATER_OWNER_USER_ID='synthetic-pilot-owner';fresh.vars.SOURCE_UPDATER_PILOT_DATE='2026-10-21';
 const legacyId='premium-update-v24:institutional:TWSE',legacy=JSON.stringify({dataset:'institutional:TWSE',cursor:'2026-10-14',status:'partial',stage:'materialize',work:{stage:'complete',key:'institutional-history:market:TWSE:2026-10-14'}});fresh.sqlite.prepare('INSERT INTO market_snapshot_jobs VALUES(?,0,?)').run(legacyId,legacy);
 const dates=new Set();globalThis.fetch=async input=>{const u=new URL(input);assert.equal(u.origin,'https://www.twse.com.tw');if(u.pathname.includes('holidaySchedule'))return Response.json(holidays);dates.add(u.searchParams.get('date'));assert.equal(u.searchParams.get('date'),'20261021');return Response.json(fixture(u.pathname.endsWith('/T86')?'institutional':'price','2026-10-21'));};
 // Synthetic old index anchors only: pilot must not backfill the intervening days.
 for(const key of ['official-price-day:TWSE:','institutional-history:market:TWSE:'])fresh.sqlite.prepare('INSERT INTO data_snapshots VALUES(?,?,?,?)').run(key+'2026-10-15','{}','2026-10-15',1);
 try{let result;for(let i=0;i<400;i++){clock+=1000;const req=new Request('https://source.invalid/api/source-update',{method:'POST',headers:{Origin:'https://source.invalid','Sec-Fetch-Site':'same-origin','Content-Type':'application/json','X-Stock-Lens-Update':'native-v1','oai-authenticated-user-id':'synthetic-pilot-owner'},body:JSON.stringify({action:i?'continue':'check'})});const response=await fresh.m.nativeBrowserUpdate(req,fresh.vars);result=await response.json();assert.equal(response.status,200,JSON.stringify(result));if(result.status==='current')break;}assert.equal(result.status,'current');assert.equal(result.pilotDate,'2026-10-21');assert.equal(result.datasets.length,2);assert(result.datasets.every(e=>e.publishedDate==='2026-10-21'));assert.deepEqual([...dates],['20261021']);const publications=await fresh.m.nativePublicationVersions();assert.equal(publications.length,2);assert.equal(publications.find(p=>p.dataset==='price:TWSE').recordCount,1245);assert.equal(publications.find(p=>p.dataset==='institutional:TWSE').recordCount,1079);assert.equal(fresh.sqlite.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').get(legacyId).payload,legacy);assert.equal(fresh.sqlite.prepare("SELECT COUNT(*) n FROM market_snapshot_jobs WHERE id LIKE 'premium-update-v24:%:pilot:2026-10-21'").get().n,2);}
 finally{globalThis.fetch=oldFetch;fresh.sqlite.close();globalThis.__v2env=vars;}
});
test.after(()=>{globalThis.fetch=originalFetch;Date.now=originalClock;sqlite.close();});
