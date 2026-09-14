// Independently recompute arithmetic from captured real stock responses; never seeds runtime data.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {anomalySnapshotFromStock}=await loadTS('lib/institutional-canonical.ts');
const ids=['4104','2308','2330','2344','6488','2317','2454','2303','2881','2603'];
const output=[];
for(const id of ids){
 const data=JSON.parse(fs.readFileSync(`/tmp/phase5-${id}.json`,'utf8'));
 const s=anomalySnapshotFromStock(data);
 for(const r of s.records){
  const key=r.institution,total=(d)=>r.institution==='total'?d.foreign+d.trust+d.dealer:d[key];
  const history=s.canonicalDays.slice(0,-1).filter(d=>key==='total'?[d.foreign,d.trust,d.dealer].every(v=>v!==null):d[key]!==null).slice(-20).map(total);
  if(r.zScore!==null){assert.equal(history.length,20);const mean=history.reduce((a,b)=>a+b,0)/20,sd=Math.sqrt(history.reduce((a,b)=>a+(b-mean)**2,0)/20);assert.ok(Math.abs(r.zScore-(r.netBuySell-mean)/sd)<1e-9)}
  if(r.participation!==null)assert.ok(Math.abs(r.participation-Math.abs(r.netBuySell)/r.volume*100)<1e-9);
  assert.equal(r.direction,r.netBuySell===null?'UNAVAILABLE':r.netBuySell>0?'BUY':r.netBuySell<0?'SELL':'NEUTRAL');
  if(r.anomalyScore!==null){const c=r.components,score=(c.zScore*.35+c.participation*.25+c.continuity*.2+c.acceleration*.1+c.liquidity*.1)*r.liquidityScore/100;assert.ok(Math.abs(score-r.anomalyScore)<1e-9)}
 }
 output.push({...s,canonicalDays:undefined});
}
const ga=JSON.parse(fs.readFileSync('/tmp/phase5-4104.json','utf8'));ga.chips=ga.chips.filter(c=>c.date<='2026-09-10');ga.bars=ga.bars.filter(b=>b.date<='2026-09-10');
output.push({...anomalySnapshotFromStock(ga),canonicalDays:undefined,case:'4104-2026-09-10'});
fs.writeFileSync('reports/phase5-numeric-audit.json',JSON.stringify({checkedAt:new Date().toISOString(),scope:'10 existing real stock snapshots; independent arithmetic, not a fresh official raw audit',stocks:output},null,2));
console.log(JSON.stringify(output.map(s=>({symbol:s.symbol,date:s.tradeDate,records:s.records.map(r=>({institution:r.institution,net:r.netBuySell,z:r.zScore,score:r.anomalyScore,status:r.status}))})),null,2));
