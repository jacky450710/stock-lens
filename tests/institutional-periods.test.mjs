import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,unlinkSync} from 'node:fs';import {build} from 'esbuild';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {loadTS} from './load-ts.mjs';
const {analyzeFlow}=await loadTS('lib/flow-analysis.ts');
await build({entryPoints:['components/stock/fund-health-beta.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:'tests/.period-test.mjs',jsx:'automatic'});
const {FundHealthBeta,formatInstitutionalLots}=await import('./.period-test.mjs');unlinkSync('tests/.period-test.mjs');
test('display only conversion with rounding and signed thousands',()=>{
 for(const [n,s] of [[19677976,'+19,678 張'],[-99000,'-99 張'],[1107008,'+1,107 張'],[20685984,'+20,686 張'],[-99500,'-100 張'],[0,'0 張'],[null,'資料不足']])assert.equal(formatInstitutionalLots(n),s);
});
test('four periods require separate calendar and sum raw shares before display',()=>{
 const dates=Array.from({length:60},(_,i)=>new Date(Date.UTC(2026,6,i+1)).toISOString().slice(0,10)); // Explicit unit-test calendar, not production trading dates.
 const days=dates.map((date,i)=>({date,foreign:(i+1)*1000,trust:-100,dealer:50,total:(i+1)*1000-50}));
 const calc=d=>analyzeFlow([],[],'unit',new Date(dates.at(-1)),d,dates);
 for(const p of calc(days).institutionalPeriods){const daily=days.slice(-p.period);assert.equal(p.complete,true);assert.equal(p.total,daily.reduce((s,d)=>s+d.foreign+d.trust+d.dealer,0));assert.equal(p.total,p.investors.reduce((s,g)=>s+g.net,0));}
 for(const p of calc(days.filter(d=>d.date!==dates.at(-2))).institutionalPeriods){if(p.period===1)assert.equal(p.complete,true);else assert.equal(p.total,null);}
 for(const p of analyzeFlow([],[],'unit',new Date(),days).institutionalPeriods)assert.equal(p.total,null);
});
const audit=JSON.parse(readFileSync('reports/phase6-gate-audit.json'));
for(const id of ['1101','2308','2330','6488'])test(`${id}: current/saved canonical evidence displays four honest unavailable periods in lots`,()=>{
 const live=id==='1101'?JSON.parse(readFileSync('reports/period-1101-evidence.json')):null;
 const s=live||audit.snapshots.find(s=>s.symbol===id);assert.ok(s);
 const flow=analyzeFlow([],[],'existing',new Date('2026-09-20'),s.days||s.canonicalDays);
 const html=renderToStaticMarkup(createElement(FundHealthBeta,{flow,records:s.records||[]}));
 for(const n of [3,5,10,20,30,60])assert.ok(html.includes(`<h3>${n}日</h3>`));const cards=html.match(/<section class="institutional-period-card"[\s\S]*?<\/section>/g)||[];for(const period of flow.institutionalPeriods){const card=cards.find(c=>c.includes(`<h3>${period.period}日</h3>`));if(period.period!==1)assert.equal(card.includes('source-ready'),period.complete);}assert(html.includes('暫無資料')||html.includes('僅涵蓋'));
 assert.ok(html.includes('法人買賣超'));assert.ok(html.includes(' 張'));assert.ok(!/ 股</.test(html));
 assert.equal(flow.net,flow.latestInvestors.every(g=>g.net!==null)?flow.latestInvestors.reduce((s,g)=>s+g.net,0):null);
});
