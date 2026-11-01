import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadRuntime,runtime} from './v2-runtime.mjs';
const db=runtime(),oldFetch=fetch,oldInfo=console.info,oldCaches=globalThis.caches;
const selected=JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json')).rows;
const quotes='/openapi/v1/tpex_mainboard_quotes',close='/openapi/v1/tpex_mainboard_daily_close_quotes',daily='/www/zh-tw/afterTrading/dailyQuotes',inst='/www/zh-tw/insti/dailyTrade',instApi='/openapi/v1/tpex_3insti_daily_trading';
test.afterEach(()=>{globalThis.fetch=oldFetch;console.info=oldInfo;if(oldCaches===undefined)delete globalThis.caches;else globalThis.caches=oldCaches;});test.after(()=>db.close());
test('HTTP200 HTML and non-JSON media type advance only the fixed TPEx price alternatives, then validate retained real fields',async()=>{
 for(const contentType of ['text/html','text/plain','application/json']){const m=await loadRuntime('lib/official-online-market.ts',true),seen=[];globalThis.fetch=async(input,init)=>{const u=new URL(input);seen.push(u.pathname);assert.equal(init.redirect,'manual');return u.pathname===quotes?new Response('<html>error</html>',{headers:{'content-type':contentType}}):Response.json(selected);};const r=await m.officialOnline('price','TPEx');assert.deepEqual(seen,[quotes,close]);assert.equal(r.publication.recordCount,3);assert.equal(r.publication.date,'2026-10-22');}
});
test('mixed HTML/non-JSON failures reach one modern dailyQuotes; it cannot create verified Change from an unknown field',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true),{latestCompletedDate}=await loadRuntime('lib/data-integrity.ts'),seen=[];
 globalThis.fetch=async(input,init)=>{const u=new URL(input);assert.equal(init.redirect,'manual');seen.push(u.pathname);if(u.pathname===quotes)return new Response('html',{headers:{'content-type':'text/html'}});if(u.pathname===close)return new Response('text',{headers:{'content-type':'text/plain'}});if(u.pathname.includes('holidaySchedule'))throw Error('SYNTHETIC_CALENDAR_UNAVAILABLE');assert.equal(u.pathname,daily);assert.equal(u.searchParams.get('id'),'');return Response.json({stat:'ok',date:u.searchParams.get('date').replaceAll('/',''),tables:[{fields:['代號','名稱','收盤','開盤','最高','最低','成交股數','成交金額','漲跌'],totalCount:1,data:[['6173','信昌電','100','99','101','98','1000','100000','--']]}]});};
 const r=await m.officialOnline('price','TPEx');assert.deepEqual(seen.slice(0,3),[quotes,close,daily]);assert.equal(seen.filter(p=>p===daily).length,1);assert.equal(r.publication.date,latestCompletedDate());assert.equal(r.publication.rows[0].changePercent,null);assert.equal(r.publication.rows[0].turnoverValue,100000);
});
test('throttle/auth/valid JSON data errors never start a broad fallback loop',async()=>{
 for(const [status,expected]of [[429,1],[401,1],[403,2]]){const m=await loadRuntime('lib/official-online-market.ts',true);let calls=0;globalThis.fetch=async()=>{calls++;return new Response(null,{status});};const r=await m.officialOnline('price','TPEx');assert.equal(calls,expected);assert.equal(r.publication,null);assert.equal(r.online.httpStatus,status);}
 const m=await loadRuntime('lib/official-online-market.ts',true);let calls=0;globalThis.fetch=async()=>{calls++;return Response.json([{...selected[0],High:'1'}]);};const r=await m.officialOnline('price','TPEx');assert.equal(r.publication,null);assert.equal(calls,1);
});
test('modern institutional HTML is not a terminal error: one OpenAPI fallback, exact source and shares retained',async()=>{
 const m=await loadRuntime('lib/official-online-market.ts',true),seen=[];
 globalThis.fetch=async(input,init)=>{const u=new URL(input);seen.push(u.pathname);assert.equal(init.redirect,'manual');if(u.pathname===inst){assert.equal(u.searchParams.get('sect'),'EW');assert.equal(u.searchParams.get('id'),'');return new Response('<html>error</html>',{headers:{'content-type':'text/html'}});}assert.equal(u.pathname,instApi);return Response.json([{Date:'20261022',Code:'6173',Name:'Synthetic institutional fixture','ForeignInvestors-Difference':20,'Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Total Buy':100,'Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Total Sell':80,'InvestmentTrust-Difference':10,'SecuritiesInvestmentTrustCompanies-TotalBuy':30,'SecuritiesInvestmentTrustCompanies-TotalSell':20,'Dealers-Difference':5,'Dealers-TotalBuy':50,'Dealers-TotalSell':45,TotalDifference:35}]);};
 const r=await m.officialOnline('institutional','TPEx');assert.deepEqual(seen,[inst,instApi]);assert.equal(r.publication.rows[0].total,35);assert.match(r.publication.source,/openapi/);
});
test('HTTP evidence records actual response URL/status/media type without headers, response body or secret query values',async()=>{
 const e=await loadRuntime('lib/tpex-http-evidence.ts'),f=await loadRuntime('lib/official-fetch.ts'),logs=[];console.info=s=>logs.push(JSON.parse(s));const response=Response.json([{secretBody:'DO_NOT_LOG_BODY'}]);Object.defineProperty(response,'url',{value:'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=2026/10/30&token=DO_NOT_LOG_TOKEN'});
 await f.fetchOfficialJson('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=2026/10/30&id=&response=json',{headers:{Authorization:'Bearer DO_NOT_LOG_AUTH',Cookie:'DO_NOT_LOG_COOKIE'}},async()=>response);
 assert.equal(logs.length,1);assert.equal(logs[0].httpStatus,200);assert.match(logs[0].responseUrl,/dailyTrade/);assert.equal(logs[0].contentType,'application/json');assert(!JSON.stringify(logs).includes('DO_NOT_LOG'));assert.equal(e.tpexEvidenceUrl('https://user:password@www.tpex.org.tw/data'),null);
});
test('both site heatmaps use the new namespace, never persist a missing-market response or read the old empty snapshot bucket',()=>{
 const roots=['.',process.env.STOCK_LENS_LOCKED_CHECKOUT];assert(roots[1]);for(const root of roots){const s=readFileSync(root+'/components/stock/market-hub.tsx','utf8');assert(s.includes('stock-lens-market-heatmap-v66-verified-markets'));assert(!s.includes('stock-lens-market-heatmap-v26-full-universe'));assert(s.includes('if(incompleteMarketData(j))localStorage.removeItem(key)'));assert(s.includes('loadHeatmap(true)'));}
});
test('TPEx v4 edge cache cannot reuse the old v3 missing-market namespace and caches only successfully verified rows',async()=>{
 const keys=[],m=await loadRuntime('lib/official-online-market.ts',true);globalThis.caches={default:{match:async k=>{keys.push(String(k));return undefined;},put:async k=>{keys.push(String(k));}}};globalThis.fetch=async()=>Response.json(selected);const r=await m.officialOnline('price','TPEx');assert.equal(r.publication.rows.length,3);assert(keys.every(k=>k.includes('reference-v4/')));assert.equal(keys.length,2);
});
