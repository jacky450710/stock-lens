import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import {readFileSync,existsSync} from 'node:fs';import {resolve} from 'node:path';import {gunzipSync} from 'node:zlib';
import {persistenceHarness} from './native-persistence-harness.mjs';
const counterpart=process.env.STOCK_LENS_LOCKED_CHECKOUT,oldFetch=globalThis.fetch;
const retained=JSON.parse(readFileSync('tests/fixtures/official/tpex/2026-10-22-selected-quotes.json'));
const payload=n=>JSON.parse(gunzipSync(readFileSync('tests/fixtures/official/'+n+'.json.gz')));
async function actualLocked(vars){
 globalThis.__integrationLocked=vars;
 const entry=resolve(counterpart,'lib/locked-v2-market-reader.ts');
 const out=await build({entryPoints:[entry],bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'isolated-actual-locked-runtime',setup(p){
  p.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'locked-test'}));
  p.onResolve({filter:/^\.\/membership$/},a=>a.importer===entry?{path:'member',namespace:'locked-test'}:undefined);
  p.onLoad({filter:/.*/,namespace:'locked-test'},a=>a.path==='member'?{contents:'export function canReadStock(){throw Error("UNEXPECTED_MEMBER_OPERATION")} export function finishAnalysis(){throw Error("UNEXPECTED_QUOTA_WRITE")}'}:{contents:'export const env=globalThis.__integrationLocked;'});
 }}]});return import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
}
for(const mode of ['official-change','missing-change','source-blocked'])test('actual Source + actual Locked candidate: '+mode,{skip:!counterpart},async()=>{
 assert(existsSync(resolve(counterpart,'lib/locked-v2-market-reader.ts')));
 const h=await persistenceHarness();h.vars.SOURCE_UPDATER_ENABLED='0';delete h.vars.SOURCE_UPDATER_RECOVERY_PROOF;
 const vars={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBERSHIP_BACKEND:'supabase-postgres',LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:h.m.MARKET_READER_ORIGIN+h.m.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:h.vars.MARKET_READER_V2_SECRET,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-private-transport'};Object.defineProperty(vars,'DB',{get(){throw Error('LOCKED_MUST_NOT_ACCESS_LOCAL_DB')}});
 const client=await actualLocked(vars);const rows=mode==='missing-change'?retained.rows.map(r=>r.SecuritiesCompanyCode==='6274'?{...r,Change:'--'}:r):retained.rows;
 globalThis.fetch=async(input,init)=>{const u=new URL(input);
  if(u.origin===h.m.MARKET_READER_ORIGIN){assert.equal(init.headers['X-Market-Reader-Client'],'appgprj_6ad569d4c89c8191a573bd4568f3bcda');assert(!('Cookie' in init.headers));return h.m.marketReaderResponse(new Request(u,init));}
  if(u.hostname==='www.tpex.org.tw'){if(mode!=='source-blocked'&&u.pathname.endsWith('tpex_mainboard_quotes'))return Response.json(rows);return new Response(null,{status:302,headers:{Location:'/errors'}});}
  assert.equal(u.hostname,'www.twse.com.tw');if(u.pathname.endsWith('/T86'))return Response.json(payload('twse-t86-official-20261022'));if(u.pathname.endsWith('/STOCK_DAY'))return Response.json(payload('twse-stock-'+u.searchParams.get('stockNo')+'-202610'));return Response.json(payload(u.searchParams.get('date')==='20261021'?'twse-official-20261021':'twse-online-latest-20261022'));
 };
 try{
  const before=h.sqlite.prepare('SELECT total_changes() n').get().n;
  const map=(await client.readLockedMarket('heatmap')).data;assert.equal(map.marketDates.TWSE,'2026-10-22');assert(map.stocks.some(r=>r.symbol==='2330'));
  if(mode==='source-blocked'){assert(!map.marketDates.TPEx);assert(!map.stocks.some(r=>r.market==='上櫃'));}
  else for(const id of ['6173','6274','3105']){
   const source=(await h.m.marketReaderResponse(new Request(h.m.MARKET_READER_ORIGIN))).status;assert.equal(source,403,'anonymous reader stays rejected');
   const quote=(await client.readLockedMarket('quote',id)).data,summary=(await client.readLockedMarket('summary',id)).data,row=map.stocks.find(r=>r.symbol===id);
   assert.equal(quote.price,row.close);assert.equal(quote.tradeDate,row.tradeDate);assert.equal(quote.changePercent,row.changePercent);assert.equal(summary.quote.changePercent,quote.changePercent);
   if(mode==='missing-change'&&id==='6274'){assert.equal(quote.changePercent,null);assert.equal(row.changeUnavailable,true);assert.equal(quote.previous,null);}else{assert.equal(quote.referenceMethod,'official-change');assert.equal(quote.previousTradeDate,null);}
   assert.equal(summary.analysisChargeable,false);
  }
  const flow=(await client.readLockedMarket('flow-summary')).data;assert.equal(flow.twseInstitutionalDate,'2026-10-22');assert(!flow.rows.some(r=>r.market==='上櫃'&&r.institutionalDate==='2026-10-22'),'quote rows must never fabricate OTC institutional rankings');
  assert.equal(h.sqlite.prepare('SELECT total_changes() n').get().n,before);
 }finally{h.sqlite.close();globalThis.fetch=oldFetch;}
});
test('both candidates share identical market validators/chart logic; platform identities remain distinct',{skip:!counterpart},()=>{
 for(const f of ['lib/adjusted-history-state.ts','lib/official-change-reference.ts','lib/data-integrity.ts','lib/live-market.ts','lib/stock-chart-state.ts','lib/adjusted-window.ts','lib/chart-view.ts','components/stock/candle-chart.tsx'])assert.equal(readFileSync(f,'utf8'),readFileSync(resolve(counterpart,f),'utf8'),f);
 const source=JSON.parse(readFileSync('.openai/hosting.json')),locked=JSON.parse(readFileSync(resolve(counterpart,'.openai/hosting.json')));assert.equal(source.d1,'DB');assert.equal(locked.d1,null);assert.notEqual(source.project_id,locked.project_id);
});

test('personal noncommercial FinMind quote crosses existing HMAC Reader and joins only a labelled heatmap subset',{skip:!counterpart},async()=>{
 const h=await persistenceHarness();h.vars.SOURCE_UPDATER_ENABLED='0';const vars={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBERSHIP_BACKEND:'supabase-postgres',LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:h.m.MARKET_READER_ORIGIN+h.m.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:h.vars.MARKET_READER_V2_SECRET,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-private-transport'};const client=await actualLocked(vars);let vendorCalls=0;
 globalThis.fetch=async(input,init)=>{const u=new URL(input);if(u.origin===h.m.MARKET_READER_ORIGIN)return h.m.marketReaderResponse(new Request(u,init));if(u.hostname==='api.finmindtrade.com'){vendorCalls++;assert.equal(u.searchParams.get('data_id'),'6173');return Response.json({status:200,data:[{stock_id:'6173',date:'2026-10-29',open:100,max:101,min:99,close:100,spread:1,Trading_Volume:10000,Trading_money:1000000},{stock_id:'6173',date:'2026-10-30',open:102,max:103,min:101,close:102,spread:2,Trading_Volume:10000,Trading_money:1020000}]});}if(u.hostname==='www.tpex.org.tw')return new Response(null,{status:302,headers:{Location:'/errors'}});return Response.json(payload(u.searchParams.get('date')==='20261021'?'twse-official-20261021':'twse-online-latest-20261022'));};
 try{const before=h.sqlite.prepare('SELECT total_changes() n').get().n,q=(await client.readLockedMarket('quote','6173')).data;assert.equal(q.price,102);assert.equal(q.quoteType,'vendor-daily');assert.match(q.source,/FinMind/);const prepare=h.vars.DB.prepare;let legacySnapshotReads=0;h.vars.DB.prepare=(sql)=>{if(/SELECT key,data_date,updated_at FROM data_snapshots/.test(sql))legacySnapshotReads++;return prepare(sql);};const map=(await client.readLockedMarket('heatmap')).data,row=map.stocks.find(r=>r.symbol==='6173');assert.equal(legacySnapshotReads,0,'validated replacement skips redundant legacy snapshot reconstruction');assert.equal(row.close,q.price);assert.equal(row.tradeDate,q.tradeDate);assert.equal(map.marketCoverage.TPEx.completeness,'partial');assert.equal(map.marketCoverage.TPEx.count,1);assert.equal(vendorCalls,1);assert.equal(h.sqlite.prepare('SELECT total_changes() n').get().n,before);}finally{h.sqlite.close();globalThis.fetch=oldFetch;}
});

test('estimated OTC rectangles survive actual signed Source→Locked Reader with explicit amounts and zero D1 mutations',{skip:!counterpart},async()=>{
 const h=await persistenceHarness();h.vars.SOURCE_UPDATER_ENABLED='0';const vars={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBERSHIP_BACKEND:'supabase-postgres',LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:h.m.MARKET_READER_ORIGIN+h.m.MARKET_READER_PATH,LOCKED_V2_READER_SECRET:h.vars.MARKET_READER_V2_SECRET,LOCKED_V2_READER_DISPATCH_TOKEN:'synthetic-private-transport'};const client=await actualLocked(vars);
 globalThis.fetch=async(input,init)=>{const u=new URL(input);if(u.origin===h.m.MARKET_READER_ORIGIN)return h.m.marketReaderResponse(new Request(u,init));if(u.hostname==='mis.twse.com.tw'){const ids=u.searchParams.get('ex_ch').split('|').map(s=>s.slice(4,-3));return Response.json({rtcode:'0000',msgArray:[['6173','信昌電',102],['6274','台燿',98],['3105','穩懋',100]].filter(([id])=>ids.includes(id)).map(([c,n,z])=>({c,n,ex:'otc',d:'20261030',t:'13:30:00',z:String(z),o:'100',h:'103',l:'97',v:'100',y:'100'}))});}if(u.hostname==='www.tpex.org.tw')return new Response(null,{status:302,headers:{Location:'/errors'}});if(u.pathname.includes('holidaySchedule'))return Response.json(payload('twse-holidays-2026'));if(u.hostname==='api.finmindtrade.com'||u.hostname==='query1.finance.yahoo.com')throw Error('UNEXPECTED_PER_STOCK_SCAN');return Response.json(payload(u.searchParams.get('date')==='20261021'?'twse-official-20261021':'twse-online-latest-20261022'));};
 try{const before=h.sqlite.prepare('SELECT total_changes() n').get().n,map=(await client.readLockedMarket('heatmap')).data;for(const [id,change]of [['6173',2],['6274',-2],['3105',0]]){const row=map.stocks.find(r=>r.symbol===id);assert(row,id);assert.equal(row.turnoverEstimated,true);assert.equal(row.actualTurnoverValue,null);assert.equal(row.turnoverValue,row.close*100000);assert.equal(row.changePercent,change);assert.equal(row.previousTradeDate,'2026-10-29');assert.equal(row.referenceMethod,'mis-y-with-official-calendar');}assert.equal(map.marketCoverage.TPEx.estimatedCount,3);assert.equal(h.sqlite.prepare('SELECT total_changes() n').get().n,before);}finally{h.sqlite.close();globalThis.fetch=oldFetch;}
});
