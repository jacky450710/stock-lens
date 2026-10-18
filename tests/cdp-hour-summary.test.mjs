import test from 'node:test';import assert from 'node:assert/strict';
import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {build} from 'esbuild';import {mkdirSync,readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
import {loadTS} from './load-ts.mjs';
const {summarizeCdpHour}=await loadTS('lib/cdp-hour-summary.ts');
const {cdpHourFixture,PREVIEW_AS_OF}=await loadTS('preview/cdp-hour-fixtures.ts');const now=new Date(PREVIEW_AS_OF);
const model=(dir,price)=>{const {reference,snapshot}=cdpHourFixture(dir);return summarizeCdpHour(reference,snapshot,price,now);};
for(const [dir,price,state] of [['up',105,'強多共振'],['up',102,'偏多觀察'],['down',98,'偏空觀察'],['down',102,'無明確共振'],['flat',100,'無明確共振'],['up',99.8,'偏多觀察']])test(`${dir}/${price}: ${state}`,()=>{const m=model(dir,price);assert.equal(m.state,state);assert.equal(m.eligible,true);assert.ok(Number.isFinite(m.ma60));});
test('strong requires all four conditions; bearish signal does not override contradiction',()=>{assert.equal(model('up',105).basicResonance,true);assert.equal(model('flat',105).state,'無明確共振');assert.equal(model('down',105).state,'無明確共振');assert.equal(model('up',95).state,'無明確共振');});
for(const scenario of ['missing','invalid','wrong-symbol','short','date-mismatch','stale','refresh-failed','future','missing-price'])test(scenario+' cannot claim resonance',()=>{
 const {reference,snapshot}=cdpHourFixture();let s=snapshot,price=105;
 if(scenario==='missing')s=null;
 if(scenario==='invalid')s={...snapshot,validation:{valid:false}};
 if(scenario==='wrong-symbol')s={...snapshot,symbol:'6488'};
 if(scenario==='short')s={...snapshot,bars:snapshot.bars.slice(-59)};
 if(scenario==='date-mismatch')reference.applicableTradeDate='2026-10-17';
 if(scenario==='stale')s={...snapshot,stale:true};
 if(scenario==='refresh-failed')s={...snapshot,refreshFailed:true};
 if(scenario==='future')reference.applicableTradeDate='2030-01-01';
 if(scenario==='missing-price')price=null;
 const m=summarizeCdpHour(reference,s,price,now);assert.equal(m.state,'無明確共振');assert.equal(m.eligible,false);assert.equal(m.basicResonance,null);
});
test('CDP absence/invalid levels never pass; completed data is not mutated',()=>{const {reference,snapshot}=cdpHourFixture();const before=JSON.stringify(snapshot);assert.equal(summarizeCdpHour(null,snapshot,105,now).eligible,false);assert.equal(summarizeCdpHour({...reference,levels:{...reference.levels,NH:90}},snapshot,105,now).eligible,false);summarizeCdpHour(reference,snapshot,105,now);assert.equal(JSON.stringify(snapshot),before);});
test('actual card includes five levels, finite MA60 and collapsed secondary details',async()=>{
 mkdirSync('work',{recursive:true});const file=resolve('work/cdp-hour-card.mjs');await build({entryPoints:['components/stock/cdp-hour-summary.tsx'],bundle:true,format:'esm',platform:'node',outfile:file,external:['react','react-dom'],logLevel:'silent'});
 const {CdpHourSummaryCard}=await import(pathToFileURL(file));const html=renderToStaticMarkup(React.createElement(CdpHourSummaryCard,{model:model('up',105)}));assert.match(html,/強多共振/);assert.match(html,/MA60/);for(const k of ['AH','NH','CDP','NL','AL'])assert.match(html,new RegExp('>'+k+'<'));assert.match(html,/<details>/);assert.doesNotMatch(html,/<details open/);
 const missing=renderToStaticMarkup(React.createElement(CdpHourSummaryCard,{model:summarizeCdpHour(null,null,null,now)}));assert.match(missing,/暫無法判定共振/);assert.doesNotMatch(missing,/NaN|undefined|Infinity/);
});
test('component adds no request/effect and existing analysis/transport are not replaced',()=>{const c=readFileSync('components/stock/cdp-hour-summary.tsx','utf8'),integration=readFileSync('preview/midnight-f1.tsx','utf8');assert.doesNotMatch(c,/fetch\(|useEffect|setInterval/);assert.match(integration,/buildCdpResonance\(reference,snapshot\)/);assert.match(integration,/<CdpHourSummaryCard/);});
