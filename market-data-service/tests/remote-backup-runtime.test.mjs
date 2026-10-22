import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {safeFailure,requireProcessSuccess,parseReadonlyQuery,wranglerInvocation,restoreExport,assertBackupReceipt} from '../scripts/remote-backup-runtime.mjs';

test('child failures retain stage/exit/spawn classification and never return raw credentials or signed URLs',()=>{
 const result={status:7,stderr:'Authentication error Bearer synthetic-secret https://private.invalid/?signature=synthetic-secret',stdout:''};
 const diagnostic=safeFailure(result,'schema-before');
 assert.equal(diagnostic.exitCode,7);assert.equal(diagnostic.stage,'schema-before');assert.equal(diagnostic.errorClass,'AUTHORIZATION_FAILED');
 assert.ok(!JSON.stringify(diagnostic).includes('synthetic-secret'));assert.ok(!JSON.stringify(diagnostic).includes('private.invalid'));
 assert.throws(()=>requireProcessSuccess(result,'schema-before'),e=>e.diagnostic.exitCode===7);
 assert.equal(safeFailure({status:null,error:{code:'ENOENT'}},'runtime-version').errorClass,'EXECUTABLE_NOT_FOUND');
 assert.equal(safeFailure({status:1,stderr:'npm error code ENOTCACHED'},'runtime-version').errorClass,'PINNED_WRANGLER_NOT_CACHED');
 assert.equal(safeFailure({status:1,stderr:'CONNECT tunnel failed, response 403'},'export').errorClass,'PROXY_CONNECT_DENIED');
});
test('Windows argv preserves spaces and SQL as separate arguments without .cmd or shell quoting',()=>{
 const sql="SELECT name FROM sqlite_schema WHERE name NOT GLOB '_cf_*'";
 const args=wranglerInvocation('C:\\Program Files\\tooling\\node_modules\\wrangler\\bin\\wrangler.js',['d1','execute','MARKET_DB','--command',sql]);
 assert.equal(args[0],'C:\\Program Files\\tooling\\node_modules\\wrangler\\bin\\wrangler.js');
 assert.ok(!args.includes('exec'));assert.ok(!args.some(a=>a.endsWith('.cmd')));assert.equal(args.at(-1),sql);
});
test('successful empty D1 query supports object/array envelopes but refuses missing success or reported writes',()=>{
 const result={success:true,results:[],meta:{rows_written:0,changed_db:false,size_after:12288}};
 assert.equal(parseReadonlyQuery(JSON.stringify(result))[0].results.length,0);
 assert.equal(parseReadonlyQuery(JSON.stringify([result]))[0].results.length,0);
 for(const bad of [[],{success:false,results:[]},{results:[]},{...result,meta:{rows_written:1}}])assert.throws(()=>parseReadonlyQuery(JSON.stringify(bad)));
});
function isolated(callback){const dir=mkdtempSync(join(tmpdir(),'market-empty-'));try{return callback(dir);}finally{rmSync(dir,{recursive:true,force:true});}}
test('zero-byte SQL fixture restores an empty logical database with zero fabricated SQL bytes',()=>isolated(dir=>{
 const result=restoreExport(Buffer.alloc(0),[],join(dir,'restore.sqlite'));
 assert.deepEqual(result.counts,{});assert.equal(result.emptyUserSchema,true);assert.equal(result.backupSql.length,0);
 assert.equal(createHash('sha256').update(result.backupSql).digest('hex'),'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
}));
test('internal-metadata-only SQL fixture preserves its bytes without inventing user tables',()=>isolated(dir=>{
 const sql=Buffer.from('CREATE TABLE _cf_KV(key TEXT,value TEXT); INSERT INTO _cf_KV VALUES(\'x\',\'metadata\');');
 const result=restoreExport(sql,[],join(dir,'restore.sqlite'));
 assert.equal(result.emptyUserSchema,true);assert.deepEqual(result.counts,{});assert.equal(result.backupSql,sql);
}));
test('empty schema cannot conceal exported user tables, and empty SQL cannot restore required user schema',()=>isolated(dir=>{
 assert.throws(()=>restoreExport(Buffer.from('CREATE TABLE members(id TEXT);'),[],join(dir,'unexpected.sqlite')),/RESTORED_SCHEMA_MISMATCH/);
 assert.throws(()=>restoreExport(Buffer.alloc(0),[{type:'table',name:'quotes',tbl_name:'quotes',sql:'CREATE TABLE quotes(id TEXT)'}],join(dir,'missing.sqlite')),/BACKUP_SCHEMA_MISSING/);
}));
test('missing exported indexes are added to the backup SQL and verified on a second isolated restore',()=>isolated(dir=>{
 const schema=[{type:'index',name:'quote_symbol',tbl_name:'quotes',sql:'CREATE INDEX quote_symbol ON quotes(symbol)'},{type:'table',name:'quotes',tbl_name:'quotes',sql:'CREATE TABLE quotes(symbol TEXT)'}];
 const result=restoreExport(Buffer.from("CREATE TABLE quotes(symbol TEXT);INSERT INTO quotes VALUES('2330');"),schema,join(dir,'first.sqlite'));
 assert.equal(result.counts.quotes,1);assert.match(result.backupSql.toString(),/CREATE INDEX quote_symbol/);
 const second=restoreExport(result.backupSql,schema,join(dir,'second.sqlite'));assert.equal(second.counts.quotes,1);
}));
test('migration backup gate rejects old receipts, failed export/DPAPI/schema checks and mismatched ciphertext',()=>{
 const blob=Buffer.from('synthetic ciphertext'),policy={account:'test-account',databaseId:'test-db'},now=Date.now();
 const receipt={protocol:'stock-lens-test-backup-v2',exportVerified:true,schemaUnchanged:true,dpapiReadback:true,account:policy.account,databaseId:policy.databaseId,localRestore:'pass',createdAt:new Date(now).toISOString(),file:'before-123.dpapi',encryptedSha256:createHash('sha256').update(blob).digest('hex')};
 assert.equal(assertBackupReceipt(receipt,policy,blob,{now}),receipt);
 for(const change of [{protocol:'old'},{exportVerified:false},{schemaUnchanged:false},{dpapiReadback:false},{databaseId:'production'},{encryptedSha256:'0'.repeat(64)},{createdAt:'invalid'},{createdAt:new Date(now-1800001).toISOString()}])assert.throws(()=>assertBackupReceipt({...receipt,...change},policy,blob,{now}),/FRESH_VERIFIED_TEST_BACKUP_REQUIRED/);
});
