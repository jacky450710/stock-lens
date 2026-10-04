import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const date='2026-09-30';
const {fetchTpexDailyClose}=await loadTS('lib/market-acquisition.ts');
const {validateMarketSource}=await loadTS('lib/market-ingestion-v2.ts');
const rows=Array.from({length:101},(_,i)=>({symbol:String(4000+i),name:'fixture',tradeDate:date,open:100,high:102,low:99,close:101,previousClose:100,change:1,changePercent:1,volume:1000,turnoverValue:101000,source:'isolated fixture',raw:{}}));

test('Sites TPEx adapter uses only the existing backend and preserves response dates',async()=>{
 const original=globalThis.fetch,urls=[];
 try{
  globalThis.fetch=async(url,options)=>{
   const u=new URL(url);urls.push(u);
   assert.equal(u.hostname,'bgbafoduqrbraehzzixf.supabase.co');
   assert.equal(u.searchParams.get('kind'),'tpex-daily-close');
   assert.equal(u.searchParams.get('date'),date);
   assert.ok(options.signal);
   return Response.json({requestedDate:date,responseDate:date,rows,attempts:['htm: HTTP 200']});
  };
  const attempts=[],actual=await fetchTpexDailyClose(date,s=>attempts.push(s));
  assert.equal(actual.length,101);assert.equal(urls.length,1);
  assert.ok(attempts.some(s=>s.includes('htm: HTTP 200')));
  assert.deepEqual(validateMarketSource({source:'TPEx',normalizedRows:actual},date),[]);
 }finally{globalThis.fetch=original}
});

test('backend errors, missing envelope, stale rows and duplicates never fall back to Worker TPEx requests',async()=>{
 const original=globalThis.fetch;
 try{
  const invalid=[{requestedDate:date,responseDate:'2026-09-29',rows},
   {requestedDate:date,responseDate:date,rows:[...rows.slice(0,-1),rows[0]]},
   {requestedDate:date,responseDate:date,rows:rows.map(r=>({...r,tradeDate:'2026-09-29'}))},
   {requestedDate:date,responseDate:date,rows:[]}];
  for(const payload of invalid){let calls=0;globalThis.fetch=async()=>{calls++;return Response.json(payload)};
   await assert.rejects(fetchTpexDailyClose(date));assert.equal(calls,1)}
  globalThis.fetch=async()=>new Response('unavailable',{status:502});
  await assert.rejects(fetchTpexDailyClose(date));
 }finally{globalThis.fetch=original}
});

test('stock-source rejects bad dates before fetch and applies the existing OHLC guard to official data',async()=>{
 const originalFetch=globalThis.fetch,originalDeno=globalThis.Deno;let handler,calls=0;
 try{
  globalThis.Deno={serve:fn=>{handler=fn}};
  await loadTS('supabase/functions/stock-source/index.ts');
  globalThis.fetch=async url=>{calls++;if(String(url).includes('/openapi/'))return new Response('',{status:503});
   return new Response(['資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額',
    ...rows.map(r=>`115/09/30,${r.symbol},fixture,101,1,100,102,99,1000,101000`)].join('\n'));
  };
  assert.equal((await handler(new Request('https://backend/?kind=tpex-daily-close&date=2026-02-30'))).status,502);
  assert.equal(calls,0);
  const accepted=await handler(new Request('https://backend/?kind=tpex-daily-close&date='+date));
  assert.equal(accepted.status,200);const payload=await accepted.json();
  assert.equal(payload.responseDate,date);assert.equal(payload.rows.length,101);
  globalThis.fetch=async url=>String(url).includes('/openapi/')?new Response('',{status:503}):new Response(['資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額',...rows.map(r=>`115/09/30,${r.symbol},fixture,101,1,100,1,99,1000,101000`)].join('\n'));
  const rejected=await handler(new Request('https://backend/?kind=tpex-daily-close&date='+date));
  assert.equal(rejected.status,502);assert.ok((await rejected.json()).errors.some(e=>e.startsWith('INVALID_OHLCV:')));
 }finally{globalThis.fetch=originalFetch;globalThis.Deno=originalDeno}
});
