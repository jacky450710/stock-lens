import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadRuntime,runtime} from './v2-runtime.mjs';
const sqlite=runtime(),originalFetch=globalThis.fetch,clock=Date.now,originalCaches=globalThis.caches;
const captured=JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json'));
const endpoint='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes';
const alternative='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes';
const reset=()=>{globalThis.fetch=originalFetch;Date.now=clock;if(originalCaches===undefined)delete globalThis.caches;else globalThis.caches=originalCaches;};
test.afterEach(reset);test.after(()=>sqlite.close());

test('retained official selected fields: one bounded batch yields quote/heatmap prices and verified Change, zero DB writes',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true),live=await loadRuntime('lib/live-market.ts'),before=sqlite.prepare('SELECT total_changes() n').get().n;let calls=0;
 globalThis.fetch=async(input,init)=>{calls++;assert.equal(String(input),endpoint);assert.equal(init.redirect,'manual');assert(init.signal);return Response.json(captured.rows);};
 const r=await m.officialOnline('price','TPEx');assert.equal(calls,1);assert.equal(r.publication.date,captured.date);assert.equal(r.publication.recordCount,3);assert.equal(r.online.otcCoverage.verifiedChangeCount,3);assert.equal(r.publication.completeness,'partial');
 const map=m.onlineHeatmap(null,[r]);
 for(const raw of captured.rows){const id=raw.SecuritiesCompanyCode,q=m.onlineQuote(r.publication,id,r.online),row=map.stocks.find(r=>r.symbol===id);assert.equal(q.price,Number(raw.Close));assert.equal(q.change,Number(raw.Change));assert.equal(q.previous,Number(raw.Close)-Number(raw.Change));assert.equal(q.previousTradeDate,null);assert.equal(q.referenceTradeDate,captured.date);assert.equal(q.referenceMethod,'official-change');assert.equal(live.validateLiveQuote(q).changePercent,row.changePercent);assert.equal(row.turnoverValue,Number(raw.TransactionAmount));}
 assert.equal(sqlite.prepare('SELECT total_changes() n').get().n,before);
});
test('existing official fallback only: a primary /errors redirect is not parsed or followed, fallback must pass validation',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true),requests=[];
 globalThis.fetch=async(input,init)=>{requests.push(String(input));assert.equal(init.redirect,'manual');return String(input)===endpoint?new Response(null,{status:302,headers:{Location:'/errors'}}):Response.json(captured.rows);};
 const r=await m.officialOnline('price','TPEx');assert.deepEqual(requests,[endpoint,alternative]);assert.equal(r.publication.source,alternative);assert.equal(r.publication.date,captured.date);
});
test('TPEx primary 403 tries one existing official close fallback and validates the result',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true),requests=[];
 globalThis.fetch=async(input,init)=>{
  requests.push(String(input));assert.equal(init.redirect,'manual');
  return String(input)===endpoint?new Response(null,{status:403}):Response.json(captured.rows);
 };
 const result=await m.officialOnline('price','TPEx');
 assert.deepEqual(requests,[endpoint,alternative]);
 assert.equal(result.publication.source,alternative);
 assert.equal(result.publication.date,captured.date);
});
test('TPEx 403 fallback denied too retains failure, and primary 429 never retries',async()=>{
 for(const status of [403,429]){
  const m=await loadRuntime('lib/official-online-market.ts',true),requests=[];
  globalThis.fetch=async(input)=>{requests.push(String(input));return new Response(null,{status});};
  const result=await m.officialOnline('price','TPEx');
  assert.equal(result.publication,null);
  assert.equal(result.online.errorCode,'OFFICIAL_ONLINE_HTTP_'+status);
  assert.deepEqual(requests,status===403?[endpoint,alternative]:[endpoint]);
 }
});
test('blocked official routes retain the true status and back off even on force; bounded next attempt only after 60s',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true);let calls=0;
 globalThis.fetch=async()=>{calls++;return new Response(null,{status:302,headers:{Location:'/errors'}});};
 let r=await m.officialOnline('price','TPEx');assert.equal(calls,3);assert.equal(r.publication,null);assert.equal(r.online.httpStatus,302);assert.equal(r.online.errorCode,'OFFICIAL_REDIRECT_ERROR_PAGE');
 r=await m.officialOnline('price','TPEx',true);assert.equal(calls,3);assert.equal(r.online.networkSucceeded,false);
 Date.now=()=>clock()+61000;await m.officialOnline('price','TPEx');assert.equal(calls,6);
});
test('an older successful HTTP200 cannot overwrite newer verified data and failure never creates a new date',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true);globalThis.fetch=async()=>Response.json(captured.rows);const first=await m.officialOnline('price','TPEx');
 Date.now=()=>clock()+130000;globalThis.fetch=async()=>Response.json(captured.rows.map(r=>({...r,Date:'1151021'})));
 const second=await m.officialOnline('price','TPEx');assert.equal(second.online.errorCode,'OFFICIAL_ONLINE_REGRESSED_DATE');assert.equal(second.publication.date,first.publication.date);assert.equal(second.publication.rootHash,first.publication.rootHash);assert.equal(second.online.networkSucceeded,false);
});
test('a recently populated but older edge entry cannot bypass the monotonic in-isolate date guard',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true);let stored,calls=0;
 globalThis.caches={default:{match:async()=>undefined,put:async(key,value)=>{assert(String(key).includes('reference-v4'));stored=await value.json();}}};
 globalThis.fetch=async()=>{calls++;return Response.json(captured.rows);};await m.officialOnline('price','TPEx');
 Date.now=()=>clock()+130000;const old=structuredClone(stored);old.value.date='2026-10-21';old.value.rows=old.value.rows.map(r=>({...r,tradeDate:'2026-10-21',date:'2026-10-21',officialChangeEvidence:{...r.officialChangeEvidence,tradeDate:'2026-10-21'}}));old.value.rootHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(old.value.rows)))).toString('hex');old.checkedAt=Date.now();
 globalThis.caches.default.match=async()=>Response.json(old);
 const r=await m.officialOnline('price','TPEx');assert.equal(r.publication.date,captured.date);assert.equal(r.online.mode,'online-new');assert.equal(calls,2);
});
test('ordinary market streaming rejects declared/actual oversize, stalled, truncated and trailing data',async()=>{
 const {readOrdinaryMarketArray}=await loadRuntime('lib/bounded-market-array.ts');
 await assert.rejects(()=>readOrdinaryMarketArray(new Response('[]',{headers:{'Content-Length':'8000001'}})),/BYTE_LIMIT/);
 await assert.rejects(()=>readOrdinaryMarketArray(new Response(' '.repeat(8000001))),/BYTE_LIMIT/);
 await assert.rejects(()=>readOrdinaryMarketArray(new Response(new ReadableStream({start(){},cancel(){}})),20),/BODY_TIMEOUT/);
 for(const body of ['[{"Code":"6173"}',JSON.stringify(captured.rows)+'{}',JSON.stringify(captured.rows).slice(0,-1)+',]'])await assert.rejects(()=>readOrdinaryMarketArray(new Response(body)),/TRUNCATED|ARRAY_INVALID/);
});
test('HTTP200 is insufficient: HTML, wrong media type, future/mixed dates and malformed OHLC are not publications',async()=>{
 for(const response of [()=>new Response('<html>error</html>',{headers:{'Content-Type':'text/html'}}),()=>new Response(JSON.stringify(captured.rows),{headers:{'Content-Type':'text/csv'}}),()=>Response.json([{...captured.rows[0],Date:'99991231'}]),()=>Response.json([captured.rows[0],{...captured.rows[1],Date:'1151021'}]),()=>Response.json([{...captured.rows[0],High:'1'}])]){
  const m=await loadRuntime('lib/official-online-market.ts',true);globalThis.fetch=async()=>response();const r=await m.officialOnline('price','TPEx');assert.equal(r.publication,null);assert(r.online.errorCode);assert.equal(r.online.networkSucceeded,false);
 }
});
test('missing/special Change and next-day reference stay unavailable; decimals are exact and forged identity proof is rejected',async()=>{
 const {normalizeOtcMarket}=await loadRuntime('lib/otc-market-adapter.ts'),{verifiedOfficialChange}=await loadRuntime('lib/official-change-reference.ts');
 for(const Change of [undefined,'','--','X','除息','1e2','Infinity','+293.50','99999']){const row=normalizeOtcMarket([{...captured.rows[0],Change,ReferencePrice:'9999'}]).rows[0];assert.equal(row.previousClose,null);assert.equal(row.changePercent,null);assert.equal(row.changeUnavailable,true);assert.equal(row.providerChange,null);}
 const row=normalizeOtcMarket([{...captured.rows[0],Change:'+0.10'}]).rows[0];assert.equal(row.previousClose,293.4);assert.equal(row.change,0.1);assert.equal(row.previousTradeDate,null);
 assert.equal(verifiedOfficialChange({...row,id:'6274'}),null);assert.equal(verifiedOfficialChange({...row,price:1}),null);
});

