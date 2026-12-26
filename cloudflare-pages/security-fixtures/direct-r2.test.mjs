import {maCrossPublication} from './ma-cross-data.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {securityFixture} from './locked-security-fixture.mjs';import {sample} from './dual-nas-scale.mjs';import {loadRuntime} from './runtime.mjs';
const f=await securityFixture(),member=await f.signup('direct-r2@synthetic.invalid'),fixture=sample(),gatewayFetch=fetch;let reads=0,external=0;
f.env.LOCKED_V2_READER_TRANSPORT='r2-binding';delete f.env.LOCKED_V2_READER_SECRET;delete f.env.LOCKED_V2_MARKET_READER_URL;
f.env.STOCK_LENS_R2={async get(path){reads++;const bytes=fixture.map.get(path);return bytes?{size:bytes.length,uploaded:new Date('2026-11-12T12:00:00Z'),body:new Response(bytes).body}:null;},async head(path){return this.get(path);}};
globalThis.fetch=async(input,init)=>{if(String(input).includes('supabase.co/functions/'))return gatewayFetch(input,init);external++;throw Error('EXTERNAL_SOURCE_MUST_NOT_BE_CALLED');};
const handle=f.access.withLockedApi(()=>{throw Error('NO_LOCAL_MUTATIONS')});test.after(()=>f.close());
test('native R2 refuses anonymous and forged identities before any object read',async()=>{for(const cookie of ['','stock_lens_session=forged'])assert.equal((await handle(f.req('/api/today-dashboard?meta=1',cookie))).status,401);assert.equal(reads,0);assert.equal(external,0);});
test('stock institutional reads reject missing or forged membership before accessing any publication',async()=>{
 const before=reads;
 for(const cookie of ['','stock_lens_session=forged']){
  for(const path of ['/api/institutional?symbol=3037','/api/institutional?symbol=3037&before=', '/api/stock?id=3037&secondary=1&dataset=institutional&refresh=1']){
   const response=await handle(f.req(path,cookie));
   assert.equal(response.status,401);
   assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  }
 }
 assert.equal(reads,before);
});
test('real admission hydrates121 shards, both markets and 66 sectors with zero Source calls or charges',async()=>{const before=await f.footprint(),parts=[],stocks=[];let cursor=0,root,gen='';do{const r=await handle(f.req('/api/today-dashboard?'+new URLSearchParams({cursor:String(cursor),...(gen?{generation:gen}:{refresh:'1'})}),member.tokenCookie));assert.equal(r.status,200,await r.clone().text());const data=await r.json();gen=data.generationId;root=data.snapshot||root;stocks.push(...data.stocks);parts.push(data.analytics);cursor=data.nextCursor;}while(cursor!==null);assert.equal(stocks.length,1955);assert.equal(stocks.filter(s=>s.market==='TWSE').length,1058);assert.equal(stocks.filter(s=>s.market==='TPEx').length,897);const {mergeNasAnalytics}=await loadRuntime('lib/nas-analytics.ts'),merged=mergeNasAnalytics(root,parts,false);assert.equal(merged.snapshot.sectors.filter(s=>s.daily.some(d=>d.amount!==null)).length,66);assert.equal(external,0);assert.deepEqual(await f.footprint(),before);});
test('native binding keeps path closure and byte-size checks and never acts as a write proxy',async()=>{const {createNasObjectReader}=await loadRuntime('lib/nas-institutional-reader.ts');const read=createNasObjectReader({account:'a'.repeat(32),bucket:'stock-lens-private',accessKey:'',secretKey:''});const before=reads;for(const path of ['../secret','SQLite.db','institutional/TWSE/2330.json','market_latest.json?x=1'])await assert.rejects(read(path),/R2_PATH_INVALID/);assert.equal(reads,before);assert((await read('institutional_latest.json')).length>0);const saved=f.env.STOCK_LENS_R2;f.env.STOCK_LENS_R2={get:async()=>({size:3,body:new Response(new Uint8Array(2)).body})};await assert.rejects(read('market_latest.json'),/R2_SIZE_MISMATCH/);f.env.STOCK_LENS_R2=saved;});
test('Locked reads private R2 objects without touching the Cache API',async()=>{
 const {createNasObjectReader,nasHash}=await loadRuntime('lib/nas-institutional-reader.ts');
 const oldCache=globalThis.caches,oldBinding=f.env.STOCK_LENS_R2,entries=new Map();
 const bytes=new TextEncoder().encode('{"generationId":"fixture"}');
 let gets=0;
 globalThis.caches={default:{
  match:async key=>{const hit=entries.get(key);return hit&&new Response(hit.bytes,{headers:hit.headers});},
  put:async(key,response)=>entries.set(key,{headers:response.headers,bytes:await response.arrayBuffer()}),
 }};
 f.env.STOCK_LENS_R2={get:async()=>{gets++;return {size:bytes.length,body:new Response(bytes).body};}};
 try{
  const read=createNasObjectReader({account:'a'.repeat(32),bucket:'stock-lens-private',accessKey:'',secretKey:''});
  const path='generations/fixture/daily/TWSE/23.json';
  assert.deepEqual(await read(path),bytes);
  assert.deepEqual(await read(path),bytes);
  assert.equal(gets,2);
  assert.equal(entries.size,0);
  assert.equal(await nasHash(new Uint8Array([0,1,2,3]).subarray(1,3)),await nasHash(Uint8Array.of(1,2)));
  await read('latest.json');await read('latest.json');
  assert.equal(gets,4);
 }finally{
  globalThis.caches=oldCache;
  f.env.STOCK_LENS_R2=oldBinding;
 }
});
test('suspended and zero-credit identities are still denied before bulk R2',async()=>{await f.pg.query('update locked_v2.members set credits=0 where id=$1',[member.member.id]);const before=reads;assert.equal((await handle(f.req('/api/today-dashboard?meta=1',member.tokenCookie))).status,402);await f.pg.query('update locked_v2.members set suspended=1 where id=$1',[member.member.id]);assert.equal((await handle(f.req('/api/today-dashboard?roots=1',member.tokenCookie))).status,401);assert.equal(reads,before);assert.equal(external,0);});
test('admin adds credits atomically and idempotently, preserving used count and status',async()=>{const admin=await f.signup('synthetic-admin@synthetic.invalid');await f.pg.query("update locked_v2.members set role='admin' where id=$1",[admin.member.id]);await f.pg.query('update locked_v2.members set suspended=0,credits=2 where id=$1',[member.member.id]);const request=f.req('/api/admin/members',admin.tokenCookie,'POST',{}),p={memberId:member.member.id,action:'add_quota',delta:3,note:'isolated fixture',operationId:crypto.randomUUID()},before=(await f.adapter.sessionOperation(request,'admin_list',{memberId:member.member.id})).member;await f.adapter.sessionOperation(request,'admin_action',p);await f.adapter.sessionOperation(request,'admin_action',p);const after=(await f.adapter.sessionOperation(request,'admin_list',{memberId:member.member.id})).member;assert.equal(after.remaining,before.remaining+3);assert.equal(after.quota,before.quota+3);assert.equal(after.used,before.used);assert.equal(after.status,before.status);await assert.rejects(f.adapter.sessionOperation(f.req('/api/admin/members',member.tokenCookie,'POST',{}),'admin_action',{...p,operationId:crypto.randomUUID()}));});

