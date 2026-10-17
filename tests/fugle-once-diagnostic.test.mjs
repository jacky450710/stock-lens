import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';
const {createFugleOnceDiagnostic} = await loadTS('scripts/diagnostics/fugle-once.ts');
const now = new Date('2026-10-16T09:00:00Z');
// Synthetic contract data ONLY, not real prices or proof of plan entitlement.
const approval = {symbol:'2330', timeframe:'60', from:'2026-09-01', to:'2026-09-18',
  officialRangeAndPlanChecked:true, evidenceUrl:'https://developer.fugle.tw/docs/data/http-api/historical/candles/'};
function payload(n=60) {
  const rows=[];
  for(let d=1;d<=18;d++) {
    const date=`2026-09-${String(d).padStart(2,'0')}`;
    if([0,6].includes(new Date(date+'T00:00:00Z').getUTCDay()))continue;
    for(let h=9;h<=13;h++)rows.push({date:`${date}T${h.toString().padStart(2,'0')}:00:00+08:00`,open:12345.67,high:12346,low:12345,close:12345.8,volume:17});
  }
  return {symbol:'2330',exchange:'TWSE',market:'TSE',timeframe:'60',type:'EQUITY',data:rows.slice(0,n)};
}
const run = (data=payload()) => createFugleOnceDiagnostic(async()=>Response.json(data))(approval,now);
test('200: raw/valid counts and first/last timestamps only; units never claimed verified', async()=>{
  const r=await run();
  assert.equal(r.httpStatus,200);assert.equal(r.rawBarCount,60);assert.equal(r.validBarCount,60);
  assert.equal(r.errorCode,'FUGLE_RESPONSE_VALID_UNITS_UNVERIFIED');
  assert.equal(r.firstTimestamp,'2026-09-01T01:00:00.000Z');
  assert.ok(r.lastTimestamp>r.firstTimestamp);assert.equal(r.ohlcvValidation,'valid');
  assert.equal(r.volumeUnitVerified,false);assert.deepEqual(r.ma60Minimum,{required:60,met:true});
  assert.doesNotMatch(JSON.stringify(r),/12345|"data"|"open"|"volume"|"headers"/);
  assert.deepEqual(Object.keys(r).sort(),['httpStatus','errorCode','rawBarCount','validBarCount','firstTimestamp','lastTimestamp','ohlcvValidation','volumeUnitVerified','ma60Minimum'].sort());
});
for(const status of [401,403,429,302,500])test(`${status}: exactly one GET, never retries/fallbacks or prints body`,async()=>{
  let calls=0;
  const r=await createFugleOnceDiagnostic(async(url,init)=>{
    calls++;assert.equal(url.origin,'https://api.fugle.tw');
    assert.equal(url.pathname,'/marketdata/v1.0/stock/historical/candles/2330');
    assert.equal(url.searchParams.get('timeframe'),'60');
    assert.equal(url.searchParams.get('from'),approval.from);assert.equal(url.searchParams.get('to'),approval.to);
    assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.ok(init.signal);
    assert.equal(Object.hasOwn(init,'headers'),false);
    return new Response('untrusted-provider-content',{status});
  })(approval,now);
  assert.equal(calls,1);assert.equal(r.httpStatus,status);
  assert.equal(r.errorCode,status===401||status===403?'FUGLE_AUTH_OR_ENTITLEMENT_REJECTED':status===429?'FUGLE_RATE_LIMITED':'FUGLE_HTTP_ERROR');
  assert.doesNotMatch(JSON.stringify(r),/untrusted-provider-content/);
});
test('timeout: one attempt, bounded wall time, no exception text',async()=>{
  let calls=0;const start=Date.now();
  const r=await createFugleOnceDiagnostic(async()=>{calls++;return new Promise(()=>{});})(approval,now);
  assert.equal(r.errorCode,'FUGLE_TIMEOUT');assert.equal(r.httpStatus,null);assert.equal(calls,1);
  assert.ok(Date.now()-start<8000);
});
test('body stall is also bounded and stream is cancelled',async()=>{
  let cancelled=false;
  const r=await createFugleOnceDiagnostic(async()=>new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'Content-Type':'application/json'}}))(approval,now);
  assert.equal(r.errorCode,'FUGLE_TIMEOUT');assert.equal(r.httpStatus,200);assert.equal(cancelled,true);
});
test('network failure is not an auth error; no raw exception returned',async()=>{
  const r=await createFugleOnceDiagnostic(async()=>{throw Error('private-provider-content');})(approval,now);
  assert.equal(r.errorCode,'FUGLE_NETWORK_ERROR');assert.equal(r.httpStatus,null);
  assert.doesNotMatch(JSON.stringify(r),/private-provider-content/);
});
for(const n of [0,1,59])test(`${n} bars: never invent MA60 history`,async()=>{
  const r=await run(payload(n));assert.equal(r.rawBarCount,n);assert.equal(r.validBarCount,n);
  assert.equal(r.ma60Minimum.met,false);assert.equal(r.errorCode,n?'INSUFFICIENT_60M_HISTORY':'FUGLE_EMPTY');
});
for(const [name,change] of [
  ['bad OHLC',p=>p.data[0].high=1],['negative volume',p=>p.data[0].volume=-1],
  ['missing volume',p=>delete p.data[0].volume],['duplicate',p=>p.data[1]=p.data[0]],
  ['off-session',p=>p.data[0].date='2026-09-01T13:30:00+08:00'],
  ['invalid date',p=>p.data[0].date='2026-02-30T09:00:00+08:00'],
  ['out of range',p=>p.data[0].date='2026-08-31T09:00:00+08:00'],
  ['wrong symbol',p=>p.symbol='6488'],['wrong exchange',p=>p.exchange='TPEx'],
])test(name+' rejected without raw response',async()=>{
  const p=payload();change(p);const r=await run(p);assert.equal(r.errorCode,'FUGLE_RESPONSE_INVALID');
});
test('reverse sort and mixed offsets normalize actual instants',async()=>{
  const p=payload();p.data[1].date=new Date(p.data[1].date).toISOString();p.data.reverse();
  const r=await run(p);assert.equal(r.validBarCount,60);assert.equal(r.firstTimestamp,'2026-09-01T01:00:00.000Z');
});
for(const [name,response] of [
  ['HTML',()=>new Response('<html>untrusted</html>',{headers:{'Content-Type':'text/html'}})],
  ['invalid JSON',()=>new Response('untrusted invalid JSON',{headers:{'Content-Type':'application/json'}})],
  ['oversize body',()=>new Response('x'.repeat(512*1024+1),{headers:{'Content-Type':'application/json'}})],
  ['oversize declared length',()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'900000'}})],
])test(name+' bounded and rejected',async()=>{
  const r=await createFugleOnceDiagnostic(async()=>response())(approval,now);
  assert.equal(r.errorCode,'FUGLE_RESPONSE_INVALID');assert.doesNotMatch(JSON.stringify(r),/untrusted/);
});
test('default is disabled and does not access environment credentials',async()=>{
  assert.equal((await createFugleOnceDiagnostic()()).errorCode,'OFFICIAL_RANGE_AND_PLAN_UNVERIFIED');
  assert.equal((await createFugleOnceDiagnostic()(approval,now)).errorCode,'PRIVATE_AUTHENTICATED_TRANSPORT_MISSING');
});
for(const patch of [{symbol:'6488'},{timeframe:'5'},{officialRangeAndPlanChecked:false},{from:'2026-01-01'},
  {to:'2026-10-17'},{from:'2026-09-31'},{evidenceUrl:'https://unknown.invalid/docs/'},
  {evidenceUrl:'https://developer.fugle.tw/docs/?credential=untrusted'}])test('unapproved config fails closed '+JSON.stringify(patch),async()=>{
  let calls=0;const r=await createFugleOnceDiagnostic(async()=>{calls++;return Response.json(payload());})({...approval,...patch},now);
  assert.equal(r.errorCode,'OFFICIAL_RANGE_AND_PLAN_UNVERIFIED');assert.equal(calls,0);
});
test('concurrent and repeated calls can spend transport only once',async()=>{
  let calls=0;const fn=createFugleOnceDiagnostic(async()=>{calls++;await new Promise(r=>setTimeout(r,10));return Response.json(payload());});
  const [a,b]=await Promise.all([fn(approval,now),fn(approval,now)]);
  assert.equal(calls,1);assert.equal(a.httpStatus,200);assert.equal(b.errorCode,'DIAGNOSTIC_ALREADY_USED');
  assert.equal((await fn(approval,now)).errorCode,'DIAGNOSTIC_ALREADY_USED');
});
test('private tool has no secret access, default fetch, storage, server wrapper or public route',()=>{
  const source=readFileSync('scripts/diagnostics/fugle-once.ts','utf8');
  assert.doesNotMatch(source,/process\.env|cloudflare:workers|server-snapshot|server-fugle|console\.|D1Database|\bfetch\s*\(/);
  const imports=[...source.matchAll(/^import .*from ['"]([^'"]+)['"]/gm)].map(x=>x[1]);
  assert.deepEqual(imports,['../../lib/fugle-60m']);
});
