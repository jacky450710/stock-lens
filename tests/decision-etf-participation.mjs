import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
import {fixture} from './decision-fixture.mjs';
const {decisionEngine}=await loadTS('lib/decision-engine.ts');
const run=(otherDirection)=>{
 const f=fixture(),currentDate=f.bars.at(-1).date,previousDate=f.bars.at(-2).date;
 f.etfDecisionFlow={symbol:f.id,currentDate,previousDate,coverage:2,validation:{valid:true,complete:false,ratio:.2,publicationFailed:false},funds:[{etfCode:'0050',kind:'passive',currentDate,previousDate,sharesDelta:1000,weightDelta:.1,direction:'buy',adjustmentStatus:'verified-no-share-action',comparable:true,source:'https://example.invalid/local-test'},{etfCode:'00981A',kind:'active',currentDate,previousDate,sharesDelta:otherDirection==='sell'?-500:0,weightDelta:otherDirection==='sell'?-.05:0,direction:otherDirection,adjustmentStatus:'verified-no-share-action',comparable:true,source:'https://example.invalid/local-test'}]};
 return decisionEngine(f);
};
const a=run('unchanged');assert.ok(a.capitalFlowNarrative.narratives.some(n=>n.label==='ETF 加碼方向'&&n.evidence.some(e=>e.dataset==='etf')));assert.ok(!a.capitalFlowNarrative.narratives.some(n=>n.label==='ETF 同步加碼'));
const b=run('sell');assert.ok(b.capitalFlowNarrative.narratives.some(n=>n.label==='ETF 方向分歧'&&n.direction==='neutral'&&n.evidence.filter(e=>e.dataset==='etf').length===2));
console.log(JSON.stringify({count:2,scope:'one changed ETF among unchanged peers, opposing complete-pair directions; synthetic test only'}));
