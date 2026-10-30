import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import ts from 'typescript';
import {readonlyReaderHarness} from './readonly-reader-harness.mjs';
const base='b48b9386bd27cf593d4e4fee3a0a495f71083cdd';
const original=p=>execFileSync('git',['show',base+':'+p],{encoding:'utf8'});
const excluded=['native-owner-persistence-client','native-publication','native-published-reader','source-update-context','source-update-cycle','source-update-health','source-update-host','source-update-monitor','premium-data-update','premium-batch-writer','native-market-refresh-client','official-calendar','source-reader-runtime'].map(n=>'lib/'+n+'.ts');
test('all13 persistence/control modules, Worker/build/auth/Reader entry and charts remain exact v61 blobs',()=>{
 for(const p of [...excluded,'worker/index.ts','.openai/hosting.json','package.json','package-lock.json','build/sites-vite-plugin.ts','lib/market-reader-source.ts','lib/site-mode.ts','lib/adjusted-window.ts','lib/stock-chart-state.ts','lib/chart-view.ts','components/stock/candle-chart.tsx','components/stock/stock-home.tsx']){const present=spawnSync('git',['cat-file','-e',base+':'+p]).status===0;assert.equal(existsSync(p),present,p);if(present)assert.equal(readFileSync(p,'utf8'),original(p),p);}
});
test('all tracked SQL/schema/config unchanged; no new migration scripts introduced',()=>{
 const changed=execFileSync('git',['diff','--name-only',base],{encoding:'utf8'}).trim().split('\n');
 assert.deepEqual(changed.filter(p=>/\.sql$|(^|\/)(drizzle[^/]*|migrations|supabase|db)\/|(^|\/)(wrangler|drizzle)\.config\.|\.openai\/|(^|\/)\.env/.test(p)),[]);
});
test('institutional store Writer function bodies are unchanged; only existing read/merge contract repaired',()=>{
 const file='lib/institutional-history-store.ts';
 function funcs(s){const a=ts.createSourceFile(file,s,ts.ScriptTarget.Latest,true);return new Map(a.statements.filter(ts.isFunctionDeclaration).map(n=>[n.name?.text,n.getText(a)]));}
 const old=funcs(original(file)),now=funcs(readFileSync(file,'utf8'));
 for(const [name,body]of old)if(!['mergeInstitutionalDays','readInstitutionalHistory'].includes(name))assert.equal(now.get(name),body,name);
});
test('actual Source Reader DB facade rejects writes and background calls even on a live read-only module',async()=>{
 const h=await readonlyReaderHarness();try{
 const before=h.sqlite.prepare('SELECT total_changes() n').get().n,db=h.m.scopedEnv.DB;
 for(const sql of ['INSERT INTO data_snapshots VALUES (?)','UPDATE institutional_daily_history SET total_institutional=0','DELETE FROM data_snapshots','CREATE TABLE forbidden(x)','SELECT * FROM email_accounts'])assert.throws(()=>db.prepare(sql),/SOURCE_READER_CAPABILITY_DENIED/);
 assert.throws(()=>db.batch([]),/SOURCE_READER_CAPABILITY_DENIED/);
 assert.equal(h.vars.SOURCE_UPDATER_ENABLED,'0');assert.equal(h.vars.SOURCE_UPDATER_RECOVERY_PROOF,undefined);
 assert.equal(h.sqlite.prepare('SELECT total_changes() n').get().n,before);
 }finally{h.sqlite.close();}
});
