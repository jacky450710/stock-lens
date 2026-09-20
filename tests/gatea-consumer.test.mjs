import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';
const {analyzeFlow}=await loadTS('lib/flow-analysis.ts');
const bars=[{date:'2026-09-17',close:100,volume:10000},{date:'2026-09-18',close:102,volume:10000}];
test('canonical dates and five effective institutional days; individual missing fields remain independent',()=>{
 const days=['2026-09-10','2026-09-11','2026-09-14','2026-09-15','2026-09-16'].map(date=>({date,foreign:100,trust:-20,dealer:null}));
 const f=analyzeFlow(bars,[],'test',new Date('2026-09-20'),days);
 assert.equal(f.displayDate,'2026-09-16');assert.equal(f.quoteDate,'2026-09-18');assert.deepEqual(f.investors.map(x=>x.net),[100,-20,null]);assert.deepEqual(f.rollingInvestors.map(x=>x.net),[500,-100,null]);assert.equal(f.rolling,null);
});
test('five saved official regression snapshots map canonical signed values without recalculation',()=>{
 const report=JSON.parse(readFileSync('reports/phase6-gate-audit.json'));
 for(const id of ['2308','2330','2344','4104','6488']){
  const s=report.snapshots.find(s=>s.symbol===id);assert.ok(s,id);
  const f=analyzeFlow(bars,[],s.source,new Date('2026-09-20'),s.canonicalDays),last=s.canonicalDays.at(-1);
  assert.equal(f.displayDate,s.tradeDate,id);assert.deepEqual(f.investors.map(x=>x.net),[last.foreign,last.trust,last.dealer],id);
  for(const [i,key] of ['foreign','trust','dealer'].entries())assert.equal(f.rollingInvestors[i].net,s.canonicalDays.slice(-5).reduce((n,d)=>n+d[key],0),id+key);
 }
});
