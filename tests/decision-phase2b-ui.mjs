import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {fixture} from './decision-fixture.mjs';
const outfile='/workspace/work/phase2b-ui-bundle.mjs';
await build({entryPoints:['components/stock/decision-overview.tsx'],bundle:true,platform:'node',format:'esm',outfile,external:['react','react/jsx-runtime'],jsx:'automatic'});
const {DecisionOverview}=await import(outfile);
for(const data of [fixture(),{id:'2330'}]){
 const html=renderToStaticMarkup(createElement(DecisionOverview,{data}));
 assert.equal((html.match(/class="panel decision-overview"/g)||[]).length,1);
 for(const text of ['主力語意','多空能量','風險雷達','短中期市場狀態，與綜合評分不同'])assert.ok(html.includes(text));
 assert.ok(!html.includes('NaN'));
 if(!data.bars)assert.ok(html.includes('有效資料待補，暫不判定風險'));
}
console.log(JSON.stringify({count:2,test:'actual React overview render: validated fixture and empty data',productionRuntime:false}));