test('unchanged Locked v32 HMAC client code receives matching OTC summary/quote through Source, no D1 or quota writes',async()=>{
 const {persistenceHarness,frozenLockedClient}=await import('./native-persistence-harness.mjs');const previousEnv=globalThis.__v2env,h=await persistenceHarness();
 try{
  const client=await frozenLockedClient({LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:h.m.MARKET_READER_ORIGIN+h.m.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:h.vars.MARKET_READER_V2_SECRET,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-transport-only'});
  globalThis.fetch=async(input,init)=>{const u=new URL(input);if(u.origin===h.m.MARKET_READER_ORIGIN)return h.m.marketReaderResponse(new Request(u,init));if(u.hostname==='mis.twse.com.tw'){const ids=u.searchParams.get('ex_ch').split('|').map(s=>s.slice(4,-3));return Response.json({rtcode:'0000',msgArray:captured.rows.filter(r=>ids.includes(r.SecuritiesCompanyCode)).map(r=>({c:r.SecuritiesCompanyCode,n:r.CompanyName,ex:'otc',d:'20261022',t:'13:30:00',z:r.Close,o:r.Open,h:r.High,l:r.Low,v:String(Number(r.TradingShares)/1000),y:String(Number(r.Close)-Number(r.Change))}))});}if(u.pathname.includes('holidaySchedule'))return Response.json(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz'))));if(u.href===endpoint)return Response.json(captured.rows);return new Response(null,{status:302,headers:{Location:'/errors'}});};
  const before=h.sqlite.prepare('SELECT total_changes() n').get().n;
  for(const raw of captured.rows){const id=raw.SecuritiesCompanyCode,q=(await client.readLockedMarket('quote',id)).data,s=(await client.readLockedMarket('summary',id)).data;assert.equal(q.price,Number(raw.Close));assert.equal(q.change,Number(raw.Change));assert.equal(s.quote.price,q.price);assert.equal(s.quote.changePercent,q.changePercent);assert.equal(s.quote.referenceMethod,'mis-y-with-official-calendar');assert.equal(s.quote.previousTradeDate,'2026-10-21');assert.equal(q.tradeDate,captured.date);}
  assert.equal(h.sqlite.prepare('SELECT total_changes() n').get().n,before);
 }finally{h.sqlite.close();globalThis.__v2env=previousEnv;}
});

test('403 fallback cannot publish HTML, wrong-date, malformed or invalid OHLC responses',async()=>{
 for(const reply of [()=>new Response('<html>denied</html>',{headers:{'Content-Type':'text/html'}}),()=>Response.json(captured.rows.map(row=>({...row,Date:'99991231'}))),()=>new Response('{broken',{headers:{'Content-Type':'application/json'}}),()=>Response.json(captured.rows.map(row=>({...row,High:'1'})))]){
  const m=await loadRuntime('lib/official-online-market.ts',true),requests=[];
  globalThis.fetch=async input=>{requests.push(String(input));return String(input)===endpoint?new Response(null,{status:403}):reply();};
  const result=await m.officialOnline('price','TPEx');assert.deepEqual(requests,[endpoint,alternative]);assert.equal(result.publication,null);assert.equal(result.online.networkSucceeded,false);assert(result.online.errorCode);
 }
});
test('ordinary network or JSON-format errors never activate the new 403 fallback',async()=>{
 for(const reply of [()=>{throw new TypeError('synthetic network failure');},()=>new Response('{broken',{headers:{'Content-Type':'application/json'}})]){
  const m=await loadRuntime('lib/official-online-market.ts',true),requests=[];
  globalThis.fetch=async input=>{requests.push(String(input));return reply();};
  const result=await m.officialOnline('price','TPEx');assert.deepEqual(requests,[endpoint]);assert.equal(result.publication,null);assert.equal(result.online.networkSucceeded,false);
 }
});
