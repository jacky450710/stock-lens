import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';

const {parseTdccHistory,tdccValue,tdccWeekPrices,tdccByCandle,tdccSymbolFromUrl} = await loadTS('lib/tdcc-holdings.ts');
const symbol='0050';
const first={date:'2026-02-13',totalHolders:2000,gt:[[53.1,32],[48.5,18],[40,10],[36,8]],lte:[[14,1470],[20,1830],[29,1942],[36.9,1968]]};
const last={...first,date:'2026-02-20',gt:[[55,31],[49,17],[41,9],[37,6]]};
const doc={schemaVersion:1,symbol,thresholdLots:{gt:[400,600,800,1000],lte:[50,100,200,400]},pairFields:['ratio','holders'],history:[first,last]};

test('published 1.0 schema maps each threshold and ratio/holders independently, including zero',()=>{
 const rows=parseTdccHistory(doc,symbol);
 assert.equal(rows[0].totalHolders,2000);
 assert.equal(tdccValue(rows[0],'gt',1000,'ratio'),36);
 assert.equal(tdccValue(rows[1],'gt',1000,'holders'),6);
 assert.equal(tdccValue(rows[1],'lte',50,'holders'),1470);
 assert.equal(tdccValue(rows[0],'lte',400,'ratio'),36.9);
 const row=parseTdccHistory({...doc,history:[{...first,totalHolders:0,gt:first.gt.map(()=>[0,0])}]},symbol)[0];
 assert.equal(tdccValue(row,'gt',1000,'ratio'),0);
 assert.equal(tdccValue(row,'gt',300,'ratio'),null);
});

test('missing, mismatched and malformed publications stay unavailable',()=>{
 for(const input of [null,{}, {...doc,symbol:'2330'}, {...doc,schemaVersion:2},
  {...doc,pairFields:['holders','ratio']}, {...doc,thresholdLots:{...doc.thresholdLots,gt:[600,400,800,1000]}},
  {...doc,history:[first,first]}, {...doc,history:[last,first]}, {...doc,history:[{...first,date:'2026-02-30'}]},
  {...doc,history:[{...first,gt:[[21,5],null,[2,1],[1,1]]}]}, {...doc,history:[{...first,totalHolders:null}]}]){
  assert.equal(parseTdccHistory(input,symbol),null);
 }
 assert.deepEqual(parseTdccHistory({...doc,history:[]},symbol),[]);
});

test('gray price line only uses confirmed closes within each report week',()=>{
 const closes=[
  {date:'2026-02-06',close:21}, {date:'2026-02-12',close:22},
  {date:'2026-02-13',close:23,provisional:true}, {date:'2026-02-23',close:24},
 ];
 assert.deepEqual(tdccWeekPrices([first,last],closes),[22,null]);
});

test('candle alignment never backfills earlier candles or intraday bars before the weekly close',()=>{
 const bars=[
  {date:'2026-02-12'},{date:'2026-02-13',provisional:true},{date:'2026-02-13'},
  {date:'2026-02-19'},
  {date:'2026-02-20T05:00:00Z',tradeDate:'2026-02-20',endTime:'2026-02-20T05:15:00Z'},
  {date:'2026-02-20T05:15:00Z',tradeDate:'2026-02-20',endTime:'2026-02-20T05:30:00Z'},
  {date:'2026-02-23'},
 ];
 assert.deepEqual(tdccByCandle([first,last],bars).map(row=>row?.date??null),
  [null,null,first.date,first.date,first.date,last.date,last.date]);
});

test('the route accepts only a canonical stock or ETF symbol query',()=>{
 const url=query=>new URL('https://example.invalid/api/tdcc?'+query);
 for(const id of ['2330','0050','00679B'])assert.equal(tdccSymbolFromUrl(url('symbol='+id)),id);
 for(const query of ['id=2330','symbol=0050&symbol=2330','symbol=0050&refresh=1','symbol=../0050','symbol=00%2F50','symbol=0050%0A','symbol=%30%30%35%30']){
  assert.equal(tdccSymbolFromUrl(url(query)),null,query);
 }
});

async function compileHoldings(){
 const {build}=await import('esbuild');
 const {createRequire}=await import('node:module');
 const require=createRequire(import.meta.url);
 const compiled=await build({
  stdin:{contents:`
   import {createElement} from 'react';
   import {renderToStaticMarkup} from 'react-dom/server';
   import {TdccHoldingsPanel,TdccCandlePlot} from './components/stock/tdcc-holdings-panel';
   export const plot = props => renderToStaticMarkup(createElement(TdccCandlePlot,props));
   export const render = props => renderToStaticMarkup(createElement(TdccHoldingsPanel,props));
  `,resolveDir:process.cwd(),loader:'js'},
  bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',
  external:['react','react/*','react-dom','react-dom/*'],loader:{'.css':'empty'},
 });
 const mod={exports:{}};
 new Function('module','exports','require',compiled.outputFiles[0].text)(mod,mod.exports,require);
 return mod.exports;
}
const {render,plot}=await compileHoldings();

test('one published week shows both groups, the close, and no invented prior-week change',()=>{
 const props={history:[first],bars:[{date:first.date,close:44.2}],selection:{gt:1000,lte:400},onSelect:()=>{}};
 const html=render(props);
 assert.match(html,/大戶 36\.00%/);
 assert.match(html,/散戶 36\.90%/);
 assert.match(html,/股價 44\.20/);
 assert.match(html,/每週累積中/);
 assert.match(html,/<td class="">—<\/td>/);
 assert.equal((html.match(/<circle/g)??[]).length,3);
 const unavailable=render({...props,history:null});
 assert.match(unavailable,/集保週資料累積中/);
 assert.doesNotMatch(unavailable,/\bNaN\b|<table/);
});

test('candle subplot switches all four published gt thresholds without changing the retail setting or time axis',()=>{
 const props={rows:parseTdccHistory(doc,symbol),width:350,left:10,right:330,x:i=>10+i*100,selected:1,onSelect:()=>{}};
 const initial=plot(props);
 assert.match(initial,/aria-pressed="true">1000張/);
 assert.match(initial,/大戶 &gt;1000 張 37\.00%/);
 const paths=new Set();
 for(const [gt,value] of [[400,'55.00'],[600,'49.00'],[800,'41.00'],[1000,'37.00']]){
  const html=plot({...props,selection:{gt,lte:50}});
  assert.equal((html.match(/<button/g)??[]).length,4);
  assert.equal((html.match(/aria-pressed="true"/g)??[]).length,1);
  assert.ok(html.includes('aria-pressed="true">'+gt+'張'));
  assert.ok(html.includes('大戶 &gt;'+gt+' 張 '+value+'%'));
  assert.match(html,/散戶 ≤50 張 14\.00%/);
  const path=html.match(/<g class="tdcc-up"><path d="([^"]+)"/)?.[1];
  assert.match(path,/M10[, ].*L110[, ]/);
  paths.add(path);
 }
 assert.equal(paths.size,4);
});
