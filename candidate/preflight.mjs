// Offline artifact check. Never invokes a database, API or deploy tool.
import {readFileSync,existsSync} from 'node:fs';import assert from 'node:assert/strict';
const h=JSON.parse(readFileSync('.openai/hosting.json','utf8'));
assert.deepEqual(h,{project_id:'appgprj_6ad569d4c89c8191a573bd4568f3bcda',d1:null,r2:null});
const c=JSON.parse(readFileSync('dist/server/wrangler.json','utf8'));
for(const key of ['d1_databases','r2_buckets','kv_namespaces','migrations','services','workflows'])assert.equal(c[key]?.length||0,0,key);
assert.equal(c.triggers?.crons?.length||0,0);assert.deepEqual(c.vars,{});
assert(!existsSync('dist/server/drizzle'));assert(!existsSync('dist/.openai/drizzle'));
const gateway=readFileSync('lib/locked-v2-supabase-gateway.ts','utf8');assert(gateway.includes('hjlsuzqnomxfqpskposg.supabase.co'));assert(!gateway.includes('bgbafoduqrbraehzzixf'));
console.log(JSON.stringify({offlineChecks:'pass',site:h.project_id,memberProject:'hjlsuzqnomxfqpskposg',d1Bindings:0,automaticMigrations:0,marketReads:'disabled-until-authorized',deployed:false}));