test('Gooaye stream authenticates before each private R2 read',async()=>{
 const user=await f.signup('gooaye@synthetic.invalid');
 const path='/api/today-dashboard?screen=gooaye-mentions';
 const key='gooaye-mentions.json',bytes=new TextEncoder().encode('{"mentions":{}}');
 const saved=globalThis.caches,cache=new Map(),before=reads;
 fixture.map.set(key,bytes);
 globalThis.caches={default:{
  match:async key=>cache.get(key)?.clone(),
  put:async(key,response)=>{cache.set(key,response);},
 }};
 try{
  for(const cookie of [user.tokenCookie,'',user.tokenCookie]){
   const result=await handle(f.req(path,cookie));
   assert.equal(result.status,cookie?200:401);
   assert.equal(result.headers.get('Cache-Control'),'private, no-store');
   if(cookie)assert.deepEqual(await result.json(),{mentions:{}});
  }
  assert.equal(reads-before,2);
  assert.equal(cache.size,0);
 }finally{
  globalThis.caches=saved;
  fixture.map.delete(key);
 }
});

test('TDCC stream requires a valid entitled member and stays out of the Cache API and trial ledger',async()=>{
 const user=await f.signup('tdcc@synthetic.invalid');
 const paths={'/api/tdcc?symbol=2330':'tdcc/2330.json','/api/tdcc-summary':'tdcc/latest_summary.json'};
 const body='{"schemaVersion":1,"symbol":"2330","history":[]}';
 const before=reads,saved=globalThis.caches,footprint=await f.footprint();
 for(const key of Object.values(paths))fixture.map.set(key,new TextEncoder().encode(body));
 let cacheCalls=0;
 globalThis.caches={default:{match:async()=>{cacheCalls++;},put:async()=>{cacheCalls++;}}};
 try{
  for(const path of Object.keys(paths))for(const cookie of ['', 'stock_lens_session=forged',user.tokenCookie]){
   const response=await handle(f.req(path,cookie));
   assert.equal(response.headers.get('Cache-Control'),'private, no-store');
   if(cookie===user.tokenCookie){
    assert.equal(response.status,200,await response.clone().text());
    assert.equal(await response.text(),body);
   }else assert.equal(response.status,401);
  }
  assert.equal(reads-before,2);
  assert.equal(cacheCalls,0);
  assert.deepEqual(await f.footprint(),footprint);
 }finally{
  globalThis.caches=saved;
  for(const key of Object.values(paths))fixture.map.delete(key);
 }
});


