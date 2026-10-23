import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {analyzeFlow}=await loadTS('lib/flow-analysis.ts');
const now=new Date('2026-09-06T08:00:00Z');
const bars=Array.from({length:5},(_,i)=>({date:`2026-09-0${i+1}`,open:100,close:i===4?101:100,high:102,low:99,volume:100000}));
const names=['Foreign_Investor','Foreign_Dealer','Investment_Trust','Dealer_self','Dealer_Hedging'];
const rows=(date='2026-09-05',buy=2000,sell=1000)=>names.map(name=>({name,date,buy,sell}));
const run=(b=bars,r=rows(),time=now)=>analyzeFlow(b,r,'test',time);
test('all four price and flow directions produce distinct observations',()=>{
 for(const [close,buy,label] of [[101,2000,'方向一致'],[101,0,'留意背離'],[99,2000,'等待止穩'],[99,0,'防守優先']]){
  const b=bars.map(v=>({...v}));b.at(-1).close=close;assert.ok(run(b,rows(undefined,buy)).headline.includes(label));
 }
});
test('net shares, volume ratio, and dealer subcategories are combined once',()=>{const a=run();assert.equal(a.net,5000);assert.equal(a.ratio,5);assert.equal(a.investors[2].net,2000);assert.equal(run(bars,[...rows(),...rows()]).net,5000)});
test('missing and partial-only data never produce a same-day conclusion',()=>{for(const r of [[],rows().slice(1),rows().map((r,i)=>i===0?{...r,buy:null}:r)]){const a=run(bars,r);assert.equal(a.net,null);assert.equal(a.headline,'歷史籌碼擷取或欄位不完整')}const stale=run(bars,rows('2026-09-04'));assert.equal(stale.status,'fallback');assert.equal(stale.displayDate,'2026-09-04');assert.equal(stale.net,5000)});
test('unknown summaries ignored and numeric strings accepted',()=>{assert.equal(run(bars,[...rows(),{date:'2026-09-05',name:'total',buy:999999,sell:0}]).net,5000);assert.equal(run(bars,rows().map(r=>({...r,buy:'2,000',sell:'1000'}))).net,5000)});
test('genuine zero is neutral, not missing',()=>{const a=run(bars,rows(undefined,1000));assert.equal(a.net,0);assert.ok(a.headline.includes('中性'))});
test('five-day total requires every category for all five quote dates',()=>{const all=bars.flatMap(b=>rows(b.date));assert.equal(run(bars,all).rolling,null);assert.equal(analyzeFlow(bars,all,'test',now,undefined,bars.map(b=>b.date)).rolling,25000);assert.equal(run(bars,all.slice(1)).rolling,null);assert.equal(run().rolling,null)});
test('intraday quote cannot generate directional confirmation',()=>{const a=run(bars,rows(),new Date('2026-09-05T03:00:00Z'));assert.equal(a.provisional,true);assert.ok(a.headline.includes('盤中'))});
test('foreign versus trust divergence is flagged',()=>{const r=rows().map(r=>r.name==='Investment_Trust'?{...r,buy:0,sell:9000}:r);assert.equal(run(bars,r).split,true)});
test('zero volume and absent price do not divide by zero',()=>{assert.equal(run(bars.map(b=>({...b,volume:0}))).ratio,null);assert.equal(run([]).pct,null)});
test('actual FinMind foreign dealer name completes the same day and five days',()=>{const all=bars.flatMap(b=>rows(b.date).map(r=>({...r,name:r.name==='Foreign_Dealer'?'Foreign_Dealer_Self':r.name})));const a=analyzeFlow(bars,all,'test',now,undefined,bars.map(b=>b.date));assert.equal(a.net,5000);assert.equal(a.rolling,25000);assert.equal(run(bars,[...all,...rows()]).net,5000)});
test('latest partial institutional day remains explicit rather than hiding it behind an older complete day',()=>{const partial=rows('2026-09-05').slice(0,2),complete=rows('2026-09-04');const a=run(bars,[...complete,...partial]);assert.equal(a.quoteDate,'2026-09-05');assert.equal(a.displayDate,'2026-09-05');assert.equal(a.status,'missing');assert.equal(a.net,null);assert.equal(a.usedLatest,false)});
test('Taipei theme switches at 06 and 18 regardless of device timezone',async()=>{const {taipeiTheme}=await loadTS('lib/day-theme.ts');for(const [date,theme] of [['2026-09-05T21:59:00Z','dark'],['2026-09-05T22:00:00Z','light'],['2026-09-06T09:59:00Z','light'],['2026-09-06T10:00:00Z','dark']])assert.equal(taipeiTheme(new Date(date)),theme)});
