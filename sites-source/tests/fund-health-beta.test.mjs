import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {build} from 'esbuild';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from './load-ts.mjs';
const {analyzeFlow}=await loadTS('lib/flow-analysis.ts');
await build({entryPoints:['components/stock/fund-health-beta.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:'tests/.fund-health-test.mjs',jsx:'automatic'});
const {FundHealthBeta,priceInstitutionLabel}=await import('./.fund-health-test.mjs');
const report=JSON.parse(readFileSync('reports/phase6-gate-audit.json'));
const observed=[];
for(const id of ['2308','4104','6488','2330','6182'])test(`${id}: saved real canonical fixture, missing calendar fails closed, Beta preserves existing data`,()=>{
 const s=report.snapshots.find(s=>s.symbol===id);assert.ok(s);
 const bars=[{date:s.tradeDate,close:100,volume:1},{date:s.tradeDate,close:101,volume:1}];
 const flow=analyzeFlow(bars,[],s.source,new Date('2026-09-20'),s.canonicalDays);
 assert.equal(flow.rolling,null);assert.equal(flow.rollingVerified,false);
 assert.deepEqual(flow.latestInvestors.map(x=>x.net),['foreign','trust','dealer'].map(k=>s.canonicalDays.at(-1)[k]));
 const html=renderToStaticMarkup(createElement(FundHealthBeta,{flow,records:s.records}));
 assert.ok(html.includes('資金體檢 Beta'));assert.ok(html.includes('5日法人資料不足'));assert.ok(!html.includes('NaN'));
 observed.push({symbol:id,market:s.market,fixtureDate:s.tradeDate,latest:s.canonicalDays.at(-1),fiveDay:'UNVERIFIED',render:'PASS'});
});
test('verified institutional calendar controls sums and missing middle dates cannot be skipped',()=>{
 const dates=['2026-09-11','2026-09-14','2026-09-15','2026-09-17','2026-09-18'];
 const days=dates.map((date,i)=>({date,foreign:i+1,trust:-i,dealer:2}));
 const f=analyzeFlow([],[],'unit',new Date('2026-09-20'),days,dates);
 assert.equal(f.rollingVerified,true);assert.deepEqual(f.rollingInvestors.map(x=>x.net),[15,-10,10]);assert.equal(f.rolling,15);
 const missing=analyzeFlow([],[],'unit',new Date('2026-09-20'),[{date:'2026-09-10',foreign:99,trust:99,dealer:99},...days.filter(d=>d.date!==dates[2])],dates);
 assert.equal(missing.rolling,null);assert.equal(missing.rollingVerified,false);
});
test('four descriptive quadrants, neutral, missing and date mismatch',()=>{
 const base={quoteDate:'2026-09-18',displayDate:'2026-09-18',provisional:false};
 const cases=[[1,1,'資金價格共振'],[1,-1,'法人承接 / 價格尚未同步'],[-1,1,'價格強但法人偏賣'],[-1,-1,'資金價格共弱']];
 for(const [net,pct,label] of cases)assert.equal(priceInstitutionLabel({...base,net,pct}),label);
 assert.match(priceInstitutionLabel({...base,net:0,pct:1}),/中性/);
 assert.match(priceInstitutionLabel({...base,net:null,pct:1}),/資料不足/);
 assert.match(priceInstitutionLabel({...base,net:1,pct:1,quoteDate:'2026-09-17'}),/日期不同/);
});
test('Beta adds no fetch, effect, or request client',()=>{
 const source=readFileSync('components/stock/fund-health-beta.tsx','utf8');assert.ok(!/fetch\(|useEffect|useSWR|axios/.test(source));
 writeFileSync('reports/dual-track-beta-test.json',JSON.stringify({note:'Saved real history fixtures; not live backfill acceptance. Market price signs in rendering tests are unit inputs.',observed},null,2));
});
