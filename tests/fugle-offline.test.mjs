import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {loadTS} from './load-ts.mjs';
const {validateFugleOffline}=await loadTS('scripts/diagnostics/fugle-offline-entry.ts');
const {normalizeFugle60m}=await loadTS('lib/fugle-60m.ts');
const {hourlyIndicators}=await loadTS('lib/cdp-resonance.ts');
const now=new Date('2026-10-18T00:00:00Z');
// Synthetic local input ONLY. This is not the user's real JSON/85-candle evidence.
function payload(n=60){
 const data=[];
 for(let d=1;d<=18;d++){
  const day=`2026-09-${String(d).padStart(2,'0')}`;
  if([0,6].includes(new Date(day+'T00:00:00Z').getUTCDay()))continue;
  for(let hour=9;hour<=13;hour++)data.push({date:`${day}T${hour.toString().padStart(2,'0')}:00:00+08:00`,open:100,high:102,low:99,close:101,volume:12});
 }
 return {symbol:'2330',timeframe:'60',exchange:'TWSE',market:'TSE',type:'EQUITY',data:data.slice(0,n)};
}
test('actual normalizer/MA implementation, 13:00 short bar, no production claims',()=>{
 const p=payload(),expected=normalizeFugle60m(p,'2330','上市',now),r=validateFugleOffline(p,now);
 assert.equal(r.engineAccepted,true);assert.equal(r.completedBarCount,60);assert.equal(r.individuallyCompletedRows,60);
 assert.equal(r.lastEndTime,expected.bars.at(-1).endTime);assert.match(r.lastEndTime,/05:30:00/);
 assert.equal(r.ma60,hourlyIndicators(expected.bars).ma.MA60.at(-1));assert.equal(r.ma60Finite,true);
 assert.equal(r.conversionMatches,60);assert.equal(r.officialVolumeUnitVerified,false);
 assert.equal(r.productionSecretVerified,false);assert.equal(r.productionPublished,false);assert.equal(r.premiumRestored,false);
 assert.equal(r.errors.length,0);assert.ok(!('data' in r));assert.ok(!('bars' in r));
});
for(const n of [0,1,59])test(`${n} real input rows never padded to 60`,()=>{
 const p=payload(n),before=JSON.stringify(p),r=validateFugleOffline(p,now);
 assert.equal(JSON.stringify(p),before);assert.equal(r.engineAccepted,false);assert.equal(r.ma60Finite,false);
 assert.equal(r.rawBarCount,n);assert.ok(r.errors.length);if(n)assert.equal(r.completedBarCount,n);
});
test('multiple bad rows are checked through the same engine, errors not raw data',()=>{
 const p=payload();p.data[0].high=1;p.data[1].volume=-1;
 const r=validateFugleOffline(p,now);assert.equal(r.completedBarCount,null);assert.equal(r.ma60Finite,false);
 assert.ok(r.errors.some(e=>e.scope==='第 1 筆'));assert.ok(r.errors.some(e=>e.scope==='第 2 筆'));
 assert.ok(r.errors.every(e=>/^(FUGLE|INTRADAY)_/.test(e.code)));
 assert.equal(r.individuallyCompletedRows,58);
});
test('duplicate/order and identity behavior remains the real engine behavior',()=>{
 const p=payload();p.data.reverse();assert.equal(validateFugleOffline(p,now).engineAccepted,true);
 p.data[0].date=p.data[1].date;assert.equal(validateFugleOffline(p,now).engineAccepted,false);
 p.symbol='6488';assert.equal(validateFugleOffline(p,now).errors[0].code,'FUGLE_IDENTITY_INVALID');
});
test('malformed payload / malicious strings do not become report HTML or exception text',()=>{
 for(const p of [null,{}, {data:'not an array'}, {symbol:'<script>untrusted</script>',data:[]}]){
  const r=validateFugleOffline(p,now);assert.equal(r.engineAccepted,false);assert.doesNotMatch(JSON.stringify(r),/<script>|untrusted/);
 }
});
test('standalone artifact hashes match exact bundled sources and restrictive CSP',()=>{
 const html=readFileSync('tools/fugle-2330-offline.html','utf8');
 const scripts=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,2);
 const metadata=JSON.parse(scripts.find(s=>s[1].includes('application/json'))[2]);
 assert.equal(metadata.baseline,'1274a372a13c972190f099c7d9357912585e9fd0');
 for(const [path,hash] of Object.entries(metadata.sources))assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash,path);
 const script=scripts.find(s=>!s[1].includes('application/json'))[2];
 const hash=createHash('sha256').update(script).digest('base64');assert.ok(html.includes(`script-src 'sha256-${hash}'`));
 const style=/<style>([\s\S]*?)<\/style>/.exec(html)[1];
 assert.ok(html.includes(`style-src 'sha256-${createHash('sha256').update(style).digest('base64')}'`));
 assert.ok(html.includes("connect-src 'none'"));assert.ok(html.includes("form-action 'none'"));
 assert.doesNotMatch(script,/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|FUGLE_API_KEY/);
 assert.doesNotMatch(html,/<(?:script|link|img|iframe)[^>]*(?:src|href)=/i);
});