test('market crossover pages and aggregate require a member and keep the existing quota and cache boundary',async()=>{
 const path='/api/today-dashboard?screen=ma-cross';
 const aggregate='/api/today-dashboard?screen=ma-cross-market',hot='/api/today-dashboard?screen=hot-history-market';
 const before=reads,old=f.env.STOCK_LENS_R2,pub=maCrossPublication(),savedFetch=globalThis.fetch,savedCaches=globalThis.caches;
 let pages=0,cacheCalls=0;
 globalThis.caches={default:{async match(){cacheCalls++;},async put(){cacheCalls++;}}};
 globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input));
  if(url.pathname!=='/api/today-dashboard')return savedFetch(input,init);
  pages++;
  const screen=url.searchParams.get('screen');
  assert(['ma-cross','hot-history'].includes(screen));
  assert.equal(url.search,'?screen='+screen+'&cursor=6&generation='+pub.generationId);
  assert.equal(init.headers,undefined);
  return Response.json({kind:screen,asOf:pub.targetTradeDate,generationId:pub.generationId,
   totalShards:7,cursor:6,nextCursor:null,failed:[],records:[],
   sources:['generations/'+pub.generationId+'/daily/TWSE/29.json']});
 };
 f.env.STOCK_LENS_R2={async get(key){
  reads++;
  const bytes=pub.objects.get(key);
  return bytes?{size:bytes.length,body:new Response(bytes).body}:null;
 }};
 try{
  const trends='/api/today-dashboard?screen=hot-trends&date='+pub.targetTradeDate+'&symbols=TWSE%3A2330';
  for(const endpoint of [path,aggregate,hot,trends]){
   const denied=await handle(f.req(endpoint));
   assert.equal(denied.status,401);
   assert.equal(denied.headers.get('Cache-Control'),'private, no-store');
  }
  assert.equal(pages,0);
  assert.equal(reads,before);
  const testMember=await f.signup('ma-cross@synthetic.invalid');
  const footprint=await f.footprint();
  const accepted=await handle(f.req(path,testMember.tokenCookie));
  assert.equal(accepted.status,200,await accepted.clone().text());
  assert.equal(accepted.headers.get('Cache-Control'),'private, no-store');
  const body=await accepted.json();
  assert.equal(body.records.find(item=>item.symbol==='2330').maCross.three,true);
  assert.equal(body.nextCursor,6);
  const whole=await handle(f.req(aggregate,testMember.tokenCookie));
  assert.equal(whole.status,200,await whole.clone().text());
  assert.equal(whole.headers.get('Cache-Control'),'private, no-store');
  assert.equal((await whole.json()).sources.length,7);
  const ranking=await handle(f.req(hot,testMember.tokenCookie));
  assert.equal(ranking.status,200,await ranking.clone().text());
  assert.equal(ranking.headers.get('Cache-Control'),'private, no-store');
  const publication=await ranking.json();
  assert.equal(publication.kind,'hot-history-market');
  assert.equal(publication.records.find(item=>item.symbol==='2330').closes.length,20);
  const preview=await handle(f.req(trends,testMember.tokenCookie));
  assert.equal(preview.status,200,await preview.clone().text());
  assert.equal(preview.headers.get('Cache-Control'),'private, no-store');
  assert.equal((await preview.json()).records[0].industry,'半導體業');
  assert.equal(pages,2);
  assert.equal(cacheCalls,0);
  assert.deepEqual(await f.footprint(),footprint);
 }finally{f.env.STOCK_LENS_R2=old;globalThis.fetch=savedFetch;globalThis.caches=savedCaches;}
});
test('Worker admission and a recreated route Request share only one session lookup per dispatch',async()=>{
 const account=await f.signup('request-scope@synthetic.invalid');
 const request=f.req('/api/today-dashboard?meta=1',account.tokenCookie);
 const dispatch=()=>f.access.withLockedRequest(request,async()=>{
  const denial=await f.access.checkLockedRequest(request);
  if(denial)return denial;
  const anonymous=await handle(f.req('/api/today-dashboard?meta=1',''));
  assert.equal(anonymous.status,401);
  return handle(new Request(request));
 });
 for(let i=0;i<2;i++){
  const start=f.operations.length;
  const response=await dispatch();
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual(f.operations.slice(start),['read_session']);
 }
 await f.member.logout(request);
 const denial=await dispatch();
 assert.equal(denial.status,401);
 assert.equal(denial.headers.get('Cache-Control'),'private, no-store');
});
test('eight simultaneous private reads share validated bytes and a failed flight never survives a retry',async()=>{
 const {createNasObjectReader}=await loadRuntime('lib/nas-institutional-reader.ts');
 const saved=f.env.STOCK_LENS_R2,bytes=new TextEncoder().encode('{"generationId":"fixture"}');
 let gets=0,missing=true;
 f.env.STOCK_LENS_R2={async get(){gets++;await new Promise(resolve=>setImmediate(resolve));return missing?null:{size:bytes.length,body:new Response(bytes).body};}};
 const read=()=>createNasObjectReader({account:'a'.repeat(32),bucket:'stock-lens-private',accessKey:'',secretKey:''})('generations/fixture/daily/TWSE/23.json');
 try{
  const failed=await Promise.allSettled(Array.from({length:8},read));
  assert(failed.every(r=>r.status==='rejected'));
  assert.equal(gets,1);
  missing=false;
  for(const result of await Promise.all(Array.from({length:8},read)))assert.deepEqual(result,bytes);
  assert.equal(gets,2);
  await read();
  assert.equal(gets,3);
 }finally{f.env.STOCK_LENS_R2=saved;}
});
test('an outage on both institutional feeds remains private and never opens member D1',async()=>{
 const account=await f.signup('flow-outage@synthetic.invalid');
 const before=await f.footprint();
 const response=await handle(f.req('/api/market-flow',account.tokenCookie));
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 const data=await response.json();
 assert.equal(data.empty,true);
 assert.deepEqual(data.rows,[]);
 assert.equal(data.dataDate,null);
 assert.deepEqual(await f.footprint(),before);
});
