import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRuntime} from './v2-runtime.mjs';
const {createTpexHeaderFetch,TPEX_EXPERIMENT_USER_AGENT}=await loadRuntime('lib/tpex-request-headers.ts');
const {fetchOfficialJson}=await loadRuntime('lib/official-fetch.ts');
const {createOfficialPublicReader}=await loadRuntime('lib/official-public-read.ts');
const urls=[
 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes',
 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',
 'https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading',
 'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?date=2026%2F10%2F01&code=6173&response=json',
 'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=2026%2F10%2F22&type=Daily&response=json',
];
for(const url of urls){
 test('synthetic transport: disabled/legacy keeps exact caller request '+new URL(url).pathname,async()=>{
  const init={headers:{Accept:'application/json','User-Agent':'StockLensV2/2.0'},redirect:'manual'};
  for(const options of [{},{strategy:'browser-compatible'},{enabled:true,strategy:'legacy'}]){
   let calls=0;const transport=createTpexHeaderFetch(async(input,actual)=>{calls++;assert.equal(input,url);assert.equal(actual,init);return Response.json([]);},options);
   await transport(url,init);assert.equal(calls,1);
  }
 });
 test('synthetic transport: explicit browser-compatible preserves URL, timeout and manual redirect '+new URL(url).pathname,async()=>{
  const init={headers:{Accept:'application/json','User-Agent':'StockLensV2/2.0'},signal:AbortSignal.timeout(500),redirect:'manual'};
  const transport=createTpexHeaderFetch(async(input,actual)=>{
   assert.equal(input,url);assert.equal(actual.signal,init.signal);assert.equal(actual.redirect,'manual');
   const h=new Headers(actual.headers);assert.equal(h.get('User-Agent'),TPEX_EXPERIMENT_USER_AGENT);assert.match(h.get('Accept'),/application\/json/);assert.equal(h.get('Accept-Language'),'zh-TW,zh;q=0.9,en;q=0.8');
   for(const key of ['Referer','Origin','Sec-Fetch-Site','Cookie','Authorization'])assert.equal(h.has(key),false);
   return Response.json({synthetic:true});
  },{enabled:true,strategy:'browser-compatible'});
  await transport(url,init);assert.equal(init.headers['User-Agent'],'StockLensV2/2.0');
 });
}
test('TWSE, unknown paths and lookalike hosts are exact passthrough',async()=>{
 const init={headers:{Accept:'application/json','User-Agent':'StockLensV2/2.0'}};
 for(const url of ['https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX','https://www.tpex.org.tw/unknown','https://www.tpex.org.tw.invalid/openapi/v1/tpex_mainboard_quotes']){
  const transport=createTpexHeaderFetch(async(input,actual)=>{assert.equal(input,url);assert.equal(actual,init);return Response.json([]);},{enabled:true,strategy:'browser-compatible'});await transport(url,init);
 }
});
test('credential-bearing TPEx URLs bypass experimental headers unchanged',async()=>{
 const url='https://example:secret@www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes';
 const init={headers:{Accept:'application/json','User-Agent':'StockLensV2/2.0'}};
 let calls=0;
 const transport=createTpexHeaderFetch(async(input,actual)=>{
  calls++;assert.equal(input,url);assert.equal(actual,init);return Response.json([]);
 },{enabled:true,strategy:'browser-compatible'});
 await transport(url,init);
 assert.equal(calls,1);
});
test('Request inputs retain caller headers without adding a Referer; existing endpoint Referer is preserved',async()=>{
 for(const referer of [null,'https://www.tpex.org.tw/']){
  const headers={Accept:'application/json',...(referer?{Referer:referer}:{})};
  const transport=createTpexHeaderFetch(async(input,init)=>{assert.equal(new Headers(init.headers).get('Referer'),referer);return Response.json([]);},{enabled:true,strategy:'browser-compatible'});
  await transport(new Request(urls[0],{headers}));
 }
});
test('actual redirect helper uses injected transport and still rejects /errors without following',async()=>{
 let calls=0;const transport=createTpexHeaderFetch(async()=>{calls++;return new Response(null,{status:302,headers:{Location:'/errors'}});},{enabled:true,strategy:'browser-compatible'});
 await assert.rejects(()=>fetchOfficialJson(urls[0],{headers:{Accept:'application/json'}},transport),/OFFICIAL_REDIRECT_ERROR_PAGE/);assert.equal(calls,1);
});
test('actual bounded public reader: isolated strategies cannot share cached responses; invalid media type still fails',async()=>{
 let calls=0;
 const wire=async(input,init)=>{calls++;return Response.json({synthetic:true,ua:new Headers(init.headers).get('User-Agent')});};
 const legacy=createOfficialPublicReader(createTpexHeaderFetch(wire));
 const browser=createOfficialPublicReader(createTpexHeaderFetch(wire,{enabled:true,strategy:'browser-compatible'}));
 const a=await legacy(urls[3]),b=await browser(urls[3]);assert.equal(a.ua,null);assert.equal(b.ua,TPEX_EXPERIMENT_USER_AGENT);assert.equal(calls,2);
 await browser(urls[3]);assert.equal(calls,2);
 const bad=createOfficialPublicReader(createTpexHeaderFetch(async()=>new Response('<html>error</html>',{headers:{'Content-Type':'text/html'}}),{enabled:true,strategy:'browser-compatible'}));
 await assert.rejects(()=>bad(urls[3]),/OFFICIAL_RESPONSE_HTML/);
});
test('retained three-stock official payload: both transports produce identical validated quotes; synthetic failure does not publish',async()=>{
 const {readFileSync}=await import('node:fs');const {runtime}=await import('./v2-runtime.mjs');const db=runtime(),old=globalThis.fetch;
 const retained=JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json'));const publications=[];
 try{
  for(const strategy of ['legacy','browser-compatible']){
   let calls=0;const wire=async(input,init)=>{calls++;assert.equal(String(input),urls[0]);const headers=new Headers(init.headers);assert.equal(headers.get('User-Agent'),strategy==='legacy'?'StockLensV2/2.0':TPEX_EXPERIMENT_USER_AGENT);return Response.json(retained.rows);};
   const {tpexProviderExperiment}=await import('./tpex-provider-experiment.mjs');
   const h=await tpexProviderExperiment(wire,{enabled:true,strategy});
   const result=await h.provider.officialOnline('price','TPEx');h.close();
   assert.equal(calls,1);assert.equal(result.publication.date,retained.date);assert.equal(result.publication.recordCount,3);assert.equal(result.publication.completeness,'partial');publications.push(result.publication);
  }
  assert.deepEqual(publications[0].rows,publications[1].rows);assert.equal(publications[0].rootHash,publications[1].rootHash);
  globalThis.fetch=createTpexHeaderFetch(async()=>Response.json(retained.rows.map(row=>({...row,Date:'99991231'}))),{enabled:true,strategy:'browser-compatible'});
  const provider=await loadRuntime('lib/official-online-market.ts',true);const rejected=await provider.officialOnline('price','TPEx');assert.equal(rejected.publication,null);assert(rejected.online.errorCode);
 }finally{globalThis.fetch=old;db.close();}
});
