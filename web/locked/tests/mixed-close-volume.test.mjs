import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const b=await build({stdin:{contents:"export {resolveStockData} from './lib/stock-resolved';export {stockChartView} from './lib/stock-chart-state';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {resolveStockData,stockChartView}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const id='2330',market='上市',day='2026-11-25';
const bar=(date,close,volume,provider='yahoo-personal',source='Yahoo Finance Chart')=>({date,symbol:id,market,open:close,high:close+10,low:close-10,close,volume,provider,source});
const quote={id,name:'台積電',market,tradeDate:day,time:day+'T13:30:00+08:00',price:2150,open:2150,high:2170,low:2020,volume:84911914,quoteType:'official-daily',canonical:true,provider:'nas-r2',source:'NAS R2 / TWSE'};
const history=Array.from({length:165},(_,i)=>new Date(Date.UTC(2026,10,24)-i*86400000)).filter(x=>[1,2,3,4,5].includes(x.getUTCDay())).reverse().map(d=>bar(d.toISOString().slice(0,10),2230,41000000));
const buildStock=bars=>resolveStockData({id,market,bars,latestOfficialQuote:quote});

test('verified appended close preserves current price and KD, not a mixed-source volume ratio', t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date(day+'T20:30:00+08:00')});
 const stale=buildStock(history),v=stockChartView(stale,{},'day','raw');
 assert.equal(stale.historySourceDate,'2026-11-24');
 assert.equal(stale.daily.close,2150);
 assert.equal(v.analysis.priceDate,day);
 assert.ok(Number.isFinite(v.analysis.kd.at(-1).k));
 assert.equal(v.bars.at(-1).volume,84911914);
 assert.equal(v.bars.at(-1).volumeBasisPending,true);
 assert.equal(v.analysis.vr,null);
 assert.equal(v.analysis.score,null);
 assert.equal(v.analysis.tradePlan.volume,null);
 assert.equal(stockChartView(stale,{},'week','raw').bars.at(-1).volumeBasisPending,true);
 assert.equal(stockChartView(stale,{},'month','raw').bars.at(-1).volumeBasisPending,true);
 const refreshed=buildStock([...history,{...bar(day,2150,83805034),open:2150,high:2170,low:2020}]);
 const clean=stockChartView(refreshed,{},'day','raw');
 assert.equal(refreshed.daily.close,2150);
 assert.deepEqual(clean.analysis.kd.at(-1),v.analysis.kd.at(-1));
 assert.equal(clean.analysis.vr,83805034/41000000);
 assert.equal(clean.analysis.volumeBasisPending,false);
 const same=buildStock(history.map(x=>({...x,provider:quote.provider,source:quote.source})));
 assert.equal(stockChartView(same,{},'day','raw').analysis.vr,84911914/41000000);
});
