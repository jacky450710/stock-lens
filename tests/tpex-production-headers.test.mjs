import test from 'node:test';import assert from 'node:assert/strict';import {loadRuntime,runtime} from './v2-runtime.mjs';
const db=runtime(),old=fetch;test.afterEach(()=>{globalThis.fetch=old;});test.after(()=>db.close());
const urls=['https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes','https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes','https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading','https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?date=2026%2F10%2F01&code=6173&response=json','https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=2026%2F10%2F22&type=Daily&response=json'];
for(const url of urls)test('real default TPEx public/redirect transports use server-identified compatible Headers '+new URL(url).pathname,async()=>{
 const redirect=await loadRuntime('lib/official-fetch.ts',true),pub=await loadRuntime('lib/official-public-read.ts',true);let calls=0;
 globalThis.fetch=async(input,init)=>{calls++;assert.equal(String(input),url);const h=new Headers(init.headers);assert.match(h.get('User-Agent'),/Mozilla\/5\.0.*StockLensV2.*server-side/);assert.equal(h.get('Referer'),'https://www.tpex.org.tw/');assert.match(h.get('Accept'),/application\/json/);assert.equal(h.get('Accept-Language'),'zh-TW,zh;q=0.9,en;q=0.8');assert.equal(init.redirect,'manual');assert(init.signal);for(const key of ['Cookie','Authorization','Sec-Fetch-Site'])assert.equal(h.has(key),false);return Response.json([]);};
 await redirect.fetchOfficialJson(url,{headers:{'User-Agent':'StockLensV2/2.0'},signal:AbortSignal.timeout(500)});await pub.officialPublicRead(url);assert.equal(calls,2);
});
test('legacy TPEx preserves Headers but enforces manual redirect; TWSE/other origins remain exact passthrough',async()=>{
 const {tpexOfficialFetch}=await loadRuntime('lib/tpex-request-headers.ts'),init={headers:{'User-Agent':'StockLensV2/2.0',Accept:'application/json'}};
 globalThis.fetch=async(input,actual)=>{if(new URL(input).origin==='https://www.tpex.org.tw'){assert.equal(actual.headers,init.headers);assert.equal(actual.redirect,'manual');}else assert.equal(actual,init);return Response.json([]);};
 await tpexOfficialFetch(urls[0],init,'legacy');await tpexOfficialFetch('https://www.twse.com.tw/rwd/zh/fund/T86',init);await tpexOfficialFetch('https://www.tpex.org.tw.invalid/openapi/v1/test',init);
});
test('CSV existing fallback uses same default Headers and preserves CSV content validation',async()=>{
 const m=await loadRuntime('lib/tpex-official-published.ts',true);globalThis.fetch=async(url,init)=>{assert.equal(String(url),m.TPEX_PUBLISHED_PRICE);assert.equal(new Headers(init.headers).get('Referer'),'https://www.tpex.org.tw/');return new Response('date,code\n',{headers:{'Content-Type':'text/csv'}});};assert.equal(await m.publishedTpexCsv('price'),'date,code\n');
});
