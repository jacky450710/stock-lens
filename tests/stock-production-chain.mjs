import {Miniflare,createFetchMock} from 'miniflare';
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
const fixtures=new Map();
for(const symbol of ['2330','2409','0050','2317','4958','6488','0001']){
 if(['2330','6488'].includes(symbol)){const d=JSON.parse(readFileSync(`tests/fixtures/phase3/${symbol}.json`));fixtures.set(symbol,{...d,inputKind:'recorded provider fixture'});continue}
 const dates=Array.from({length:100},(_,i)=>new Date(Date.UTC(2025,0,1+i))).filter(d=>![0,6].includes(d.getUTCDay())).map(d=>d.toISOString().slice(0,10));
 const bars=dates.map((date,i)=>({date,open:100+i,high:102+i,low:99+i,close:101+i,volume:1000000+i}));
 fixtures.set(symbol,{id:symbol,market:'上市',name:symbol==='4958'?'ZHEN DING TECHNOLOGY HOLDING':symbol,bars,actions:symbol==='0001'?[]:[{date:dates[35],beforePrice:bars[34].close,afterPrice:bars[34].close-5}],source:'controlled provider fixture — local tests only',inputKind:'controlled provider fixture'});
}
const mock=createFetchMock();mock.disableNetConnect();
for(const [symbol,d] of fixtures){
 const suffix=d.market==='上櫃'?'TWO':'TW';
 mock.get('https://api.finmindtrade.com').intercept({path:new RegExp(`data_id=${symbol}(?:&|$)`)}).reply(402,'quota test').persist();
 const events={dividends:Object.fromEntries(d.actions.map((a,i)=>[i,{date:Date.parse(a.date+'T00:00:00Z')/1000,amount:a.beforePrice-a.afterPrice}]))};
 if(symbol==='0050')events.splits={split:{date:Date.parse(d.bars[35].date+'T00:00:00Z')/1000,numerator:4,denominator:1}};
 mock.get('https://query1.finance.yahoo.com').intercept({path:new RegExp(`/v8/finance/chart/${symbol}\\.${suffix}\\?`)}).reply(200,{chart:{result:[{meta:{symbol:`${symbol}.${suffix}`},timestamp:d.bars.map(b=>Date.parse(b.date+'T00:00:00Z')/1000),events}]}}).persist();
}
const options={modules:true,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],scriptPath:resolve('dist/server/index.js'),modulesRoot:resolve('dist/server'),compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'site-creator-d1'},d1Persist:resolve('/workspace/work/stock-chain-d1-'+Date.now()),bindings:{STOCK_LENS_MODE:'unlocked'},fetchMock:mock};const mf=new Miniflare(options);
const results=[];
try{
 const db=await mf.getD1Database('DB');
 for(const f of readdirSync('drizzle-v2').filter(f=>f.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle-v2/'+f,'utf8').split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const snapshot=async(key,data,date)=>{const json=JSON.stringify(data),chunks=[];for(let i=0;i<json.length;i+=16000)chunks.push(json.slice(i,i+16000));for(let i=0;i<chunks.length;i++)await db.prepare('INSERT INTO data_snapshot_chunks (key,chunk_index,payload) VALUES (?,?,?)').bind('seed:'+key,i,chunks[i]).run();await db.prepare('INSERT INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,data_date=excluded.data_date,updated_at=excluded.updated_at').bind(key,`@chunks:seed:${key}:${chunks.length}`,date,Date.now()).run()};
 for(const [id,base] of fixtures){
  await snapshot('stock:'+id,base,base.bars.at(-1).date);
  for(let i=0;i<24;i++){const month=new Date(Date.UTC(2023,i,1)).toISOString().slice(0,7);await db.prepare('INSERT INTO monthly_revenue_history (symbol,revenue_month,payload,source,updated_at) VALUES (?,?,?,?,?)').bind(id,month,JSON.stringify({month,revenue:100000000+i*1000000}),'controlled revenue fixture — local tests only',Date.now()).run()}
  await snapshot('v2:detail:'+id,{datasets:{revenue:{status:'ready',value:{rows:[{month:'2024-12',revenue:123000000}]}}}},base.bars.at(-1).date);
  const response=await mf.dispatchFetch(`http://localhost/api/stock?history=1&adjusted=1&id=${id}`),data=await response.json();
  assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.adjustmentStatus,'VALIDATED');assert.equal(data.symbol,id);assert.equal(data.adjusted.length,base.bars.length);assert.match(data.adjustmentVersion,/^[a-f0-9]{64}$/);
  if(id==='0001')assert.ok(data.adjusted.every((b,i)=>b.close===data.raw[i].close));else assert.ok(data.adjusted.some((b,i)=>b.close!==data.raw[i].close));assert.equal(data.adjusted.at(-1).close,data.raw.at(-1).close);assert.ok(data.adjusted.every((b,i)=>b.volume===data.raw[i].volume));
  const count=await db.prepare('SELECT COUNT(*) n FROM adjusted_price_history WHERE symbol=?').bind(id).first();assert.equal(count.n,base.bars.length);
  const readAgain=await mf.dispatchFetch(`http://localhost/api/stock?history=1&id=${id}`);assert.equal((await readAgain.json()).adjusted.length,base.bars.length);
  const detail=await mf.dispatchFetch(`http://localhost/api/stock?secondary=1&id=${id}`),d=await detail.json();assert.equal(d.revenue.length,24);assert.equal(d.revenueTrends.threeMonth.length,3);assert.equal(d.revenueTrends.sixMonth.length,6);assert.ok(Math.abs(d.revenue.at(-1).yoy-(123/111-1)*100)<1e-8);assert.ok(Math.abs(d.revenue.at(-1).mom-(123/122-1)*100)<1e-8);
  results.push({symbol:id,inputKind:base.inputKind,status:'pass',adjustedRows:count.n,latestDate:data.latestDataDate,revision:data.adjustmentVersion,oldPriceChanged:id!=='0001',latestCloseUnchanged:true,volumeUnchanged:true,revenueMonths:24});
 }
 await mf.setOptions({...options,bindings:{STOCK_LENS_MODE:'locked'}});const denied=await mf.dispatchFetch('http://localhost/api/stock?history=1&adjusted=1&id=2330');assert.equal(denied.status,401);
 const count=await db.prepare('SELECT COUNT(*) n FROM adjusted_price_history').first();
 mkdirSync('/workspace/work',{recursive:true});writeFileSync('/workspace/work/stock-production-chain-results.json',JSON.stringify({runtime:'built production Worker + real local D1 binding',liveProduction:false,results,adjustedRows:count.n},null,2));
 console.log(JSON.stringify({runtime:'built production Worker + real local D1 binding',results,adjustedRows:count.n}));
}finally{await mf.dispose();await mock.close()}
