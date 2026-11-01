import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';import {loadRuntime,runtime} from './v2-runtime.mjs';
const root='tests/fixtures/official/t86-periods/',dates=JSON.parse(readFileSync(root+'manifest.json')).latest60ExpectedDates;
const db=runtime(),normalize=await loadRuntime('lib/institutional-market-history.ts'),real=date=>normalize.normalizeTwseDay(date,JSON.parse(gunzipSync(readFileSync(root+date+'.json.gz')))).rows.find(r=>r.id==='2330'),original=fetch;
test.afterEach(()=>{globalThis.fetch=original;});test.after(()=>db.close());
test('partial analysis with missingDates is never returned from TTL cache; complete analysis remains cacheable',async()=>{
 const c=await loadRuntime('lib/stock-client-cache.ts',true);let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({history:{days:[real(dates.at(-1))],calendarDates:dates,missingDates:dates.slice(0,-1),complete:false}});};
 await c.stockQuery('partial','/offline',{},900000);await c.stockQuery('partial','/offline',{},900000);assert.equal(calls,2);
 globalThis.fetch=async()=>{calls++;return Response.json({history:{days:dates.map(real),calendarDates:dates,missingDates:[],complete:true}});};
 await c.stockQuery('complete','/offline',{},900000);await c.stockQuery('complete','/offline',{},900000);assert.equal(calls,3);
});
test('date-specific invalid publication cannot stop older sessions; reentry bootstraps calendar before missing-date batches',async()=>{
 const c=await loadRuntime('lib/institutional-history-client.ts',true),bad=dates.at(-5);let seen=[],last;
 const read=async url=>{const u=new URL(url,'https://isolated.invalid'),requested=u.searchParams.get('dates')?.split(','),pageDates=requested||dates.slice(-4).reverse();seen.push(pageDates);return Response.json({history:{symbol:'2330',market:'上市',through:dates.at(-1),calendarVerified:true,calendarDates:dates,pageDates,days:pageDates.filter(d=>d!==bad).map(real),errors:pageDates.includes(bad)?[{date:bad,errorCode:'OFFICIAL_INSTITUTIONAL_INVALID_ROWS'}]:[]}});};
 await assert.rejects(()=>c.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,s=>{last=s;},read),/OFFICIAL_INSTITUTIONAL_INVALID_ROWS/);
 assert.equal(last.days.length,59);assert.deepEqual(last.missingDates,[bad]);assert.equal(last.calendarDates.includes(bad),true,'failed date is not invented holiday');
 // Create four missing sessions in another client and interrupt; reentry must request a4-date batch.
 const c2=await loadRuntime('lib/institutional-history-client.ts',true);let pages=0;
 await assert.rejects(()=>c2.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,()=>{},async url=>{if(++pages===2)throw Error('SYNTHETIC_INTERRUPTION');return read(url);}),/SYNTHETIC_INTERRUPTION/);
 let first;
 await assert.rejects(()=>c2.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,()=>{},async url=>{first=new URL(url,'https://isolated.invalid').searchParams.get('dates')?.split(',');throw Error('CAPTURE');}),/CAPTURE/);assert.equal(first,undefined,'first reentry bootstraps the current calendar before selecting4missing dates');
});
test('fresh Source page returns all verified progress and selects missing dates on reload without D1 writes',async()=>{
 const entries=new Map(),oldCaches=globalThis.caches;globalThis.caches={default:{match:async k=>entries.get(String(k))?.clone(),put:async(k,r)=>entries.set(String(k),r.clone())}};
 const before=db.prepare('SELECT total_changes() n').get().n;let dated=0;
 globalThis.fetch=async input=>{const u=new URL(input);if(u.pathname.includes('holidaySchedule'))return Response.json(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-holidays-2026.json.gz'))));dated++;const d=u.searchParams.get('date').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');return Response.json(JSON.parse(gunzipSync(readFileSync(root+d+'.json.gz'))));};
 try{let m=await loadRuntime('lib/official-institutional-page.ts',true);const a=await m.officialInstitutionalPage('2330','上市',dates.at(-1));assert.equal(a.retainedDays.length,4);m=await loadRuntime('lib/official-institutional-page.ts',true);const b=await m.officialInstitutionalPage('2330','上市',dates.at(-1));assert.equal(b.retainedDays.length,8);assert(b.pageDates.every(d=>!a.pageDates.includes(d)));assert.equal(dated,8);assert.equal(db.prepare('SELECT total_changes() n').get().n,before);}finally{if(oldCaches===undefined)delete globalThis.caches;else globalThis.caches=oldCaches;}
});
test('HTTP429 stops after the bounded page instead of continuing other upstream dates',async()=>{
 const c=await loadRuntime('lib/institutional-history-client.ts',true);let calls=0;
 await assert.rejects(()=>c.loadInstitutionalHistory('2330',dates.at(-1),new AbortController().signal,()=>{},async()=>{calls++;return Response.json({history:{symbol:'2330',market:'上市',through:dates.at(-1),calendarVerified:true,calendarDates:dates,pageDates:dates.slice(-4).reverse(),days:[],errors:[{date:dates.at(-1),errorCode:'OFFICIAL_PUBLIC_HTTP_429'}]}});}),/HTTP_429/);assert.equal(calls,1);
});
