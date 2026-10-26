import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {build} from 'esbuild';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const db=runtime(),{stockChartView}=await loadRuntime('lib/stock-chart-state.ts'),{chartView}=await loadRuntime('lib/chart-view.ts'),{priceIntegrity}=await loadRuntime('lib/data-integrity.ts'),{parseOfficialPriceMonth}=await loadRuntime('lib/official-price-history.ts'),{normalizeOtcMarket}=await loadRuntime('lib/otc-market-adapter.ts');
const monthly=id=>parseOfficialPriceMonth(JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/twse-stock-'+id+'-202610.json.gz'))),'2026-10','上市');
const longRaw=JSON.parse(readFileSync('tests/fixtures/phase3/2330.json')).bars.map(r=>priceIntegrity({...r,previousClose:null,previousTradeDate:null,change:null,changePercent:null}));
const otc=normalizeOtcMarket(JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json')).rows).rows;
const data=id=>({id,market:id==='6173'?'上櫃':'上市',bars:id==='6173'?otc.filter(r=>r.symbol===id):monthly(id)});
const art=process.env.STOCK_LENS_TEST_ARTIFACT_DIR||'/workspace/work/market-integration-evidence';mkdirSync(art,{recursive:true});
const file=resolve('work/market-chart-render.mjs');mkdirSync('work',{recursive:true});await build({stdin:{resolveDir:process.cwd(),contents:"export {CandleChart} from './components/stock/candle-chart';",loader:'tsx'},bundle:true,format:'esm',jsx:'automatic',platform:'node',outfile:file,external:['react','react-dom']});const {CandleChart}=await import(pathToFileURL(file));

test('retained official 2330/1303 monthly OHLCV and one-day OTC 6173: all periods have one basis/date and adequate-period indicators only',()=>{
 for(const id of ['2330','1303','6173'])for(const tf of ['day','week','month']){
  const source=data(id),v=stockChartView(source,null,tf,'raw');assert(v);assert.equal(v.analysis.priceMode,'raw');assert.equal(v.analysis.timeframe,tf);assert.equal(v.analysis.priceDate,source.bars.at(-1).date);assert.equal(v.analysis.indicatorInputDate,v.bars.at(-1).date);assert.equal(v.bars.reduce((n,b)=>n+b.volume,0),source.bars.reduce((n,b)=>n+b.volume,0));
  for(const [n,key] of [[5,'m5'],[10,'m10'],[20,'m20'],[60,'m60']]){assert.equal(v.analysis[key].length,v.bars.length);const expected=v.bars.length<n?null:v.bars.slice(-n).reduce((n,b)=>n+b.close,0)/n;assert.equal(v.analysis[key].at(-1),expected);}
  assert.equal(v.analysis.indicatorAvailability.kd,v.bars.length>=9);assert.equal(v.analysis.indicatorAvailability.macd,v.bars.length>=34);if(v.bars.length<9)assert.equal(v.analysis.kd.at(-1),null);if(v.bars.length<34)assert.equal(v.analysis.hist.at(-1),null);
  assert.equal(stockChartView(source,null,tf,'adjusted'),null,'no official adjustment proof in these raw fixtures');
 }
});
test('valid retained 267-session raw history calculates MA60/KD/MACD without inventing newer sessions',()=>{
 const v=stockChartView({id:'2330',market:'上市',bars:longRaw},null,'day','raw');assert.equal(v.bars.length,267);assert.equal(v.priceBasis.through,'2026-09-11');assert(Number.isFinite(v.analysis.m60.at(-1)));assert(Number.isFinite(v.analysis.kd.at(-1).k));assert(Number.isFinite(v.analysis.hist.at(-1)));
});
test('stale raw reply cannot replace a newer validated price window and invalid adjusted reply cannot hide a valid independent candidate (synthetic basis contract)',()=>{
 const source=data('2330'),fresh=stockChartView(source,{raw:longRaw},'day','raw');assert.equal(fresh.bars.at(-1).date,source.bars.at(-1).date);
 const raw=longRaw.slice(0,20),adjusted=raw.map((b,i)=>({...b,open:b.open*(i<19?.9:1),high:b.high*(i<19?.9:1),low:b.low*(i<19?.9:1),close:b.close*(i<19?.9:1),adjustmentFactor:i<19?.9:1,corporateActionRevision:'synthetic-basis-only',source:'synthetic factor contract'}));
 const s={id:'2330',market:'上市',bars:raw,adjustedBars:adjusted,adjustmentVersion:'synthetic-basis-only'},broken=adjusted.map((b,i)=>i?b:{...b,volume:1});
 for(const tf of ['day','week','month']){const a=stockChartView(s,{adjusted:broken,adjustmentVersion:'invalid-reply'},tf,'adjusted');assert(a);assert.equal(a.adjustmentVersion,'synthetic-basis-only');assert.equal(a.analysis.priceMode,'adjusted');assert.equal(a.bars.reduce((n,b)=>n+b.volume,0),raw.reduce((n,b)=>n+b.volume,0));const again=stockChartView(s,null,tf,'raw');assert.equal(again.analysis.priceMode,'raw');assert.equal(again.bars.at(-1).close,raw.at(-1).close);}
 assert.equal(stockChartView({...s,adjustedBars:null},null,'day','adjusted'),null);
});
test('bounded raw range accepts only a fully paired overlap of a longer adjusted store (synthetic factors, not official adjustment evidence)',async()=>{
 const {adjustedWindow}=await loadRuntime('lib/adjusted-window.ts'),adjusted=longRaw.map((b,i)=>({...b,open:b.open*(i<longRaw.length-1?.9:1),high:b.high*(i<longRaw.length-1?.9:1),low:b.low*(i<longRaw.length-1?.9:1),close:b.close*(i<longRaw.length-1?.9:1),adjustmentFactor:i<longRaw.length-1?.9:1,corporateActionRevision:'synthetic-bounded-range',source:'synthetic basis contract'})),raw=longRaw.slice(-17);
 const w=adjustedWindow(raw,{adjusted},'2330','上市');assert(w);assert.equal(w.adjusted.length,17);assert.equal(w.trimmedOutsideRawCount,250);assert.equal(w.from,raw[0].date);assert.equal(w.through,raw.at(-1).date);assert.equal(adjustedWindow(raw,{adjusted:adjusted.filter(r=>r.date!==raw[2].date)},'2330','上市'),null);
});
test('a longer same-date stale history cannot overwrite a corrected current source (synthetic response race)',()=>{const old=monthly('2330'),fresh=old.slice(-5).map(b=>({...b}));fresh[fresh.length-1]={...fresh.at(-1),close:fresh.at(-1).close+.5,high:Math.max(fresh.at(-1).high,fresh.at(-1).close+.5)};const v=stockChartView({id:'2330',market:'上市',bars:fresh},{raw:old},'day','raw');assert.equal(v.bars.at(-1).close,fresh.at(-1).close);assert.equal(v.bars.length,fresh.length);});
test('same-date correction invalidates daily/weekly/monthly price and indicator cache (synthetic revision fault)',()=>{
 const bars=monthly('2330');for(const tf of ['day','week','month']){
  const before=chartView(bars,'2330',tf,'raw'),old=before.analysis.m5.at(-1),oldClose=before.bars.at(-1).close;bars[bars.length-1]={...bars.at(-1),close:bars.at(-1).close+.5,high:Math.max(bars.at(-1).high,bars.at(-1).close+.5)};const after=chartView(bars,'2330',tf,'raw');assert.notStrictEqual(after,before);assert.equal(after.bars.at(-1).close,oldClose+.5);if(old!==null)assert.notEqual(after.analysis.m5.at(-1),old);
 }
});
test('authorized raw provisional bar remains usable; adjusted mode never appends the unadjusted live bar (synthetic live contract)',()=>{
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10),prior=new Date(Date.parse(today+'T00:00:00Z')-3*86400000).toISOString().slice(0,10),base={date:prior,open:100,high:102,low:98,close:100,volume:1000},quote={id:'2330',market:'上市',tradeDate:today,time:today+'T10:30:00+08:00',price:101,open:100,high:102,low:99,volume:2000,previous:100,previousTradeDate:prior};
 const now=new Date();if(Date.parse(quote.time)>now.getTime())quote.time=today+'T00:00:00+08:00';
 const live={date:today,open:100,high:102,low:99,close:101,volume:2000,provisional:true},s={id:'2330',market:'上市',bars:[base,live],quote};assert.equal(stockChartView(s,null,'day','raw').bars.at(-1).provisional,true);assert.equal(stockChartView(s,null,'day','adjusted'),null);
});
test('real-data SSR at mobile and desktop viewport sizes renders candles/volume/MA without invalid coordinates; this is not browser/Safari acceptance',()=>{
 for(const width of [390,1024])for(const id of ['2330','1303','6173'])for(const tf of ['day','week','month']){
  const source=data(id),view=stockChartView(source,null,tf,'raw'),html=renderToStaticMarkup(React.createElement(CandleChart,{data:{...source,...view},count:60,hoverIndex:null,onHover:()=>{},initialWidth:width}));assert(html.includes('data-viewport-count'));assert(!/NaN|Infinity|undefined/.test(html));assert(html.includes('candle-gesture-surface'));assert(html.includes('aria-label="放大 K 線"'));assert(html.includes('viewBox="0 0 '+width+' '+(width<=600?360:260)+'"'));
  if(tf==='day')writeFileSync(resolve(art,id+'-'+width+'-raw.html'),html);
 }
});
test('all displayed MA lines stay inside the raw daily price pane, preserving gaps and pointer surface',()=>{
 const source={id:'2330',market:'上市',bars:longRaw},view=stockChartView(source,null,'day','raw');for(const width of [390,1024]){
  const html=renderToStaticMarkup(React.createElement(CandleChart,{data:{...source,...view},count:20,hoverIndex:null,onHover:()=>{},initialWidth:width}));let points=0;for(const match of html.matchAll(/data-ma="[^"]+" d="([^"]*)"/g))for(const p of match[1].matchAll(/[ML]([\d.e+-]+),([\d.e+-]+)/g)){points++;assert(Number(p[2])>=20&&Number(p[2])<=(width<=600?278:178));}assert(points>0);assert(html.includes('日 K 缺口'));
 }
});
test.after(()=>db.close());
