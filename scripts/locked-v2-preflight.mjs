// Offline Probe-only artifact validation. No credentials or remote operations.
import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const hosting=JSON.parse(readFileSync('.openai/hosting.json'));
assert.deepEqual(hosting,{project_id:'appgprj_6ad569d4c89c8191a573bd4568f3bcda',d1:null,r2:null});
assert(!existsSync('drizzle.config.ts'));assert(!existsSync('dist/.openai/drizzle'));
const config=JSON.parse(readFileSync('dist/server/wrangler.json'));
for(const key of ['d1_databases','r2_buckets','kv_namespaces','migrations','services','workflows'])assert.equal(config[key]?.length||0,0,key);
assert.deepEqual(config.vars,{});assert.equal(config.triggers?.crons?.length||0,0);
assert.match(readFileSync('lib/deployment-identity.ts','utf8'),/'premium-locked-v2-ui-only'/);
assert(!readFileSync('worker/index.ts','utf8').includes('waitUntil('));
console.log(JSON.stringify({offlineChecks:'pass',siteId:hosting.project_id,bindings:0,migrations:0,runtimeVariables:0,membership:'disabled',market:'synthetic-only',deploymentReady:false}));
