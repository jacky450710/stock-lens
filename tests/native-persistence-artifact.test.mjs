import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';
const json=p=>JSON.parse(readFileSync(p,'utf8'));
test('built artifact preserves Source identity/binding and packages hosting only, no migration payload',()=>{
 const source=json('.openai/hosting.json'),built=json('dist/.openai/hosting.json');assert.deepEqual(built,source);assert.equal(built.project_id,'appgprj_6ac7d3e5dd448191a733e606cae4b7b2');assert.equal(built.d1,'DB');assert.equal(built.r2,null);
 assert.deepEqual(readdirSync('dist/.openai').sort(),['hosting.json']);assert.equal(readdirSync('dist',{recursive:true}).filter(n=>/\.sql$|(?:^|\/)drizzle(?:-v2)?\//.test(String(n))).length,0);
});
test('generated Worker has no Cron, queue, extra storage or D1 migration declaration',()=>{
 const w=json('dist/server/wrangler.json');assert.deepEqual(w.triggers,{});assert.deepEqual(w.queues,{producers:[],consumers:[]});assert.equal(w.workflows.length,0);assert.equal(w.r2_buckets.length,0);assert.equal(w.kv_namespaces.length,0);assert.equal(w.d1_databases.length,1);assert.equal(w.d1_databases[0].binding,'DB');assert(!w.d1_databases[0].migrations_dir);assert.deepEqual(w.migrations,[]);
 // The preview database UUID is a placeholder, never formal D1 identity proof.
 assert.equal(w.d1_databases[0].database_id,'00000000-0000-4000-8000-000000000000');
});
test('Worker keeps scheduled events inert and routes only into existing gated updater',()=>{
 const worker=readFileSync('worker/index.ts','utf8'),host=readFileSync('lib/source-update-host.ts','utf8');assert.match(worker,/async scheduled\(\)\{return;\}/);assert.match(worker,/url\.pathname===SOURCE_BROWSER_UPDATE_PATH/);assert.match(host,/SOURCE_UPDATER_ENABLED!=='1'/);assert.match(host,/recoveryReceipt\(vars\.SOURCE_UPDATER_RECOVERY_PROOF\)/);
});

test('client deployment files do not contain the server-only Writer or Reader credential bindings',()=>{
 const files=readdirSync('dist/client',{recursive:true}).filter(n=>/\.js$/.test(String(n)));assert(files.length>0);for(const file of files){const text=readFileSync('dist/client/'+file,'utf8');for(const binding of ['SOURCE_UPDATER_SECRET','SOURCE_UPDATER_RECOVERY_PROOF','SOURCE_UPDATER_OWNER_USER_ID','MARKET_READER_V2_SECRET'])assert(!text.includes(binding),file+' contains server binding '+binding);}
});
