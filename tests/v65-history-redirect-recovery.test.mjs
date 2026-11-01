import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {loadRuntime,runtime} from './v2-runtime.mjs';
const db=runtime(),oldFetch=globalThis.fetch,oldCaches=globalThis.caches;
const root='tests/fixtures/official/t86-periods/',dates=JSON.parse(readFileSync(root+'manifest.json')).latest60ExpectedDates;
const calendar=JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz')));
const payload=d=>JSON.parse(gunzipSync(readFileSync(root+d+'.json.gz')));
test.afterEach(()=>{globalThis.fetch=oldFetch;if(oldCaches===undefined)delete globalThis.caches;else globalThis.caches=oldCaches;});test.after(()=>db.close());
test('retained real T86 bodies: recover48→60 through one same-host307 per missing date, preserve query and Cache progress, zero D1 writes',async()=>{
 const before=db.prepare('SELECT total_changes() n').get().n,stored=new Map(),requests=[];
 globalThis.caches={default:{match:async k=>stored.get(String(k))?.clone(),put:async(k,v)=>stored.set(String(k),v.clone())}};
 globalThis.fetch=async(input,init)=>{const u=new URL(input);assert.equal(init.redirect,'manual');if(u.pathname.includes('holidaySchedule'))return Response.json(calendar);const date=u.searchParams.get('date').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');requests.push({date,path:u.pathname});assert(dates.includes(date));assert.equal(u.searchParams.get('selectType'),'ALLBUT0999');assert.equal(u.searchParams.get('response'),'json');if(u.pathname==='/rwd/zh/fund/T86')return new Response(null,{status:307,headers:{Location:'/fund/T86'}});assert.equal(u.pathname,'/fund/T86');return Response.json(payload(date));};
 const normalize=await loadRuntime('lib/institutional-market-history.ts',true),retained=dates.slice(12).map(date=>normalize.normalizeTwseDay(date,payload(date)).rows.find(r=>r.id==='2330'));
 const m=await loadRuntime('lib/official-analysis-datasets.ts',true),out=await m.onlineInstitutionalHistory('2330','上市',dates.at(-1),retained);
 assert.equal(out.days.length,60);assert.equal(out.complete,true);assert.equal(out.attemptedDates.length,12);assert.deepEqual(out.missingDates,[]);assert.equal(requests.length,24);assert.equal(new Set(requests.map(r=>r.date)).size,12);assert(out.windows.every(w=>w.complete));
 const again=await m.onlineInstitutionalHistory('2330','上市',dates.at(-1));assert.equal(again.days.length,60);assert.equal(requests.length,24);assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
});
test('T86 redirect rejects external/auth/error destinations and never follows a second redirect',async()=>{
 for(const location of ['https://outside.invalid/T86','/captcha','/errors']){let calls=0;const {createOfficialPublicReader}=await loadRuntime('lib/official-public-read.ts',true),read=createOfficialPublicReader(async()=>{calls++;return new Response(null,{status:307,headers:{Location:location}});});await assert.rejects(read('https://www.twse.com.tw/rwd/zh/fund/T86?date=20260804'),/REDIRECT/);assert.equal(calls,1);}
 let calls=0;const {createOfficialPublicReader}=await loadRuntime('lib/official-public-read.ts',true),read=createOfficialPublicReader(async()=>{calls++;return new Response(null,{status:307,headers:{Location:'/fund/T86'}});});await assert.rejects(read('https://www.twse.com.tw/rwd/zh/fund/T86?date=20260804'),/HTTP_307/);assert.equal(calls,2);
});
test('one unavailable session remains pending, other eleven dates progress; no synthetic zero or complete60-day result',async()=>{
 const failed=dates[0],normalize=await loadRuntime('lib/institutional-market-history.ts',true),retained=dates.slice(12).map(d=>normalize.normalizeTwseDay(d,payload(d)).rows.find(r=>r.id==='2330'));
 globalThis.fetch=async input=>{const u=new URL(input);if(u.pathname.includes('holidaySchedule'))return Response.json(calendar);const d=u.searchParams.get('date').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');return d===failed?new Response(null,{status:503}):Response.json(payload(d));};
 const m=await loadRuntime('lib/official-analysis-datasets.ts',true),out=await m.onlineInstitutionalHistory('2330','上市',dates.at(-1),retained);assert.equal(out.days.length,59);assert.deepEqual(out.missingDates,[failed]);assert.equal(out.complete,false);assert.equal(out.windows.find(w=>w.period===60).total,null);assert(out.errors.some(e=>e.date===failed));
});
test('TPEx modern parameters and explicit aaData schema retain shares/date, reject undated or paginated tables',async()=>{
 const m=await loadRuntime('lib/institutional-tpex-history.ts',true),u=m.tpexHistoryURL('2026-10-22');assert.equal(u.searchParams.get('sect'),'EW');assert.equal(u.searchParams.get('id'),'');
 const fields=['代號','名稱',...Array.from({length:21},(_,i)=>'synthetic '+i),'三大法人買賣超股數合計'],values=['6173','Synthetic control',...Array(22).fill('0')];for(const [i,v] of [[8,100],[9,80],[10,20],[11,30],[12,20],[13,10],[20,50],[21,45],[22,5],[23,35]])values[i]=String(v);
 const raw={stat:'ok',date:'20261022',fields,aaData:[values],iTotalRecords:1};assert.equal(m.normalizeTpexDay('2026-10-22',raw).rows[0].total,35);assert.throws(()=>m.normalizeTpexDay('2026-10-21',raw),/DATE_MISMATCH/);assert.throws(()=>m.normalizeTpexDay('2026-10-22',{...raw,iTotalRecords:2}),/PAGINATION/);assert.throws(()=>m.normalizeTpexDay('2026-10-22',{...raw,fields:undefined}),/SCHEMA/);
});
test('two TPEx OpenAPI error redirects try one fixed modern dailyQuotes; wrong-date response is not published',async()=>{
 for(const good of [true,false]){const m=await loadRuntime('lib/official-online-market.ts',true),calls=[];const {latestCompletedDate}=await loadRuntime('lib/data-integrity.ts');const target=latestCompletedDate();
 globalThis.fetch=async input=>{const u=new URL(input);calls.push(u.pathname);if(u.pathname.startsWith('/openapi/'))return new Response(null,{status:302,headers:{Location:'/errors'}});if(u.pathname.includes('holidaySchedule'))return Response.json(calendar);assert.equal(u.pathname,'/www/zh-tw/afterTrading/dailyQuotes');const requested=u.searchParams.get('date');return Response.json({stat:'ok',date:good?requested.replaceAll('/',''):'20000101',tables:[{fields:['代號','名稱','收盤','開盤','最高','最低','成交股數','成交金額','漲跌'],totalCount:1,data:[['6173','信昌電','100','99','101','98','1000','100000','--']]}]});};
 const out=await m.officialOnline('price','TPEx');assert.equal(calls.filter(p=>p.startsWith('/openapi/')).length,2);if(good){assert.equal(out.publication.date,target);assert.match(out.publication.source,/dailyQuotes/);assert.equal(out.publication.rows[0].source,'TPEx 官方 dailyQuotes');assert.equal(out.publication.rows[0].changePercent,null);assert.equal(out.publication.rows[0].officialChangeEvidence,undefined);}else{assert.equal(out.publication,null);assert.equal(out.online.errorCode,'TPEX_PRICE_DATE_MISMATCH');}}
});

test('redirected real T86 body still must match its requested day',async()=>{
 const m=await loadRuntime('lib/official-institutional-page.ts',true);globalThis.fetch=async input=>{const u=new URL(input);if(u.pathname.includes('holidaySchedule'))return Response.json(calendar);return u.pathname==='/rwd/zh/fund/T86'?new Response(null,{status:307,headers:{Location:'/fund/T86'}}):Response.json(payload(dates.at(-2)));};
 const r=await m.officialInstitutionalPage('2330','上市',dates.at(-1),undefined,[dates.at(-1)]);assert.equal(r.days.length,0);assert.equal(r.errors.length,1);assert.match(r.errors[0].errorCode,/DATE|NETWORK/);
});
test('latest TPEx institutional OpenAPI302 uses modern dailyTrade with exact date; historical fallback cannot relabel latest array',async()=>{
 const {latestCompletedDate}=await loadRuntime('lib/data-integrity.ts'),target=latestCompletedDate();
 const fields=['代號','名稱',...Array.from({length:21},(_,i)=>'synthetic '+i),'三大法人買賣超股數合計'],values=['6173','Synthetic control',...Array(22).fill('0')];for(const [i,v] of [[8,100],[9,80],[10,20],[11,30],[12,20],[13,10],[20,50],[21,45],[22,5],[23,35]])values[i]=String(v);
 const seen=[];globalThis.fetch=async input=>{const u=new URL(input);seen.push(u.pathname);if(u.pathname.startsWith('/openapi/'))return new Response(null,{status:302,headers:{Location:'/errors'}});assert.equal(u.searchParams.get('sect'),'EW');assert.equal(u.searchParams.get('id'),'');return Response.json({stat:'ok',date:target.replaceAll('-',''),tables:[{fields,totalCount:1,data:[values]}]});};
 const online=await loadRuntime('lib/official-online-market.ts',true),r=await online.officialOnline('institutional','TPEx');assert.deepEqual(seen,['/openapi/v1/tpex_3insti_daily_trading','/www/zh-tw/insti/dailyTrade']);assert.equal(r.publication.date,target);assert.equal(r.publication.rows[0].total,35);
 const history=await loadRuntime('lib/institutional-tpex-history.ts',true);assert.throws(()=>history.normalizeTpexDay('2026-10-21',[{Date:'20261022',Code:'6173',Name:'Synthetic', 'ForeignInvestors-Difference':20,'InvestmentTrust-Difference':10,'Dealers-Difference':5,TotalDifference:35}]),/DATE_MISMATCH/);
});
test('bounded enrichment leaves next pages for continuation when a cold four-date page consumed its budget',async()=>{
 const clock=Date.now;let elapsed=0,dated=0;Date.now=()=>clock()+elapsed;
 globalThis.fetch=async input=>{const u=new URL(input);if(u.pathname.includes('holidaySchedule'))return Response.json(calendar);const d=u.searchParams.get('date').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');dated++;elapsed+=500;return Response.json(payload(d));};
 try{const m=await loadRuntime('lib/official-analysis-datasets.ts',true),out=await m.onlineInstitutionalHistory('2330','上市',dates.at(-1));assert.equal(dated,4);assert.equal(out.attemptedDates.length,4);assert.equal(out.complete,false);assert.equal(out.missingDates.length,56);}finally{Date.now=clock;}
});
