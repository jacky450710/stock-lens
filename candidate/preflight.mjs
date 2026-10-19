// OFFLINE ONLY. This validates candidate intent, never platform isolation.
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
const hosting=JSON.parse(read('.openai/hosting.json'));
assert.deepEqual(hosting,{project_id:'appgprj_6ad569d4c89c8191a573bd4568f3bcda',d1:'DB',r2:null});
assert.match(read('lib/deployment-identity.ts'),/'premium-locked-v2-candidate'/);
assert(!existsSync('probe/application.tsx'));
assert(!existsSync('dist/.openai/drizzle'));
const cfg=JSON.parse(read('dist/server/wrangler.json'));
assert.equal(cfg.d1_databases.length,1);assert.equal(cfg.d1_databases[0].binding,'DB');
assert.equal(cfg.d1_databases[0].database_id,'00000000-0000-4000-8000-000000000000');
for(const key of ['r2_buckets','kv_namespaces','migrations','services','workflows'])assert.equal(cfg[key]?.length||0,0,key);
assert.deepEqual(cfg.vars,{});assert.equal(cfg.triggers?.crons?.length||0,0);
const migrations=readdirSync('drizzle-v2').filter(x=>x.endsWith('.sql')).sort().map(file=>({file,sha256:createHash('sha256').update(read('drizzle-v2/'+file)).digest('hex')}));
console.log(JSON.stringify({offlineChecks:'pass',targetSiteId:hosting.project_id,logicalBinding:'DB',realDatabaseId:'unverified',migrationsPrepared:migrations.length,automaticMigrations:0,remoteOperations:'not run',deploymentReady:false,marketGrant:'not-production-verified'}));
