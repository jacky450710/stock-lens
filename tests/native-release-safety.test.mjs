import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';
import {persistenceHarness,frozenLockedClient} from './native-persistence-harness.mjs';
const network=globalThis.fetch;
test('resource stop cannot be bypassed by moving from an earlier pilot to another date or normal job',async()=>{
 const h=await persistenceHarness();let calls=0;globalThis.fetch=async()=>{calls++;throw Error('SYNTHETIC_UPSTREAM_MUST_NOT_BE_CALLED');};
 h.sqlite.prepare('INSERT INTO market_snapshot_jobs VALUES(?,0,?)').run('premium-update-v24:price:TWSE:pilot:2026-10-21',JSON.stringify({dataset:'price:TWSE',pilotDate:'2026-10-21',status:'resource_exceeded',lastError:'1102',writerRelease:'premium-writer-v25b-1'}));
 try{for(const pilot of ['2026-10-22',undefined]){if(pilot)h.vars.SOURCE_UPDATER_PILOT_DATE=pilot;else delete h.vars.SOURCE_UPDATER_PILOT_DATE;const r=await h.step('price:TWSE','2026-10-22');assert.equal(r.status,200);assert.equal(r.data.result.status,'resource_exceeded',JSON.stringify({status:r.data.result.status,lastError:r.data.result.lastError}));assert.equal(r.data.result.lastError,'SOURCE_UPDATER_RESOURCE_REVIEW_REQUIRED');assert.equal(calls,0);assert(!h.sqlite.prepare('SELECT id FROM market_snapshot_jobs WHERE id=?').get('premium-update-v24:price:TWSE'+(pilot?':pilot:'+pilot:'')));}assert.equal((await h.m.nativePublicationVersions()).length,0);}
 finally{h.sqlite.close();globalThis.fetch=network;}
});

test('TWSE resource stop does not block the independent institutional dataset',async()=>{
 const h=await persistenceHarness();h.vars.SOURCE_UPDATER_PILOT_DATE='2026-10-22';h.sqlite.prepare('INSERT INTO market_snapshot_jobs VALUES(?,0,?)').run('premium-update-v24:price:TWSE:pilot:2026-10-21',JSON.stringify({dataset:'price:TWSE',pilotDate:'2026-10-21',status:'resource_exceeded',lastError:'1102'}));
 globalThis.fetch=async input=>{const u=new URL(input);assert.equal(u.origin,'https://www.twse.com.tw');const f=u.pathname.includes('holidaySchedule')?'twse-holidays-2026.json.gz':'twse-t86-official-20261022.json.gz';return Response.json(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/'+f))));};
 try{const r=await h.step('institutional:TWSE','2026-10-22');assert.equal(r.status,200);assert.equal(r.data.result.status,'partial');assert.equal(r.data.result.stage,'validate');assert(h.sqlite.prepare('SELECT id FROM market_snapshot_jobs WHERE id=?').get('premium-update-v24:institutional:TWSE:pilot:2026-10-22'));}finally{h.sqlite.close();globalThis.fetch=network;}
});
test('official calendar rejects oversized declared and streamed bodies before saving calendar or advancing a market head',async()=>{
 for(const withHeader of [true,false]){
  const h=await persistenceHarness();let calls=0;const original=JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz')));
  globalThis.fetch=async(input,init)=>{calls++;assert(new URL(input).pathname.includes('holidaySchedule'));assert.equal(init.redirect,'manual');return new Response(JSON.stringify({...original,padding:'x'.repeat(2000001)}),{headers:{'Content-Type':'application/json',...(withHeader?{'Content-Length':'2100000'}:{})}});};
  try{const r=await h.step('price:TWSE','2026-10-22');assert.equal(r.status,200);assert.equal(r.data.result.status,'blocked_validation');assert.equal(r.data.result.lastError,'SOURCE_BODY_TOO_LARGE');assert.equal(calls,1);assert.equal((await h.m.nativePublicationVersions()).length,0);assert(!h.sqlite.prepare('SELECT key FROM data_snapshots WHERE key=?').get('official-trading-calendar:TWSE:2026'));}
  finally{h.sqlite.close();globalThis.fetch=network;}
 }
});
test('official calendar refuses cross-host redirects instead of allowing an automatic follow',async()=>{
 const h=await persistenceHarness();let calls=0;globalThis.fetch=async(input,init)=>{calls++;assert.equal(new URL(input).origin,'https://www.twse.com.tw');assert.equal(init.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://unapproved.invalid/calendar'}});};
 try{const r=await h.step('price:TWSE','2026-10-22');assert.equal(r.data.result.status,'blocked_validation');assert.equal(r.data.result.lastError,'OFFICIAL_REDIRECT_REJECTED');assert.equal(calls,1);assert.equal((await h.m.nativePublicationVersions()).length,0);}finally{h.sqlite.close();globalThis.fetch=network;}
});

test('Writer disabled and proof missing still allow verified official reads and retained publications with zero D1 mutations',async()=>{
 const h=await persistenceHarness();const file=name=>JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/'+name)));
 globalThis.fetch=async input=>{const u=new URL(input);assert.equal(u.origin,'https://www.twse.com.tw');return Response.json(file(u.pathname.includes('holidaySchedule')?'twse-holidays-2026.json.gz':'twse-official-20261021.json.gz'));};
 try{await h.complete('price:TWSE','2026-10-21');h.vars.SOURCE_UPDATER_ENABLED='0';delete h.vars.SOURCE_UPDATER_RECOVERY_PROOF;const n=h.sqlite.prepare('SELECT total_changes() n').get().n;let officialCalls=0;const client=await frozenLockedClient({LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:h.m.MARKET_READER_ORIGIN+h.m.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:h.vars.MARKET_READER_V2_SECRET,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-only-private-transport'});
  globalThis.fetch=async(input,init)=>{const u=new URL(input);if(u.origin===h.m.MARKET_READER_ORIGIN)return h.m.marketReaderResponse(new Request(u,init));assert.equal(u.origin,'https://www.twse.com.tw');assert(u.pathname.includes('MI_INDEX'));officialCalls++;return Response.json(file(u.searchParams.get('date')==='20261021'?'twse-official-20261021.json.gz':'twse-official-20261022.json.gz'));};
  const live=await client.readLockedMarket('quote','2330');assert.equal(live.data.tradeDate,'2026-10-22');assert.equal(officialCalls,2);assert.equal((await h.m.nativeQuoteAfter('2330','1900-01-01')).tradeDate,'2026-10-21');assert.equal((await h.m.nativePublicationVersions('price:TWSE'))[0].tradeDate,'2026-10-21');assert.equal(h.sqlite.prepare('SELECT total_changes() n').get().n,n);
 }finally{h.sqlite.close();globalThis.fetch=network;}
});
