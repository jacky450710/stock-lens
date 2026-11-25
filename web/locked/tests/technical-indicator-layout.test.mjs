import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const require = createRequire(import.meta.url);
const bundle = await build({
 stdin: {contents: `
  import {createElement} from 'react';
  import {renderToStaticMarkup} from 'react-dom/server';
  import {KDIndicator} from './components/stock/kd-indicator';
  export const render = props => renderToStaticMarkup(createElement(KDIndicator, props));
 `, resolveDir: process.cwd(), loader: 'js'},
 bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
 external: ['react','react/*','react-dom','react-dom/*'], loader: {'.css':'empty'},
});
const mod = {exports:{}};
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const {render} = mod.exports;

test('KD preserves the 0–100 scale and differentiates K and D without changing the values', () => {
 const html = render({points:[{k:12,d:30},{k:84,d:70}],dates:['2026-11-24','2026-11-25'],modeLabel:'一般日 K'});
 assert.match(html, /固定 0 至 100，20 和 80 為參考線/);
 assert.equal((html.match(/data-reference="true"/g)||[]).length,2);
 assert.match(html, /84\.00/);
 assert.match(html, /70\.00/);
 assert.match(html, /M 0 88 L 100 16/);
 assert.match(html, /高檔區/);
 assert.match(html, /K 向上穿越 D/);
 assert.match(html, /2026-11-25/);
});

test('KD leaves gaps, caps display at 60 bars, and never calls equal or missing a crossover', () => {
 const props = {dates:Array.from({length:62},(_,i)=>String(i)),modeLabel:'15 分 K'};
 const points = [...Array(59).fill({k:60,d:60}),null,{k:50,d:50},{k:50,d:50}];
 const html = render({...props,points});
 assert.match(html,/15 分 K · 近 60 根/);
 assert.match(html,/K 與 D 相同/);
 assert.equal((html.match(/\bM /g)||[]).length,4);
 assert.doesNotMatch(html,/穿越/);
 assert.match(render({...props,points:[]}),/目前無可用的 KD 資料/);
});

test('成交量分析 is rendered once, directly after the main K-line panel and before other indicator cards', async () => {
 const source = await readFile(new URL('../components/stock/stock-home.tsx',import.meta.url),'utf8');
 const tab = source.split('id="stock-panel-technical"')[1].split('id="stock-panel-decision"')[0];
 assert.equal((tab.match(/title="成交量分析"/g)||[]).length,1);
 assert.match(tab, /<\/Panel>\s*\{view&&<Panel title="成交量分析"/);
 const titles = ['價格與成交量','成交量分析','R2 日線指標','技術分析總覽','KD 指標','MACD 指標'];
 const order = titles.map(title=>tab.indexOf(title));
 assert.ok(order.every((position,i)=>position>=0&&(i===0||position>order[i-1])),order.join(','));
});
