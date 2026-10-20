import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {DatabaseSync} from 'node:sqlite';
async function load(path){const r=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'mock',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'runtime',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const env=globalThis.__repairsEnv;export function waitUntil(){throw Error("UNEXPECTED_BACKGROUND_WORK")}',loader:'js'}));}}]});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID())}
const date='2026-10-16',quote=(symbol,extra={})=>({symbol,name:'Synthetic '+symbol,market:'上市',date,tradeDate:date,open:100,high:102,low:99,close:101,volume:1000,turnoverValue:101000,previousClose:100,previousTradeDate:'2026-10-15',change:1,changePercent:1,source:'TWSE synthetic fixture',...extra});
test('ordinary equity scope excludes instruments, deduplicates identical records, rejects conflicts and mixed dates/markets',async()=>{
 const {derivedMarketInput:f}=await load('lib/derived-market-input.ts'),one=quote('2330'),input={tradeDate:date,rows:[one,{...one},quote('123456'),quote('0050'),quote('12345')]};const r=f(input,'TWSE');assert.equal(r.rows.length,1);assert.equal(r.evidence.duplicateCount,1);assert.equal(r.evidence.excludedOutOfScope,3);
 assert.throws(()=>f({...input,rows:[one,{...one,close:102}]},'TWSE'),/DUPLICATE_PRICE_CONFLICT/);
 assert.throws(()=>f({...input,rows:[{...one,tradeDate:'2026-10-15'}]},'TWSE'),/DATE_MISMATCH/);
 assert.throws(()=>f({...input,rows:[{...one,market:'上櫃'}]},'TWSE'),/MARKET_MISMATCH/);
});
test('real summary function: synthetic 7424-input reproduction produces only 4 unique ordinary equities; limits unchanged',async()=>{
 const key='official-price-day:TWSE:'+date,rows=[...['2330','2454','2317','2327'].map(s=>quote(s)),...Array.from({length:7420},(_,i)=>quote(String(100000+i)))];
 const {refreshMarketFlowFromSnapshots:f}=await load('app/api/market-flow/route.ts');
 const r=await f('summary',{publish:false,snapshotReader:async k=>k===key?{data:{tradeDate:date,source:'synthetic control',rows}}:null,keysReader:async prefix=>prefix==='official-price-day:'?[key]:[]});
 assert.equal(r.data.count,4);assert.equal(r.data.inputEvidence[0].inputCount,7424);assert.equal(r.data.inputEvidence[0].excludedOutOfScope,7420);assert.equal(r.data.completeness,'partial');assert.equal(r.data.marketCoverage.TPEx,null);assert(JSON.stringify(r.data).length<1_500_000);
 const {WRITER_CONFIG}=await load('lib/premium-batch-writer.ts');assert.equal(WRITER_CONFIG.maxRows,3000);assert.equal(WRITER_CONFIG.maxCandidateBytes,1_500_000);
});
test('inventory uses isolated SQLite metadata, not large snapshot contents; hashes are explicitly metadata-only',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE data_snapshots(key TEXT,payload TEXT,data_date TEXT,updated_at INTEGER);CREATE TABLE data_snapshot_chunks(key TEXT,chunk_index INTEGER,payload TEXT);CREATE TABLE market_snapshot_jobs(id TEXT,payload TEXT);CREATE TABLE trusted_market_snapshot_records(id TEXT)');
 sql.prepare('INSERT INTO data_snapshots VALUES(?,?,?,?)').run('official-price-day:TWSE:'+date,JSON.stringify({rows:[],padding:'x'.repeat(4_000_000)}),date,123);
 const statements=[];globalThis.__repairsEnv={STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',PREMIUM_READONLY_INSPECT_ENABLED:'1',DB:{prepare(q){statements.push(q);assert(q.startsWith('SELECT'));assert(!q.startsWith('SELECT payload'));const s=sql.prepare(q);let values=[];return {bind(...v){values=v;return this},async first(){return s.get(...values)||null}}}}};
 const {readonlyMarketInspection:f}=await load('lib/market-readonly-inspection.ts');
 const r=await f(new Request('https://source.invalid/internal/data-update?operation=inspect-readonly&dataset=inventory')),body=await r.text(),v=JSON.parse(body);assert.equal(r.status,200,body);assert.equal(v.tables.length,4);assert.equal(v.snapshots[0].storedBytes>4_000_000,true);assert.equal(v.snapshots[0].recordCount,null);assert.equal(v.snapshots[0].hashScope,'metadata-not-snapshot-content');assert.equal(v.snapshots[0].validation,'unverified');assert(body.length<4000);assert.equal(statements.length,6);assert.equal(v.persisted,false);sql.close();
});
const priceCsv='資料日期,代號,名稱,收盤,漲跌,開盤,最高,最低,成交股數,成交金額\n115/10/16,6488,Synthetic,101,1,100,102,99,100000,10100000';
test('official CSV fallback is date-preserving, bounded, rejects wrong date, HTML and non-CSV content',async()=>{
 globalThis.__repairsEnv={};const {publishedTpexPrices, publishedTpexCsv}=await load('lib/tpex-official-published.ts');assert.equal(publishedTpexPrices(priceCsv,date)[0].symbol,'6488');assert.throws(()=>publishedTpexPrices(priceCsv,'2026-10-12'),/DATE_UNAVAILABLE/);
 const old=fetch;let count=0;try{globalThis.fetch=async(url,init)=>{count++;assert.equal(init.redirect,'manual');return new Response('<html>denied</html>',{headers:{'content-type':'text/csv'}})};await assert.rejects(()=>publishedTpexCsv('price'),/HTML/);assert.equal(count,1);globalThis.fetch=async()=>new Response('{}',{headers:{'content-type':'application/json'}});await assert.rejects(()=>publishedTpexCsv('price'),/CONTENT_TYPE/);}finally{globalThis.fetch=old}
});
test('price /errors => one documented CSV GET, no persisted data; 429 never triggers fallback',async()=>{
 const old=fetch;globalThis.__repairsEnv={};const {officialDay}=await load('lib/official-daily.ts');let count=0;
 try{globalThis.fetch=async url=>{count++;return count===1?new Response(null,{status:302,headers:{location:'/errors'}}):new Response(priceCsv,{headers:{'content-type':'text/csv; charset=utf-8'}})};assert.equal((await officialDay('上櫃',date,{persist:false})).length,1);assert.equal(count,2);
 count=0;globalThis.fetch=async()=>{count++;return new Response(null,{status:429})};await assert.rejects(()=>officialDay('上櫃',date,{persist:false}),/HTTP_429/);assert.equal(count,1);
 }finally{globalThis.fetch=old}
});
test('institutional fallback rejects unknown headers/date; normalizes verified 24-column arithmetic fixture',async()=>{
 const {publishedTpexInstitutional:f}=await load('lib/tpex-official-published.ts');assert.throws(()=>f(priceCsv,date),/FIELDS_UNVERIFIED/);
 const fields=['代號','名稱',...['外資及陸資不含外資自營商','外資自營商','外資及陸資','投信','自營商自行買賣','自營商避險','自營商'].flatMap(g=>['買進股數','賣出股數','買賣超股數'].map(k=>g+k)),'三大法人買賣超股數合計'];
 const values=['6488','Synthetic',...Array(22).fill('0')];values[8]='100';values[9]='80';values[10]='20';values[11]='30';values[12]='20';values[13]='10';values[20]='50';values[21]='45';values[22]='5';values[23]='35';
 const csv=['資料日期,'+fields.join(','),'115/10/16,'+values.join(',')].join('\n');const report=f(csv,date);const {normalizeTpexDay}=await load('lib/institutional-tpex-history.ts');const day=normalizeTpexDay(date,report);assert.equal(day.rows.length,1);assert.equal(day.rows[0].total,35);assert(day.source.includes('3itrade_hedge_result.php'));assert.throws(()=>f(csv,'2026-10-14'),/DATE_UNAVAILABLE/);
});
test('institutional /errors uses exactly one CSV download; auth/rate/network/timeout failures never fan out',async()=>{
 globalThis.__repairsEnv={};const {institutionalSource}=await load('lib/institutional-source.ts'),old=fetch;
 try{
  for(const code of [401,403,429,500]){let calls=0;globalThis.fetch=async()=>{calls++;return new Response(null,{status:code})};await assert.rejects(()=>institutionalSource('TPEx','2026-10-14'),new RegExp('HTTP_'+code));assert.equal(calls,1);}
  for(const err of [new TypeError('network failure'),new DOMException('timeout','TimeoutError')]){let calls=0;globalThis.fetch=async()=>{calls++;throw err};await assert.rejects(()=>institutionalSource('TPEx','2026-10-14'));assert.equal(calls,1);}
  let calls=0;globalThis.fetch=async()=>{calls++;return calls===1?new Response(null,{status:302,headers:{location:'/errors'}}):new Response(priceCsv,{headers:{'content-type':'text/csv'}})};
  await assert.rejects(()=>institutionalSource('TPEx','2026-10-14'),/FIELDS_UNVERIFIED/);assert.equal(calls,2);
 }finally{globalThis.fetch=old}
});
test('historical reference lookup stops on latest-file date mismatch rather than downloading it for more dates',async()=>{
 globalThis.__repairsEnv={};const {completeOfficialPrices}=await load('lib/official-daily.ts');let calls=0;
 const result=await completeOfficialPrices([quote('6488',{market:'上櫃',previousClose:null,previousTradeDate:null,change:null,changePercent:null})],'上櫃',async()=>{calls++;throw Error('TPEX_PUBLISHED_DATE_UNAVAILABLE')});
 assert.equal(calls,1);assert.equal(result[0].previousClose,null);assert.equal(result[0].changePercent,null);
});
test('matching market dates never upgrade explicit partial or failed-validation source input to complete',async()=>{
 const {derivedMarketInput}=await load('lib/derived-market-input.ts');assert.throws(()=>derivedMarketInput({tradeDate:date,rows:[quote('2330')],validation:{valid:false}},'TWSE'),/VALIDATION_FAILED/);
 const tw='official-price-day:TWSE:'+date,tp='official-price-day:TPEx:'+date,{refreshMarketFlowFromSnapshots:f}=await load('app/api/market-flow/route.ts');
 const r=await f('summary',{publish:false,keysReader:async p=>p==='official-price-day:'?[tw,tp]:[],snapshotReader:async k=>k===tw?{data:{tradeDate:date,rows:[quote('2330')],completeness:'complete'}}:k===tp?{data:{tradeDate:date,rows:[quote('6488',{market:'上櫃'})],completeness:'partial'}}:null});
 assert.equal(r.data.count,2);assert.equal(r.data.completeness,'partial');
});
