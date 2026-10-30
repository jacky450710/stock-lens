import test from 'node:test';import assert from 'node:assert/strict';import {build,transformSync} from 'esbuild';
import {readFileSync,existsSync} from 'node:fs';import {resolve} from 'node:path';import {gunzipSync} from 'node:zlib';
import {readonlyReaderHarness} from './readonly-reader-harness.mjs';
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
 const h=await readonlyReaderHarness();h.vars.SOURCE_UPDATER_ENABLED='0';delete h.vars.SOURCE_UPDATER_RECOVERY_PROOF;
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
test('readonly hotfix and Locked v33 share market/period contracts; Source chart stays on v61',{skip:!counterpart},()=>{
 for(const f of ['lib/official-change-reference.ts','lib/data-integrity.ts','lib/live-market.ts','lib/institutional-periods.ts','lib/institutional-net-ratio.ts','lib/institutional-history-client.ts','lib/market-reader-protocol.ts'])assert.equal(transformSync(readFileSync(f,'utf8'),{loader:'ts'}).code,transformSync(readFileSync(resolve(counterpart,f),'utf8'),{loader:'ts'}).code,f);
 const source=JSON.parse(readFileSync('.openai/hosting.json')),locked=JSON.parse(readFileSync(resolve(counterpart,'.openai/hosting.json')));assert.equal(source.d1,'DB');assert.equal(locked.d1,null);assert.notEqual(source.project_id,locked.project_id);
});
