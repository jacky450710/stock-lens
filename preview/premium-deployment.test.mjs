import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('Premium destination is isolated and has its own logical data binding',()=>{
 const manifest=JSON.parse(read('.openai/hosting.json'));
 assert.ok(manifest.project_id);
 assert.ok(!['appgprj_6ac4c4cf8bf88191beb5fb66d10c8dbe','appgprj_6ac4ce098c108191b1f50556d00c17e7'].includes(manifest.project_id));
 assert.equal(manifest.d1,'DB');
 assert.ok(!manifest.capabilities?.includes('mcp'));
});
test('production entry preserves market workspace, live feeds and all five real tabs without fixture imports',()=>{
 const home=read('components/stock/stock-home.tsx');
 for(const component of ['MarketHub','StockSearch','LivePrice','StockDetailTabs','PremiumHero','PremiumSevenSteps','PremiumInstitutionalChart','RevenueChart','MidnightPeerPe','MidnightF1','DecisionOverview','StockEtfEvidence','SevenSteps','TradePlanPanel','StockNewsPanel','CandleChart','DeductionPanel'])assert.ok(home.includes('<'+component),component);
 assert.doesNotMatch(home,/fixture|PremiumStockPreview/);
 for(const id of ['overview','chips','technical','decision','fundamentals'])assert.ok(home.includes('stock-panel-'+id));
 assert.ok(home.includes('onQuote={setLiveQuote}'));
 assert.ok(home.includes('onClick={()=>changeMode(tf,priceMode)}'));
});
test('Premium Hero uses the same resolved validated quote and real watch control',()=>{
 const hero=read('preview/premium-hero.tsx');
 assert.ok(hero.includes('resolvedQuoteData?.validation?.valid'));
 assert.ok(hero.includes('validation?.publicationFailed'));
 assert.ok(hero.includes('data.daily'));
 assert.doesNotMatch(hero,/fixture|124\.63|toFixed\(1\)/);
 assert.ok(read('components/stock/market-hub.tsx').includes('data-stock-watch-button onClick={toggle}'));
});
test('race artwork has two far and two near wheels, price positions remain engine based',()=>{
 const car=read('preview/premium-race-car.tsx'),course=read('preview/midnight-f1.tsx');
 assert.ok(car.includes('[92,261]')&&car.includes('[76,247]'));
 assert.ok(car.includes('data-wheel="far"')&&car.includes('data-wheel="near"'));
 assert.ok(course.includes('x(p.position)')&&course.includes('data-x={x(view.marker)}'));
 assert.doesNotMatch(course,/🏎|🚗/);
});
test('Premium nodes and valuation labels disclose real data and peer distribution',()=>{
 const steps=read('preview/premium-seven-steps.tsx'),pe=read('preview/midnight-pe.tsx');
 assert.ok(steps.includes('preview=false'));
 assert.ok(pe.includes('view.median')&&pe.includes('view.sampleCount')&&pe.includes('view.peerDate'));
 assert.ok(pe.includes('不代表保證合理估值'));
});
