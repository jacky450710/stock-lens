import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {loadRuntime,runtime} from './v2-runtime.mjs';
const db=runtime(),dir='tests/fixtures/official/t86-periods/',manifest=JSON.parse(readFileSync(dir+'manifest.json')),dates=manifest.latest60ExpectedDates;
const parser=await loadRuntime('lib/institutional-market-history.ts'),periods=await loadRuntime('lib/institutional-periods.ts'),ratios=await loadRuntime('lib/institutional-net-ratio.ts');
const actual=new Map(dates.map(d=>[d,parser.normalizeTwseDay(d,JSON.parse(gunzipSync(readFileSync(dir+d+'.json.gz')))).rows.find(r=>r.id==='2330')]));
test.after(()=>db.close());
function page(input,failDate){const u=new URL(input,'https://private.test'),pageDates=u.searchParams.has('dates')?u.searchParams.get('dates').split(','):dates.slice(-4).reverse();return {symbol:'2330',market:'上市',through:dates.at(-1),calendarDates:dates,calendarVerified:true,pageDates,days:pageDates.filter(d=>d!==failDate).map(d=>actual.get(d)),errors:pageDates.filter(d=>d===failDate).map(date=>({date,errorCode:'OFFICIAL_PUBLIC_TIMEOUT'}))};}
test('retained official 60-session replay: a timeout after seven rows does not truncate older dates; next entry requests only missing',async()=>{
 const client=await loadRuntime('lib/institutional-history-client.ts',true),failed=dates.at(-8);let last,calls=0;const seen=[];
 await assert.rejects(()=>client.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,s=>last=s,async input=>{calls++;const h=page(input,failed);seen.push(...h.pageDates);return Response.json({history:h});}),/OFFICIAL_PUBLIC_TIMEOUT/);
 assert.equal(calls,15);assert.equal(new Set(seen).size,60);assert.equal(last.days.length,59);assert.deepEqual(last.missingDates,[failed]);assert.equal(last.errors[0].errorCode,'OFFICIAL_PUBLIC_TIMEOUT');
 calls=0;const resumed=await client.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,()=>{},async input=>{calls++;const h=page(input);if(calls===1)assert.deepEqual(h.pageDates,dates.slice(-4).reverse(),'bootstrap revalidates calendar');else assert.deepEqual(h.pageDates,[failed]);return Response.json({history:h});});assert.equal(calls,2);assert.equal(resumed.complete,true);assert.equal(resumed.days.length,60);
});
test('synthetic corrupted calendars and duplicate page rows cannot claim 60 sessions',async()=>{
 for(const corrupt of [h=>({...h,calendarDates:Array(60).fill(dates.at(-1))}),h=>({...h,calendarDates:[...dates].reverse()}),h=>({...h,days:[h.days[0],h.days[0]]})]){
  const client=await loadRuntime('lib/institutional-history-client.ts',true);let calls=0;await assert.rejects(()=>client.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,()=>{},async input=>{calls++;return Response.json({history:corrupt(page(input))});}),/CALENDAR_INVALID|DUPLICATE_DATE_CONFLICT/);assert.equal(calls,1);
 }
});
test('retained official windows: calendar crosses months/closures; sums, missing dates and 914 net ratios share exact rows',()=>{
 const rows=dates.map(d=>actual.get(d));assert(new Set(dates.map(d=>d.slice(0,7))).size>1);
 for(const p of periods.institutionalPeriods(rows,dates,dates.at(-1),true).filter(p=>[60,20,10,5,3].includes(p.period))){
  const selected=rows.slice(-p.period);assert.equal(p.complete,true);assert.deepEqual(p.dates,dates.slice(-p.period));assert.equal(p.total,selected.reduce((s,r)=>s+r.total,0));assert.equal(p.total,p.investors.reduce((s,r)=>s+r.net,0));
  for(const key of ['foreign','trust','dealer','total']){const m=p.model914[key],buy=selected.reduce((s,r)=>s+Math.max(r[key],0),0),sell=selected.reduce((s,r)=>s+Math.max(-r[key],0),0);assert.equal(m.netBuyShares,buy);assert.equal(m.netSellShares,sell);assert.equal(m.ratio,sell?buy/sell:null);assert.equal(m.meetsThreshold,sell?buy/sell>=2:null);}
 }
 const missing=dates.at(-2),partial=periods.institutionalPeriods(rows.filter(r=>r.date!==missing),dates,dates.at(-1),true);
 for(const p of partial.filter(p=>p.period>=3)){assert.equal(p.complete,false);assert.equal(p.total,null);assert.deepEqual(p.missingDates,[missing]);assert.equal(p.model914.total,null);}
});
test('synthetic ratio boundaries do not invent Infinity or gross buy/sell counts',()=>{
 assert.equal(ratios.institutionalNetRatio([200,-100],true).meetsThreshold,true);assert.equal(ratios.institutionalNetRatio([199,-100],true).meetsThreshold,false);
 assert.equal(ratios.institutionalNetRatio([200,0],true).ratio,null);assert.equal(ratios.institutionalNetRatio([200,0],true).meetsThreshold,null);assert.equal(ratios.institutionalNetRatio([200,-100],false),null);
 assert.throws(()=>ratios.institutionalNetRatio([.1],true),/UNIT/);
});
test('synthetic invalid calendar cannot promote duplicate dates or wrong anchor to complete',()=>{
 const rows=dates.map(d=>actual.get(d));for(const calendar of [[...dates,dates.at(-1)],[...dates].reverse(),dates.slice(0,-1)])assert(periods.institutionalPeriods(rows,calendar,dates.at(-1),true).every(p=>!p.complete));
});
test('synthetic TPEx analysis backfill now reaches real shared dailyTrade adapter, keeps market independent and advances missing dates',async()=>{
 const old=globalThis.fetch,requests=[];
 globalThis.fetch=async input=>{
  const u=new URL(input);if(u.pathname.includes('holidaySchedule'))return Response.json(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz'))));
  assert.equal(u.origin,'https://www.tpex.org.tw');assert.equal(u.pathname,'/www/zh-tw/insti/dailyTrade');const date=u.searchParams.get('date').replaceAll('/','');requests.push(date);
  const fields=['代號','名稱',...Array.from({length:21},(_,i)=>'synthetic-column-'+i),'三大法人買賣超股數合計'],values=['6173','Synthetic contract control',...Array(22).fill('0')];
  for(const [i,value]of [[8,100],[9,80],[10,20],[11,30],[12,20],[13,10],[20,50],[21,45],[22,5],[23,35]])values[i]=String(value);
  return Response.json({stat:'ok',date,tables:[{fields,totalCount:1,data:[values]}]});
 };
 try{const m=await loadRuntime('lib/official-analysis-datasets.ts',true),first=await m.onlineInstitutionalHistory('6173','上櫃',dates.at(-1));assert.equal(first.days.length,12);assert.equal(first.complete,false);assert(first.days.every(r=>r.market==='上櫃'&&r.total===35));const next=await m.onlineInstitutionalHistory('6173','上櫃',dates.at(-1));assert.equal(next.days.length,24);assert.equal(new Set(requests).size,24);assert.equal(next.missingDates.length,36);assert(next.windows.filter(w=>w.period>=30).every(w=>w.total===null));}finally{globalThis.fetch=old;}
});
test('conflicting market or duplicate-date values never merge into a complete model',()=>{
 const rows=dates.map(d=>actual.get(d));assert.throws(()=>periods.institutionalPeriods([...rows,{...rows[0],total:rows[0].total+1,foreign:rows[0].foreign+1}],dates,dates.at(-1),true),/DUPLICATE_DATE_CONFLICT/);
 assert.throws(()=>periods.institutionalPeriods([rows[0],{...rows[1],market:'上櫃'}],dates,dates.at(-1),true),/MARKET_CONFLICT/);
});
test('actual Source and Locked client candidates share the same retained 60-session replay and 914 logic',{skip:!process.env.STOCK_LENS_LOCKED_CHECKOUT},async()=>{
 const {resolve}=await import('node:path');const counterpart=process.env.STOCK_LENS_LOCKED_CHECKOUT;
 for(const file of ['lib/institutional-history-client.ts','lib/institutional-periods.ts','lib/institutional-net-ratio.ts','components/stock/fund-health-beta.tsx'])assert.equal(readFileSync(file,'utf8'),readFileSync(resolve(counterpart,file),'utf8'),file);
 for(const entry of ['lib/institutional-history-client.ts',resolve(counterpart,'lib/institutional-history-client.ts')]){const client=await loadRuntime(entry,true);const result=await client.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,()=>{},async input=>Response.json({history:page(input)}));assert.equal(result.complete,true);assert.deepEqual(result.days.map(d=>d.date),dates);}
});
test('429 stops continuation immediately while preserving the successful page and error evidence',async()=>{
 const client=await loadRuntime('lib/institutional-history-client.ts',true);let calls=0,last;
 await assert.rejects(()=>client.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,s=>last=s,async input=>{calls++;const h=page(input);h.errors=[{date:h.pageDates[0],errorCode:'OFFICIAL_PUBLIC_HTTP_429'}];h.days=h.days.slice(1);return Response.json({history:h});}),/HTTP_429/);
 assert.equal(calls,1);assert.equal(last.days.length,3);assert.equal(last.errors[0].errorCode,'OFFICIAL_PUBLIC_HTTP_429');
});
