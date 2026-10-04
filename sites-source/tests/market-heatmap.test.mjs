import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {binaryTreemap,tone}=await loadTS('components/stock/market-heatmap.tsx');

test('treemap rectangle area is proportional to official turnover weight',()=>{
 const rects=binaryTreemap([{item:'A',weight:600},{item:'B',weight:300},{item:'C',weight:100}],0,0,1000,500),area=r=>r.width*r.height,map=new Map(rects.map(r=>[r.item,area(r)]));
 assert.ok(Math.abs(map.get('A')/500000-.6)<1e-9);assert.ok(Math.abs(map.get('B')/500000-.3)<1e-9);assert.ok(Math.abs(map.get('C')/500000-.1)<1e-9);
});
test('Taiwan market color buckets use red for gains and green for losses',()=>{assert.equal(tone(-5),'down-5');assert.equal(tone(-3),'down-3');assert.equal(tone(-1),'down-1');assert.equal(tone(0),'flat');assert.equal(tone(1),'up-1');assert.equal(tone(3),'up-3');assert.equal(tone(5),'up-5')});
