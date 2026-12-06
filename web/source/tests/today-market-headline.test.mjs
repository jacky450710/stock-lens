import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {build} from 'esbuild';

const require = createRequire(import.meta.url);
const bundle = await build({
 stdin: {contents: `
  import {createElement} from 'react';
  import {renderToStaticMarkup} from 'react-dom/server';
  import {TodayMarketNumbers} from './components/stock/today-dashboard';
  import {IndexMarket,homeOfficialForeign,listedIndexQuote} from './components/stock/index-market';
  export {dashboardMemo} from './lib/screen-market-source';
  export function render(snapshot,chips,tape,official=null) {
   const listed=listedIndexQuote(snapshot,official,chips,tape);
   return {
    headline:renderToStaticMarkup(createElement(TodayMarketNumbers,{
     index:listed,foreign:homeOfficialForeign(chips),quoteDate:snapshot.quoteDate,loadingIndex:!chips,
    })),
    detail:renderToStaticMarkup(createElement(IndexMarket,{snapshot,listed,chips,refresh:0})),
   };
  }
 `, resolveDir: process.cwd(), loader: 'js'},
 bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
 external: ['react','react/*','react-dom','react-dom/*'], loader: {'.css':'empty'},
 plugins: [{name:'fixture-runtime',setup(plugin) {
  plugin.onResolve({filter:/^cloudflare:workers$/}, () => ({path:'cloudflare:workers',namespace:'fixture'}));
  plugin.onLoad({filter:/.*/,namespace:'fixture'}, () => ({contents:'export const env={}; export function waitUntil(){throw Error("Unexpected background work");}'}));
 }}],
});
const mod = {exports:{}};
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const {render,dashboardMemo} = mod.exports;

const date = '2026-11-30';
const snapshot = {date,quoteDate:date,quotes:[],sectors:[],calendar:[],masterCount:0,shardCount:0};
const chips = {targetTradeDate:date,values:{foreign:34255000000},indices:{TWSE:{date,close:41119.55,change:1811.47}}};

test('both cards show the R2 TAIEX even when the separate market snapshot has no index', () => {
 const {headline,detail}=render(snapshot,chips);
 assert.match(headline, /td-headline">41,119\.55<\/strong><small>大盤 · 11\/30<\/small>/);
 assert.match(headline, /\+1,811\.47 \(\+4\.61%\)/);
 assert.doesNotMatch(headline, /指數資料待更新/);
 assert.match(detail, /41,119\.55/);
 assert.match(detail, /\+1,811\.47/);
});

test('the foreign headline waits for official data and never substitutes the estimated total', () => {
 const pending=render(snapshot).headline;
 assert.match(pending, /指數讀取中/);
 assert.match(pending, /外資（上市官方） <b class="">—/);
 const ready=render(snapshot,chips).headline;
 assert.match(ready, /\+342\.55億/);
 assert.doesNotMatch(pending+ready, /全市場外資估算|328\.13億/);
 assert.match(render(snapshot,{...chips,indices:{},values:{}}).headline, /指數資料待更新/);
 assert.match(render(snapshot,{...chips,values:{foreign:0}}).headline, /0\.00億/);
});

test('a newer intraday quote leads both cards and a missing quote retains the dated R2 close', () => {
 const nextDate='2026-12-01',tape={asOf:nextDate,previous:41119.55,time:'10:15',bars:[
  {date:nextDate+'T10:15:00+08:00',open:41120,high:42010,low:41090,close:42000,volume:0},
 ]};
 const next={...snapshot,date:nextDate,quoteDate:nextDate};
 assert.match(render(next,chips,tape).headline, /42,000\.00<\/strong><small>大盤 · 12\/01/);
 assert.match(render(next,chips,tape).detail, /42,000\.00/);
 assert.match(render(next,chips).headline, /41,119\.55<\/strong><small>大盤 · 11\/30/);
});

test('an explicit dashboard refresh bypasses a warm cache', async () => {
 let requests=0;
 const load=async()=>++requests,usable=value=>value>0;
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable),1);
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable),1);
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable,true),2);
 assert.equal(await dashboardMemo('market-chips-fixture',120,load,usable),2);
});

test('a late unforced response cannot replace a refreshing request result', async () => {
 const usable=value=>value>0;
 const older=Promise.withResolvers();
 const pending=dashboardMemo('market-chips-race',120,()=>older.promise,usable);
 assert.equal(await dashboardMemo('market-chips-race',120,async()=>2,usable,true),2);
 older.resolve(1);
 await pending;
 assert.equal(await dashboardMemo('market-chips-race',120,async()=>3,usable),2);
});
