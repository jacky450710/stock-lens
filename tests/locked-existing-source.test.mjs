import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,loadRuntime} from './v2-runtime.mjs';
import {loadTS} from './load-ts.mjs';
const db=runtime(),env=globalThis.__v2env;
const {DIAGNOSTICS}=await loadRuntime('lib/writer-diagnostics-protocol.ts');
const {normalizeFugle60m}=await loadTS('lib/fugle-60m.ts');
const data=[];for(let ago=26;ago>=1;ago--){const d=new Date(Date.now()-ago*86400000),date=new Date(d.getTime()+8*3600000).toISOString().slice(0,10);if([0,6].includes(new Date(date).getUTCDay()))continue;for(let h=9;h<=13;h++)data.push({date:`${date}T${h.toString().padStart(2,'0')}:00:00+08:00`,open:100,high:102,low:99,close:101,volume:10});}
// Entirely synthetic payload. HTTP never leaves this process.
const snapshot=normalizeFugle60m({symbol:'2330',exchange:'TWSE',market:'TSE',timeframe:'60',data},'2330','上市');
Object.assign(env,{PREMIUM_DATA_UPSTREAM:DIAGNOSTICS.sourceUrl,PREMIUM_DATA_DISPATCH_TOKEN:'SYNTHETIC-NOT-A-CREDENTIAL'});
const m=await loadRuntime('lib/membership.ts'),store=await loadRuntime('lib/server-snapshot.ts'),route=await loadRuntime('app/api/intraday/route.ts');
const request=cookie=>new Request('https://locked.synthetic.invalid/api/intraday?id=2330',{headers:{cookie:cookie||''}});
const changes=()=>Number(db.prepare('SELECT total_changes() n').get().n);
let cookie='',calls=0;
const original=globalThis.fetch;
globalThis.fetch=async(url,init)=>{calls++;assert.equal(String(url),DIAGNOSTICS.sourceUrl+'/api/intraday?id=2330');assert.equal(init.headers['OAI-Sites-Authorization'],'Bearer SYNTHETIC-NOT-A-CREDENTIAL');assert.equal(init.redirect,'manual');return Response.json(snapshot)};
test('actual Locked admission denies anonymous and forged sessions before protected Source/cache writes',async()=>{const before=changes();for(const c of ['', 'stock_lens_session=forged'])assert.equal((await route.GET(request(c))).status,401);assert.equal(calls,0);assert.equal(changes(),before)});
test('actual authenticated reader uses protected Source once then exact trusted local cache without charging credits',async()=>{const account=await m.createAccount('source-reader@synthetic.invalid','synthetic test password');cookie=(await m.createSession(account.id)).split(';')[0];const first=await route.GET(request(cookie));assert.equal(first.status,200);const body=await first.json();assert.equal(body.bars.length,snapshot.bars.length);assert.equal(body.source,'fugle');assert.equal(calls,1);assert.match(first.headers.get('cache-control'),/private.*no-store/);const saved=await store.readSnapshot('intraday60:2330',true);assert.equal(saved.data.symbol,'2330');const before=changes();const cached=await route.GET(request(cookie));assert.equal(cached.status,200);assert.equal((await cached.json()).cacheStatus,'snapshot');assert.equal(calls,1);assert.equal(changes(),before);assert.equal((await m.readMember(account.id)).remaining,5)});
test('zero-quota denial still stops new symbols without Source calls or writes',async()=>{db.prepare('UPDATE members SET credits=0').run();const before=changes();assert.equal((await route.GET(new Request('https://locked.synthetic.invalid/api/intraday?id=2454',{headers:{cookie}}))).status,402);assert.equal(calls,1);assert.equal(changes(),before)});
test('isolated test teardown',()=>{globalThis.fetch=original;db.close()});
