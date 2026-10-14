import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runtime,loadRuntime} from './v2-runtime.mjs';
const hosting=JSON.parse(readFileSync('.openai/hosting.json','utf8'));
const lockedSite=hosting.project_id==='appgprj_6ac832f53dc48191aba115ae4ad6a064';
const sqlite=runtime();
sqlite.exec('CREATE TABLE IF NOT EXISTS market_snapshot_jobs(id TEXT PRIMARY KEY,lease_until INTEGER NOT NULL,payload TEXT NOT NULL)');
const vars=globalThis.__v2env;
vars.STOCK_LENS_MODE='locked';vars.DATA_JOB_OWNER_PRIVATE='1';vars.PREMIUM_DATA_UPSTREAM='https://source.invalid';
const access=await loadRuntime('lib/data-update-access.ts');
test('Premium Locked reports its own deployment and bounded Writer limits',{skip:!lockedSite},async()=>{
 const response=await access.dataUpdateResponse(new Request('https://locked.invalid/internal/data-update'));
 const status=await response.json();assert.equal(response.status,200);
 assert.equal(status.writer.projectId,hosting.project_id);assert.equal(status.writer.release,'premium-writer-v25b-1');
 assert.equal(status.writer.historyReplayEnabled,false);assert.equal(status.writer.perRequestSteps,1);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM market_snapshot_jobs').get().n,0);
});
test('Premium Locked cannot use source-only smoke mutations or bypass its existing admin guard',{skip:!lockedSite},async()=>{
 const inspect=await access.dataUpdateResponse(new Request('https://locked.invalid/internal/data-update?operation=inspect&dataset=price:TPEx'));
 assert.equal(inspect.status,403);assert.equal((await inspect.json()).error,'VERIFICATION_SOURCE_ONLY');
 const anonymous=await access.dataUpdateResponse(new Request('https://locked.invalid/internal/data-update',{method:'POST',headers:{origin:'https://locked.invalid'},body:JSON.stringify({operation:'abort-unpublished',dataset:'price:TPEx'})}));
 assert.equal(anonymous.status,401);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM market_snapshot_jobs').get().n,0);
});
