import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {readFileSync,readdirSync} from 'node:fs';
import {Miniflare,createFetchMock} from 'miniflare';import {loadRuntime} from './v2-runtime.mjs';import {loadTS} from './load-ts.mjs';
// Explicit synthetic fixtures: real compiled Worker / local D1, never a production database.
const mode=process.env.TEST_VARIANT||'locked',base='http://localhost',mock=createFetchMock();mock.disableNetConnect();
let providerPayload=null,requests=[];const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'live-quote-smoke'},bindings:{STOCK_LENS_MODE:mode,MEMBERSHIP_ADMIN_EMAIL:'owner@example.com',MEMBERSHIP_OWNER_BOOTSTRAP:'1'},assets:{directory:resolve('dist/client'),binding:'ASSETS',routerConfig:{has_user_worker:true}},outboundService:async request=>{const url=new URL(request.url);requests.push(url.hostname+url.pathname);if(url.hostname==='mis.twse.com.tw'&&providerPayload)return Response.json(providerPayload);return new Response('test provider unavailable',{status:503})}});
let count=0;
try{
 const db=await mf.getD1Database('DB');for(const file of readdirSync('drizzle-v2').filter(f=>f.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle-v2/'+file,'utf8').split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 globalThis.__v2env={DB:db,STOCK_LENS_MODE:mode};const {writeSnapshot,readSnapshot}=await loadRuntime('lib/server-snapshot.ts');const {validateLiveQuote,taipeiDate}=await loadTS('lib/live-market.ts'),{latestCompletedDate}=await loadTS('lib/data-integrity.ts');
 const now=new Date(),today=taipeiDate(now),previousDate=latestCompletedDate(new Date(today+'T09:00:00+08:00')),bar={symbol:'2330',market:'上市',date:previousDate,tradeDate:previousDate,open:9.75,high:9.9,low:9.7,close:9.8,volume:5000000,previousClose:9.75,previousTradeDate:latestCompletedDate(new Date(previousDate+'T09:00:00+08:00')),change:.05,changePct:.05/9.75*100,source:'TWSE',changeUnavailable:false};
 await writeSnapshot('stock:2330',{id:'2330',name:'台積電',market:'上市',source:'TWSE',bars:[bar]},previousDate);
 const old=validateLiveQuote({id:'2330',market:'上市',price:9.8,open:9.8,high:9.9,low:9.75,volume:1000000,previous:9.8,previousTradeDate:previousDate,tradeDate:today,time:new Date(Date.now()-120000).toISOString(),source:'TWSE MIS',canonical:false});await writeSnapshot('live-quote:2330',old,today);
 let cookie='';if(mode==='locked'){let r=await mf.dispatchFetch(base+'/api/quote?id=2330');assert.ok([401,403].includes(r.status));count++;r=await mf.dispatchFetch(base+'/api/member',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({action:'signup',email:'owner@example.com',password:'secure test password 123',passwordConfirm:'secure test password 123'})});assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0]}
 const request=async(refresh=false)=>{const r=await mf.dispatchFetch(base+'/api/quote?id=2330'+(refresh?'&refresh=1':''),{headers:cookie?{Cookie:cookie}:{}});assert.equal(r.status,200);return r.json()};
 // With all upstream access disabled, the saved quote is still immediately available.
 const cached=await request();assert.equal(cached.cacheStatus,'snapshot');assert.equal(cached.price,9.8);assert.equal(requests.length,0);count++;
 const stamp=new Date(Date.now()-2000).toLocaleTimeString('en-GB',{timeZone:'Asia/Taipei',hour12:false}),payload={msgArray:[{c:'2330',ex:'tse',d:today.replaceAll('-',''),t:stamp,z:'9.85',o:'9.80',h:'9.90',l:'9.75',v:'1234',y:'9.80'}]};
 providerPayload=payload;
 const fresh=await request(true);assert.equal(fresh.price,9.85);assert.equal(fresh.volume,1234000);assert.equal(fresh.previousTradeDate,previousDate);assert.ok(Math.abs(fresh.change-.05)<1e-8);count++;
 const saved=await readSnapshot('live-quote:2330');assert.equal(saved.data.price,9.85);assert.equal(saved.data.integrityVersion,'live-integrity-v1');count++;
 const daily=await readSnapshot('stock:2330');assert.equal(daily.data.bars.length,1);assert.equal(daily.data.bars[0].close,9.8);assert.equal(daily.data.bars[0].date,previousDate);count++;
 const invalid=structuredClone(payload);invalid.msgArray[0].h='1';providerPayload=invalid;
 const retained=await request(true);assert.equal(retained.failed,true);assert.equal(retained.price,9.85);assert.equal((await readSnapshot('live-quote:2330')).generation,saved.generation);count++;
 await assert.rejects(()=>writeSnapshot('live-quote:2330',{...saved.data,volume:-1},today));assert.equal((await readSnapshot('live-quote:2330')).generation,saved.generation);count++;
 // TPEx must choose its own channel, with the same D1 integrity and volume contract.
 const otcBar={...bar,symbol:'6488',market:'上櫃',source:'TPEx'};await writeSnapshot('stock:6488',{id:'6488',name:'環球晶',market:'上櫃',source:'TPEx',bars:[otcBar]},previousDate);providerPayload={msgArray:[{...payload.msgArray[0],c:'6488',ex:'otc'}]};let response=await mf.dispatchFetch(base+'/api/quote?id=6488&refresh=1',{headers:cookie?{Cookie:cookie}:{}});assert.equal(response.status,200);const otc=await response.json();assert.equal(otc.market,'上櫃');assert.equal(otc.source,'TPEx MIS');assert.equal(otc.price,9.85);assert.equal((await readSnapshot('live-quote:6488')).data.volume,1234000);count++;
 console.log('PASS',mode,'compiled production Worker + local D1 quote checks:',count,'(synthetic fixtures, no production runtime assertion)');
}finally{await mf.dispose();await mock.close()}
