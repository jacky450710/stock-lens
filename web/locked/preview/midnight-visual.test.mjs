import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {loadTS} from '../tests/load-ts.mjs';

// External React keeps the renderer and preview components on one hook runtime.
const temporary=mkdtempSync(resolve('.midnight-test-'));
after(()=>rmSync(temporary,{recursive:true,force:true}));
async function component(file){
 const outfile=resolve(temporary,file+'.mjs');
 await build({entryPoints:['preview/'+file+'.tsx'],bundle:true,platform:'node',format:'esm',packages:'external',outfile});
 return import(pathToFileURL(outfile).href);
}
const {MidnightF1}=await component('midnight-f1');
const {MidnightPeerPe}=await component('midnight-pe');
const {PremiumSevenSteps}=await component('premium-seven-steps');
const {PremiumInstitutionalChart}=await component('premium-institutional');
const {PremiumTechnical}=await component('premium-technical');
const {PremiumStockPreview}=await component('premium-stock-preview');
const {f1CdpView,sevenAspectView}=await loadTS('lib/stock-visual-data.ts');
const {resolveStockData}=await loadTS('lib/stock-resolved.ts');
const fixture=JSON.parse(readFileSync('preview/fixture.json','utf8'));
const render=(Component,props)=>renderToStaticMarkup(React.createElement(Component,props));

test('seven nodes preserve the existing engine state, Chinese labels and collapsed evidence',()=>{
 const view=sevenAspectView(fixture.data),html=render(PremiumSevenSteps,{data:fixture.data});
 assert.equal((html.match(/data-node=/g)||[]).length,7);
 for(const node of view.nodes)assert.ok(html.includes('data-node="'+node.key+'"')&&html.includes(node.label));
 assert.ok(html.includes('整體評分：'+view.label));
 assert.match(html,/id="premium-step-evidence"[^>]*hidden/);
 assert.doesNotMatch(html,/>\s*(pass|watch|fail|unavailable)\s*</);
});

test('PE presents unchanged quartiles, current marker, sample count and source date as relative distribution',()=>{
 const html=render(MidnightPeerPe,{data:fixture.data,comparison:fixture.peer});
 for(const value of ['20.0','15.0','24.0','同業中間 50%','8 家同業','2026-10-06'])assert.ok(html.includes(value));
 assert.match(html,/data-pe="20"/);
 assert.doesNotMatch(html,/低估區|合理區|偏高區/);
});

test('insufficient peer samples do not produce a fake PE range',()=>{
 const html=render(MidnightPeerPe,{data:fixture.data,comparison:{...fixture.peer,sampleCount:1}});
 assert.ok(html.includes('同業樣本不足'));
 assert.ok(!html.includes('pe-current-marker'));
});

test('negative EPS does not produce a fake PE range',()=>{
 const data=structuredClone(fixture.data);
 data.valuation.pe.eps=-1;
 const html=render(MidnightPeerPe,{data,comparison:fixture.peer});
 assert.ok(html.includes('同業樣本不足'));
 assert.ok(!html.includes('pe-range-track'));
});

test('asymmetric CDP prices use real nonuniform track positions and the existing price marker',()=>{
 const data=structuredClone(fixture.data),bar=data.bars.at(-1);
 bar.high=bar.close+3;bar.low=bar.close-1;
 data.datasets.rawPrice.value=data.bars;
 const view=f1CdpView(data),html=render(MidnightF1,{data});
 assert.ok(view);
 const gaps=view.checkpoints.slice(1).map((p,i)=>p.position-view.checkpoints[i].position);
 assert.ok(new Set(gaps.map(n=>n.toFixed(4))).size>1,'fixture must have unequal price gaps');
 const width=Number(html.match(/viewBox="0 0 ([\d.]+) 140"/)[1]);
 for(const p of view.checkpoints){
  const group=html.match(new RegExp('data-checkpoint="'+p.key+'"[^>]*>\\s*<circle cx="([\\d.]+)"'));
  assert.ok(group,p.key);
  assert.ok(Math.abs(Number(group[1])-(24+(width-48)*p.position/100))<1e-7);
 }
 const marker=Number(html.match(/class="f1-current"[^>]*data-x="([\d.]+)"/)[1]);
 assert.ok(Math.abs(marker-(24+(width-48)*view.marker/100))<1e-7);
 assert.ok(html.includes(view.sentence));
});

test('missing price history does not produce a fake F1 course',()=>{
 const html=render(MidnightF1,{data:{id:'2330',name:'台積電',bars:[],datasets:{}}});
 assert.ok(html.includes('資料不足'));
 assert.ok(!html.includes('midnight-racetrack'));
});

test('institutional preview defaults to ten days and preserves per-day, per-actor values',()=>{
 const html=render(PremiumInstitutionalChart,{data:fixture.data});
 assert.equal((html.match(/data-series=/g)||[]).length,30);
 assert.match(html,/aria-pressed="true"[^>]*>10日/);
 assert.match(html,/10 日累計/);
 assert.ok(html.includes('外資')&&html.includes('投信')&&html.includes('自營商'));
});

test('technical preview uses the existing chart view with price modes and timeframe controls',()=>{
 const html=render(PremiumTechnical,{data:resolveStockData(fixture.data)});
 for(const text of ['日 K','週 K','月 K','一般','還原','KD 動能','MACD','支撐與壓力'])assert.ok(html.includes(text),text);
 assert.ok((html.match(/data-candle-date=/g)||[]).length>0);
 assert.ok(!html.includes('NaN'));
});

test('missing technical history renders a status rather than invented candles',()=>{
 const html=render(PremiumTechnical,{data:resolveStockData({id:'2330',name:'台積電',bars:[],datasets:{}})});
 assert.ok(html.includes('目前僅有部分資料'));
 assert.ok(!html.includes('data-candle-date'));
});

test('integrated preview retains the existing decision, ETF, revenue and technical modules',()=>{
 const html=render(PremiumStockPreview,{});
 for(const text of ['總覽','籌碼','技術','決策','基本面','ETF 個股動向與共振','Stock Lens 決策總覽','七步選好股','月營收','MACD'])assert.ok(html.includes(text),text);
 assert.ok(html.includes('本地合成預覽資料'));
 assert.ok(html.includes('premium-race-car'));
});
