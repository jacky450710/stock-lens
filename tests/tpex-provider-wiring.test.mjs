import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tpexProviderExperiment} from './tpex-provider-experiment.mjs';
const quotes=JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json'));
const origin='https://www.tpex.org.tw',date='2026-10-22';
const paths=['/openapi/v1/tpex_mainboard_quotes','/openapi/v1/tpex_mainboard_daily_close_quotes','/openapi/v1/tpex_3insti_daily_trading','/www/zh-tw/afterTrading/tradingStock','/www/zh-tw/insti/dailyTrade'];
const latestInstitutions=[{Date:'1151022',Code:'6173',Name:'Synthetic contract control','ForeignInvestors-Difference':'20','InvestmentTrust-Difference':'10','Dealers-Difference':'5',TotalDifference:'35'}];
const fields=['代號','名稱',...Array.from({length:21},(_,i)=>'synthetic-column-'+i),'三大法人買賣超股數合計'];
const values=['6173','Synthetic contract control',...Array(22).fill('0')];
for(const [i,value]of [[8,100],[9,80],[10,20],[11,30],[12,20],[13,10],[20,50],[21,45],[22,5],[23,35]])values[i]=String(value);
const historicalInstitutions={stat:'ok',date:'20261022',tables:[{fields,totalCount:1,data:[values]}]};
const monthly={stat:'ok',date:'20261001',title:'6173 Synthetic month contract control',tables:[{fields:['日期','成交仟股','成交仟元','開盤','最高','最低','收盤','漲跌'],data:[['115/10/22','100.001','500.01','10','12','9','11','1']]}]};
const oldFetch=globalThis.fetch;
test.before(()=>{globalThis.fetch=()=>{throw Error('UNINJECTED_NETWORK_FORBIDDEN');};});
test.after(()=>{globalThis.fetch=oldFetch;});
function checkHeaders(strategy,path,init){
 assert.equal(init.redirect,'manual');assert(init.signal instanceof AbortSignal);assert.equal(init.signal.aborted,false);
 const headers=new Headers(init.headers);
 if(strategy==='browser-compatible'){
  assert.equal(headers.get('User-Agent'),'Mozilla/5.0 (compatible; StockLensV2/2.0; server-side HTTP experiment)');assert.equal(headers.get('Accept-Language'),'zh-TW,zh;q=0.9,en;q=0.8');
 }else{assert.equal(headers.get('User-Agent'),path===paths[3]?null:path===paths[4]?'Mozilla/5.0 StockLensV2/2.0':'StockLensV2/2.0');assert.equal(headers.get('Accept-Language'),null);}
 assert.equal(headers.get('Referer'),path===paths[4]?origin+'/':null);
}
for(const strategy of ['legacy','browser-compatible'])for(const path of paths){
 test('isolated actual provider '+strategy+' '+path,async()=>{
  const calls=[];const h=await tpexProviderExperiment(async(input,init)=>{
   const u=new URL(input);calls.push(u.pathname);assert.equal(u.origin,origin);checkHeaders(strategy,path===paths[2]?paths[2]:u.pathname,init);
   if(path===paths[2]&&u.pathname===paths[4])return new Response(null,{status:302,headers:{Location:'/errors'}});
   if(path===paths[1]&&u.pathname===paths[0])return new Response(null,{status:302,headers:{Location:'/errors'}});
   assert.equal(u.pathname,path);
   if(path===paths[3]){assert.equal(u.searchParams.get('code'),'6173');assert.equal(u.searchParams.get('date'),'2026/10/01');assert.equal(u.searchParams.get('response'),'json');return Response.json(monthly);}
   if(path===paths[4]){assert.equal(u.searchParams.get('date'),'2026/10/22');assert.equal(u.searchParams.get('type'),'Daily');return Response.json(historicalInstitutions);}
   return Response.json(path===paths[2]?latestInstitutions:quotes.rows);
  },{enabled:true,strategy});
  try{
   if(path===paths[3]){const r=await h.provider.tpexMonthlyLatest('6173',date);assert.equal(r.length,1);assert.equal(r[0].volume,100001);assert.equal(r[0].turnoverValue,500010);await h.provider.tpexMonthlyLatest('6173',date);}
   else if(path===paths[4]){const r=h.provider.normalizeTpexDay(date,await h.provider.institutionalSource('TPEx',date));assert.equal(r.rows[0].total,35);assert.equal(r.rows[0].foreign,20);}
   else{const r=await h.provider.officialOnline(path===paths[2]?'institutional':'price','TPEx');assert.equal(r.publication.date,date);assert.equal(r.publication.source,origin+path);assert.equal(r.publication.recordCount,path===paths[2]?1:3);assert.equal(r.publication.completeness,'partial');}
   assert.deepEqual(calls,path===paths[1]?[paths[0],paths[1]]:path===paths[2]?[paths[4],paths[2]]:[path]);
  }finally{h.close();}
 });
}
test('actual TWSE institutional request retains original headers under experimental transport',async()=>{
 const h=await tpexProviderExperiment(async(input,init)=>{const u=new URL(input),headers=new Headers(init.headers);assert.equal(u.hostname,'www.twse.com.tw');assert.equal(headers.get('User-Agent'),'Mozilla/5.0 StockLensV2/2.0');assert.equal(headers.get('Accept'),'application/json');assert.equal(headers.get('Accept-Language'),null);return Response.json({stat:'OK',date:'20261022',data:[]});},{enabled:true,strategy:'browser-compatible'});
 try{assert.equal((await h.provider.institutionalSource('TWSE',date)).stat,'OK');}finally{h.close();}
});
test('separate provider instances cannot share monthly response caches across strategies',async()=>{
 let calls=0;const instances=[];
 try{for(const strategy of ['legacy','browser-compatible']){const h=await tpexProviderExperiment(async()=>{calls++;return Response.json(monthly);},{enabled:true,strategy});instances.push(h);await h.provider.tpexMonthlyLatest('6173',date);await h.provider.tpexMonthlyLatest('6173',date);}assert.equal(calls,2);}finally{instances.forEach(h=>h.close());}
});
test('actual monthly parser still rejects wrong symbol identity in the injected flow',async()=>{
 const h=await tpexProviderExperiment(async()=>Response.json({...monthly,title:'6274 wrong symbol'}),{enabled:true,strategy:'browser-compatible'});
 try{await assert.rejects(()=>h.provider.tpexMonthlyLatest('6173',date),/IDENTITY_INVALID/);}finally{h.close();}
});
test('actual provider bounds 403 fallback and never retries 429; monthly timeout classification remains bounded',async()=>{
 for(const status of [403,429]){let calls=0;const h=await tpexProviderExperiment(async()=>{calls++;return new Response(null,{status});},{enabled:true,strategy:'browser-compatible'});try{const r=await h.provider.officialOnline('price','TPEx');assert.equal(r.publication,null);assert.equal(r.online.httpStatus,status);assert.equal(calls,status===403?2:1);}finally{h.close();}}
 const h=await tpexProviderExperiment(async()=>{throw new DOMException('synthetic timeout','TimeoutError');},{enabled:true,strategy:'browser-compatible'});try{await assert.rejects(()=>h.provider.tpexMonthlyLatest('6173',date),{name:'TimeoutError'});}finally{h.close();}
});
