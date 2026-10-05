import test from 'node:test';
import assert from 'node:assert/strict';
import {bundle} from './market-product-fixtures.mjs';
import {readFile} from 'node:fs/promises';
test('bubble scale expands valid small Y signals and preserves order/sign/zero',async()=>{
 const {bubbleAxisScale,bubbleCoordinates}=await bundle('lib/bubble-layout.ts');
 const values=[-.004,-.0004,0,.0004,.004],scale=bubbleAxisScale(values),ys=values.map(v=>bubbleCoordinates(v,v,scale,scale,true,false).y);
 assert.equal(ys[2],50);assert.ok(ys[0]>ys[1]&&ys[1]>ys[2]&&ys[2]>ys[3]&&ys[3]>ys[4]);assert.ok(Math.max(...ys)-Math.min(...ys)>70);
 const unknown=bubbleCoordinates(.004,.004,scale,scale,false,true);assert.equal(unknown.y,50);
 for(const mobile of [true,false]){for(const v of values){const p=bubbleCoordinates(v,v,scale,scale,true,mobile);assert.ok(p.x>=7&&p.x<=93&&p.y>=7&&p.y<=93)}}
});
test('zero-only and outlier inputs cannot create NaN or invented Y movement',async()=>{
 const {bubbleAxisScale,bubbleCoordinates}=await bundle('lib/bubble-layout.ts');
 assert.deepEqual(bubbleCoordinates(0,0,bubbleAxisScale([0,0]),bubbleAxisScale([0]),true,false),{x:50,y:50});
 assert.deepEqual(bubbleCoordinates(1e9,-1e9,.001,.001,true,true),{x:85,y:85});
});
test('stable bubble identity animates left/top/width/height; reduced-motion disables all animation',async()=>{
 const s=await readFile('components/stock/fund-flow-map.tsx','utf8'),css=await readFile('app/globals.css','utf8');
 assert.match(s,/key=\{s.name\}/);assert.doesNotMatch(s,/step < 52|Math.random/);assert.match(css,/transition:left \.85s[^}]*top \.85s[^}]*width \.85s[^}]*height \.85s/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.fund-bubble,\.fund-bubble::after\{transition:none!important;animation:none!important\}/);
});
test('same date newer official revision or newly completed exchange never reuses old bubble history',async()=>{
 const {sameMarketGeneration,mergeMarketHistory}=await bundle('lib/market-flow-view.ts');
 const summary={date:'2026-10-05',officialRevision:'r2',marketCoverage:{twse:true,tpex:true},rows:[{id:'2330'},{id:'6488'}]};
 const previous={date:summary.date,officialRevision:'r1',marketCoverage:{twse:true,tpex:false},rows:[{id:'2330'}],sectorFrames:[{date:summary.date}]};
 assert.equal(sameMarketGeneration(summary,previous),false);assert.equal(mergeMarketHistory(summary,previous),summary);
 const aligned={...previous,officialRevision:'r2',marketCoverage:summary.marketCoverage};assert.equal(sameMarketGeneration(summary,aligned),true);assert.equal(mergeMarketHistory(summary,aligned).rows,summary.rows);
});
