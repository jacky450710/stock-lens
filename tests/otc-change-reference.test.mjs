import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {loadRuntime,runtime} from './v2-runtime.mjs';
const db=runtime(),{normalizeOtcMarket,otcCoverage}=await loadRuntime('lib/otc-market-adapter.ts'),{canonicalMarketRecord}=await loadRuntime('lib/canonical-market.ts'),{validateLiveQuote}=await loadRuntime('lib/live-market.ts'),{heatmapTone}=await loadRuntime('lib/heatmap-canvas.ts');
const real=JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json')).rows;
test('captured official 6173/6274/3105 Change survives normalizer and canonical record, distinct from previous trading close',()=>{const p=normalizeOtcMarket(real);assert.equal(otcCoverage(p).verifiedChangeCount,3);for(const r of p.rows){const c=canonicalMarketRecord(r);assert.equal(c.status,'valid');assert.equal(c.previousTradeDate,null);assert.equal(c.referenceTradeDate,'2026-10-22');assert.equal(c.referenceMethod,'official-change');assert(Number.isFinite(c.changePercent));assert.equal(c.turnoverValue,r.turnoverValue);}assert.equal(p.rows[0].previousClose,284.5);assert.equal(p.rows[1].previousClose,1500);assert.equal(p.rows[2].previousClose,512);assert.equal(heatmapTone(p.rows[0].changePercent),'up-3');assert.equal(heatmapTone(p.rows[1].changePercent),'down-5');});
test('synthetic decimal, zero, malformed/special signs and next-day reference do not invent changes',()=>{for(const [change,valid]of [['+0.10',true],['0',true],['X',false],['除息',false],['--',false],['',false],['1e2',false]]){const r=normalizeOtcMarket([{...real[0],Close:'293.50',Change:change,ReferencePrice:'9999'}]).rows[0];assert.equal(!r.changeUnavailable,valid);if(valid)assert.equal(r.previousClose,change==='0'?293.5:293.4);else assert.equal(r.changePercent,null);}const invalid=normalizeOtcMarket([{...real[0],Change:'9999'}]).rows[0];assert.equal(invalid.changePercent,null);});
test('Reader quote retains proof; tampered symbol/date/price or arbitrary verified flag is rejected',()=>{const r=normalizeOtcMarket(real).rows[0],q={...r,id:r.symbol,price:r.close,previous:r.previousClose,time:'2026-10-22T14:30:00+08:00',canonical:true};assert(validateLiveQuote(q));for(const field of ['symbol','tradeDate','close']){const bad={...q,officialChangeEvidence:{...q.officialChangeEvidence,[field]:'wrong'}};assert.throws(()=>validateLiveQuote(bad));}assert.throws(()=>validateLiveQuote({...q,officialChangeEvidence:null,verificationStatus:'verified-official-change'}));});
test('unknown remains gray and synthetic flat is distinct; no-trade never gets a fabricated quote',()=>{assert.equal(heatmapTone(null),'unknown');assert.equal(heatmapTone(0),'flat');const p=normalizeOtcMarket([...real,{...real[0],SecuritiesCompanyCode:'3131',Close:'--',Open:'--',High:'--',Low:'--',TradingShares:'0',TransactionAmount:'0',Change:'0'}]);assert.equal(p.rows.length,3);assert.equal(p.coverage.unpricedNoTradeCount,1);});
test('captured prices survive JSON Reader transport and all heatmap limits without changing turnover or classification',async()=>{
 const {prepareHeatmapUniverse,heatmapSelection}=await loadRuntime('lib/heatmap-universe.ts');
 const publication={...normalizeOtcMarket(real),market:'TPEx',recordCount:real.length,fetchedAt:'2026-10-22T10:00:00Z',rootHash:'a'.repeat(64),source:'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes'};
 const response=JSON.parse(JSON.stringify({stocks:publication.rows.map(row=>({...canonicalMarketRecord(row),officialOnline:{verified:true,rootHash:publication.rootHash,protocol:'sites-official-online-v1'}}))}));
 const universe=prepareHeatmapUniverse(response.stocks);
 assert.equal(universe.length,3);
 for(const limit of [50,100,200,'all']){
  const selected=heatmapSelection(universe,'all','TPEx',limit);
  assert.equal(selected.stocks.length,3);
  assert.equal(selected.turnover,real.reduce((sum,row)=>sum+Number(row.TransactionAmount),0));
  for(const row of selected.stocks){
   const original=publication.rows.find(r=>r.symbol===row.symbol);
   assert.equal(row.changePercent,original.changePercent);
   assert.equal(row.turnoverValue,original.turnoverValue);
   assert.equal(row.referenceMethod,'official-change');
   assert.equal(row.referenceTradeDate,publication.date);
   assert.equal(row.previousTradeDate,null);
   assert.equal(heatmapTone(row.changePercent),heatmapTone(original.changePercent));
   assert(row.primarySector);
  }
 }
});
test.after(()=>db.close());
