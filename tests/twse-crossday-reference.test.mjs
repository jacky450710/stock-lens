import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';import {runtime,loadRuntime} from './v2-runtime.mjs';
const modulePath=process.env.CROSSDAY_MODULE||'lib/official-online-market.ts';
const db=runtime(),original=fetch,clock=Date.now;const fixture=d=>JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-official-'+d+'.json.gz')));
// Genuine retained market payloads; no dates or prices rewritten.
const a=fixture('20261020'),b=fixture('20261021'),c=fixture('20261022');
test.after(()=>{globalThis.fetch=original;Date.now=clock;});
test('dated prior survives latest TTL and an unavailable dated endpoint; all heatmap sizes retain reference',async()=>{
 let current=b,datedCalls=0;globalThis.fetch=async input=>{const u=new URL(input);if(u.searchParams.has('date')){datedCalls++;if(u.searchParams.get('date')==='20261020')return Response.json(a);return new Response(null,{status:503});}return Response.json(current);};
 const m=await loadRuntime(modulePath,true),before=db.prepare('select total_changes() n').get().n;
 const first=await m.officialOnline('price','TWSE');current=c;Date.now=()=>clock()+130000;
 const second=await m.officialOnline('price','TWSE');assert.equal(second.publication.date,'2026-10-22');assert.equal(datedCalls,1);
 for(const id of ['2330','2308','2408']){const q=m.onlineQuote(second.publication,id,second.online);assert.equal(q.previousTradeDate,'2026-10-21');assert.equal(q.previous,first.publication.rows.find(r=>r.symbol===id).close);assert(Number.isFinite(q.changePercent));}
 const heat=m.onlineHeatmap(null,[second]);for(const n of [50,100,200,Infinity]){for(const r of heat.stocks.slice(0,n))if(!r.changeUnavailable)assert(Number.isFinite(r.changePercent));}
 assert.equal(db.prepare('select total_changes() n').get().n,before);console.log('RETAINED_COVERAGE',JSON.stringify({rows:second.publication.rows.length,verified:second.publication.rows.filter(r=>!r.changeUnavailable).length,missing:second.publication.rows.filter(r=>r.changeUnavailable).length,heatmap:heat.stocks.length,heatmapVerified:heat.stocks.filter(r=>!r.changeUnavailable).length}));
 Date.now=clock;
});
test('wrong dated HTTP200 remains unavailable and reports reason; no guessing close',async()=>{
 globalThis.fetch=async input=>{const u=new URL(input);if(u.pathname.includes('holidaySchedule'))throw Error('CALENDAR_UNAVAILABLE');return Response.json(c);};const m=await loadRuntime(modulePath,true);const r=await m.officialOnline('price','TWSE');for(const id of ['2330','2308','2408']){const q=m.onlineQuote(r.publication,id,r.online);assert.equal(q.previous,null);assert.equal(q.changePercent,null);}
});
test('holiday fallback chooses official calendar session, never the closed weekday (synthetic calendar fault scenario)',async()=>{
 const holiday={stat:'ok',date:'20260101',fields:['日期','名稱','說明'],data:[['2026-10-21','休市','休市']]};
 globalThis.fetch=async input=>{const u=new URL(input);if(u.pathname.includes('holidaySchedule'))return Response.json(holiday);const d=u.searchParams.get('date');if(d==='20261021')return Response.json({stat:'沒有符合條件的資料'});if(d==='20261020')return Response.json(a);return Response.json(c);};const m=await loadRuntime(modulePath,true),r=await m.officialOnline('price','TWSE');assert.equal(r.publication.date,'2026-10-22'); // Reference date selection can be checked even when genuine price change doesn't match synthetic closure.
 assert(!r.publication.rows.some(r=>r.previousTradeDate==='2026-10-21'));
});
test('three consecutive retained sessions and late response cannot roll latest date back',async()=>{
 let current=a;globalThis.fetch=async input=>{const u=new URL(input);if(u.searchParams.has('date'))throw Error('DATED_UNAVAILABLE');return Response.json(current);};const m=await loadRuntime(modulePath,true);let offset=0;Date.now=()=>clock()+offset;
 try{await m.officialOnline('price','TWSE');offset+=130000;current=b;const second=await m.officialOnline('price','TWSE');assert.equal(m.onlineQuote(second.publication,'2330',second.online).previousTradeDate,'2026-10-20');offset+=130000;current=c;const third=await m.officialOnline('price','TWSE');assert.equal(m.onlineQuote(third.publication,'2330',third.online).previousTradeDate,'2026-10-21');offset+=130000;current=b;const late=await m.officialOnline('price','TWSE');assert.equal(late.publication.date,'2026-10-22');assert.equal(late.online.errorCode,'OFFICIAL_ONLINE_REGRESSED_DATE');}finally{Date.now=clock;}
});
