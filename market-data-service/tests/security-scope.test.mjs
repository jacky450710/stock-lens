import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,date,fields} from './fixture.mjs';
import {load,sqliteD1} from './helpers.mjs';
const {securityScope}=await load('security-scope'),twse=await load('twse'),jobs=await load('jobs');

test('legal code families are identified without pretending they passed the numeric canonical gate',()=>{
  for(const [symbol,name,expected] of [['2330','台積電','ordinary-equity'],['0050','元大台灣50','fund-code-family'],['00981A','主動統一台股增長','fund-code-family'],['01001T','土銀富邦R1','reit-code-family'],['02001L','富邦蘋果正二N','etn-code-family'],['2887Z1','台新新光己特','preferred-name-and-code'],['UNKNOWN','未知','unverified-security-type']])assert.equal(securityScope(symbol,name),expected);
  const rows=fixture(2).tables[0].data;rows[1][0]='00981A';rows[1][1]='主動統一台股增長';
  const result=twse.validateRows(fields,rows,date,true);
  assert.equal(result.rows.length,1);assert.equal(result.filtered,1);
  assert.deepEqual(result.filteredSecurities,[{symbol:'00981A',securityType:'fund-code-family',reason:'CANONICAL_SYMBOL_UNSUPPORTED'}]);
});
test('OHLC missing with real turnover remains unavailable, never called zero trading or fabricated',()=>{
  const rows=fixture(1).tables[0].data;rows[0][2]='288';rows[0][3]='7316';
  for(const i of [4,5,6,7])rows[0][i]='--';
  const result=twse.validateRows(fields,rows,date,true);
  assert.equal(result.rows.length,0);assert.equal(result.excluded,1);
  assert.equal(result.exclusions[0].reason,'OFFICIAL_OHLC_UNAVAILABLE');
});
test('bounded publication persists every unsupported security and missing OHLC reason across checkpoints',async()=>{
  const {env,sqlite}=sqliteD1(),data=fixture(14);
  data.tables[0].data[2][0]='00981A';data.tables[0].data[2][1]='主動統一台股增長';
  data.tables[0].data[12][0]='2887Z1';data.tables[0].data[12][1]='台新新光己特';
  for(const i of [4,5,6,7])data.tables[0].data[13][i]='--';
  try {
    const job=await jobs.createJob(env,{tradeDate:date,idempotencyKey:crypto.randomUUID(),fixture:data},true);
    for(let i=0;i<12;i++){const j=await jobs.getJob(env.MARKET_DB,job.id);if(j.stage==='complete')break;await jobs.stepJob(env,job.id,10);}
    assert.equal((await jobs.getJob(env.MARKET_DB,job.id)).stage,'complete');
    const version=sqlite.prepare('SELECT * FROM quote_versions').get(),metadata=JSON.parse(version.metadata);
    assert.equal(version.record_count,11);assert.equal(metadata.filteredSecurities.length,2);assert.equal(metadata.exclusions.length,1);
    assert.equal(metadata.sourceRecordCount,14);assert.equal(metadata.completeness,'partial');
    assert.deepEqual(metadata.filteredSecurities.map(r=>r.symbol),['00981A','2887Z1']);
  }finally{sqlite.close();}
});
